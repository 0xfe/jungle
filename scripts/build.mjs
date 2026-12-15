/** Build the static site, retaining integrity checks and local, content-addressed media. */
import { gzipSync } from 'node:zlib';
import { packRuntimeAtlas } from './atlas-pack.mjs';
import { build } from 'esbuild';
import { mkdir, rm, readFile, writeFile, realpath } from 'node:fs/promises';
import { resolve, relative, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyBuild, listFiles, sha256 } from './verify-build.mjs';
import { buildInfo } from './build-info.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));

/** Unimported assets, including local audio and its attribution, use the same filename policy. */
function publicName(path, hash) {
  const ext = extname(path);
  return basename(path, ext) + '-' + hash.slice(0, 16) + ext;
}

/** A stripped build can omit field takes. Never publish a substituted or uncredited recording. */
async function fieldUrls(root) {
  const files = await listFiles(resolve(root, 'public'));
  const wavs = files.filter(path => path.startsWith('assets/audio/forest/') && path.endsWith('.wav'));
  if (!wavs.length) return {};
  if (!files.includes('assets/audio/forest/ATTRIBUTION.txt')) throw new Error('Missing field recording credits');
  const source = resolve(root, 'assets/source/audio/forest');
  const metadata = JSON.parse(await readFile(resolve(source, 'provenance.json'), 'utf8'));
  const urls = {};
  for (const path of wavs) {
    const entry = metadata.files.find(f => f.output === basename(path));
    if (!entry || sha256(await readFile(resolve(source, entry.source))) !== entry.sourceSha256 ||
        sha256(await readFile(resolve(root, 'public', path))) !== entry.outputSha256) {
      throw new Error('Field recording provenance mismatch for ' + path);
    }
    urls[basename(path, '.wav')] = './' + publicName(path, entry.outputSha256);
  }
  return urls;
}

/** Produce a self-contained deployment; public source paths stay stable for the baker/tests. */
export async function buildSite(root = projectRoot, destination = resolve(root, 'dist')) {
  root = await realpath(root);
  const metadata = await buildInfo(root);
  const audio = JSON.parse(await readFile(resolve(root, 'assets/source/audio/provenance.json'), 'utf8'));
  for (const [path, expected] of [['assets/source/audio/elephant-trumpet.ogg', audio.sourceSha256], ['public/assets/audio/elephant-trumpet.wav', audio.derivedSha256]]) {
    if (sha256(await readFile(resolve(root, path))) !== expected) throw new Error(`Audio asset hash mismatch: ${path}. Restore the retained asset or update its reviewed provenance.`);
  }
  const tiger = JSON.parse(await readFile(resolve(root, 'assets/source/audio/tiger-provenance.json'), 'utf8'));
  for (const [path, expected] of [[tiger.sourceFile, tiger.sourceSha256], [tiger.derivedFile, tiger.derivedSha256]]) {
    if (sha256(await readFile(resolve(root, path))) !== expected) throw new Error(`Audio asset hash mismatch: ${path}. Restore the retained tiger asset or update its reviewed provenance.`);
  }
  const field = await fieldUrls(root);
  await rm(destination, { recursive: true, force: true });
  await mkdir(resolve(destination, 'assets'), { recursive: true });
  destination = await realpath(destination);
  const result = await build({
    absWorkingDir: root, entryPoints: { app: 'src/main.ts', style: 'public/style.css' },
    bundle: true, outdir: resolve(destination, 'assets'), entryNames: '[name]-[hash]',
    assetNames: '[name]-[hash]', chunkNames: 'chunk-[hash]', format: 'esm', target: 'es2022',
    minify: true, sourcemap: true, metafile: true,
    define: { __BUILD_INFO__: JSON.stringify(metadata), __FIELD_AUDIO__: JSON.stringify(field) },
    loader: { '.png': 'file', '.jpg': 'file', '.jpeg': 'file', '.svg': 'file', '.webp': 'file', '.gif': 'file', '.woff': 'file', '.woff2': 'file' },
    plugins: [{ name: 'asset-urls', setup(builder) {
      builder.onResolve({filter:/\?atlas$/},args=>({path:resolve(args.resolveDir,args.path.slice(0,-6))+'.atlas',namespace:'atlas-url'}));
      builder.onLoad({filter:/.*/,namespace:'atlas-url'},async args=>{
        const original=JSON.parse(await readFile(args.path.slice(0,-6),'utf8'));
        const packed=JSON.stringify(packRuntimeAtlas(original)),contents=gzipSync(packed,{level:9});
        console.log(`Runtime sprite manifest: ${(contents.length/1048576).toFixed(2)} MiB compressed / ${(Buffer.byteLength(packed)/1048576).toFixed(2)} MiB packed JSON`);
        return {contents,loader:'file'};
      });
      builder.onResolve({ filter: /\?url$/ }, args => ({ path: resolve(args.resolveDir, args.path.slice(0, -4)), namespace: 'asset-url' }));
      builder.onLoad({ filter: /.*/, namespace: 'asset-url' }, async args => ({ contents: await readFile(args.path), loader: 'file' }));
    } }],
  });
  const urls = new Map();
  for (const [output, info] of Object.entries(result.metafile.outputs)) {
    const url = './' + relative(destination, resolve(root, output)).split('\\').join('/');
    if (info.entryPoint === 'src/main.ts') urls.set('./app.js', url);
    if (info.entryPoint === 'public/style.css') urls.set('./style.css', url);
    for (const input of Object.keys(info.inputs)) {
      if(input.startsWith('atlas-url:')){const source=input.slice('atlas-url:'.length,-6);urls.set('./'+relative(resolve(root,'public'),source),url);continue;}
      const path = input.startsWith('asset-url:') ? input.slice('asset-url:'.length) : resolve(root, input);
      if (path.startsWith(resolve(root, 'public') + '/') && extname(output) === extname(path)) {
        urls.set('./' + relative(resolve(root, 'public'), path), url);
      }
    }
  }
  // Retain unimported public files, such as attribution, under a content hash too.
  for (const path of await listFiles(resolve(root, 'public'))) {
    if (path === 'index.html' || urls.has('./' + path)) continue;
    const data = await readFile(resolve(root, 'public', path));
    const name = publicName(path, sha256(data));
    await writeFile(resolve(destination, 'assets', name), data);
    urls.set('./' + path, './assets/' + name);
  }
  if (!urls.has('./app.js') || !urls.has('./style.css')) throw new Error('Build is missing the JS or CSS entry point');
  const html = (await readFile(resolve(root, 'public/index.html'), 'utf8')).replace(/\b(src|href)=(['"])(\.\/[^'"]+)\2/g, (match, attribute, quote, url) => {
    const hashed = urls.get(url);
    if (!hashed) throw new Error(`Unresolved public URL in index.html: ${url}`);
    return `${attribute}=${quote}${hashed}${quote}`;
  });
  await writeFile(resolve(destination, 'index.html'), html);
  // This local integrity receipt is never uploaded. Validate before publishing
  // anything, especially before a cleanup can remove old remote files.
  const files = {};
  for (const path of await listFiles(destination)) files[path] = sha256(await readFile(resolve(destination, path)));
  await writeFile(resolve(destination, '.build-manifest.json'), JSON.stringify({ version: 1, files }, null, 2) + '\n');
  await verifyBuild(destination);
  console.log(`Built and verified content-hashed static site → ${destination}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildSite();
