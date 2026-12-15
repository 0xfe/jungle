/** Compare stationary jungle cameras at t=0. Run from each source revision with matching assets.
 * --before labels the reference. --bench measures CPU and tint demand instead of saving PNGs.
 * --quick limits either pass to the two 1.4× desktop views and skips grayscale duplicates.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import sharp from 'sharp';
import { CONFIG } from '../src/config';
import { usesTintCache } from '../src/iso/canvas';
import { FLOATS_PER_QUAD, writeQuads } from '../src/iso/batch';
import { MemoryRenderer, type DrawCommand } from '../src/iso/render';
import { decodeRuntimeAtlas } from '../src/jungle/atlas-codec';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraBounds, composeInfinite } from '../src/jungle/infinite-scene';
import type { AtlasManifest } from '../src/jungle/scene';

// Preserve the original stream study and compare a separate rainy forest outside study mode.
const cameras = [
  { name: 'bend', cameraX: -99.73, cameraY: 81.34, weather: 'sun', study: true },
  { name: 'flowers', cameraX: -48.29, cameraY: 31.39, weather: 'rain', study: false },
] as const;
type Camera = typeof cameras[number];
const desktop = { name: 'desktop', width: 960, height: 540, zoom: 1.4 };
const formats = [
  desktop,
  { name: 'phone', width: 390, height: 844, zoom: 1.4 },
  { ...desktop, name: '100', zoom: 1 },
  { ...desktop, name: '200', zoom: 2 },
];
const prefix = 'artifacts/depth/' + (process.argv.includes('--before') ? 'before' : 'after');
const quick = process.argv.includes('--quick');

/** Use one build's compact manifest and matching pixels, or the generated assets before a build. */
function loadAssets(): { atlas: AtlasManifest; png: string } {
  const files = existsSync('dist/assets') ? readdirSync('dist/assets') : [];
  const packed = files.find(name => name.endsWith('.atlas'));
  const image = files.find(name => /^jungle-.*\.png$/.test(name));
  if (packed && image) {
    const bytes = gunzipSync(readFileSync('dist/assets/' + packed));
    return { atlas: decodeRuntimeAtlas(JSON.parse(bytes.toString())), png: 'dist/assets/' + image };
  }
  return { atlas: JSON.parse(readFileSync('public/assets/jungle.json', 'utf8')), png: 'public/assets/jungle.png' };
}

/** Restart the world for each framing so previously streamed chunks cannot influence a still. */
function scene(camera: Camera, { width, height, zoom }: typeof desktop) {
  const { cameraX, cameraY, study, weather } = camera;
  const view = { width, height, zoom, cameraX, cameraY, pixelRatio: 1, grid: false };
  const world = new InfiniteWorld(2718);
  world.weather = weather;
  world.ensure(cameraBounds(view));
  return { world, view, study };
}

/** Save opaque PNGs and their grayscale equivalents at the original pixel resolution. */
async function stills(atlas: AtlasManifest, png: string) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const renderer = new MemoryRenderer({ data, width: info.width, height: info.height });
  for (const camera of cameras) {
    for (const format of quick ? [desktop] : formats) {
      const { world, view, study } = scene(camera, format);
      renderer.render(composeInfinite(world, atlas, view, 1, 1, study));
      const path = [prefix, camera.name, format.name].join('-');
      const { width, height } = view;
      const image = sharp(renderer.pixels.data, { raw: { width, height, channels: 4 } }).flatten({ background: 'white' });
      await image.clone().png().toFile(path + '.png');
      if (!quick) await image.greyscale().png().toFile(path + '-gray.png');
      console.log(path + '.png');
    }
  }
}

/** Replay CanvasRenderer's LRU policy in draw order without allocating offscreen canvases. */
class TintEstimate {
  private entries = new Map<string, number>();
  private bytes = 0;
  peakBytes = 0;
  peakEntries = 0;
  misses = 0;

  /** Each entry contains one RGBA sprite plus the renderer's 256-byte allowance. */
  record(commands: DrawCommand[]) {
    const { canvasTintBytes, canvasTintEntries } = CONFIG.rendering;
    for (const command of commands) {
      if (!command.region || !usesTintCache(command)) continue;
      const { x, y, width, height } = command.region;
      const key = [x, y, width, height, ...command.color.slice(0, 3)].join(',');
      const cost = width * height * 4 + 256;
      if (this.entries.delete(key)) {
        this.entries.set(key, cost);
        continue;
      }
      this.misses++;
      while (this.entries.size && (this.entries.size >= canvasTintEntries || this.bytes + cost > canvasTintBytes)) {
        const oldest = this.entries.keys().next().value!;
        this.bytes -= this.entries.get(oldest)!;
        this.entries.delete(oldest);
      }
      if (cost > canvasTintBytes) continue;
      this.entries.set(key, cost);
      this.bytes += cost;
      this.peakBytes = Math.max(this.peakBytes, this.bytes);
      this.peakEntries = Math.max(this.peakEntries, this.entries.size);
    }
  }
}

/** Match the stream study's 120 warmup + 1,080 measured CPU frames. Estimate tints only
 * during warmup so the replay allocations stay out of the timed simulation and encoding.
 */
function measure(atlas: AtlasManifest, camera: Camera, zoom: number) {
  const { world, view, study } = scene(camera, { ...desktop, zoom });
  const tint = new TintEstimate();
  const times: number[] = [];
  let buffer = new Float32Array(0), maxQuads = 0;
  for (let tick = 0; tick < 1200; tick++) {
    const start = performance.now();
    world.ensure(cameraBounds(view));
    world.update(1 / 60);
    const { commands } = composeInfinite(world, atlas, view, .5, 1, study);
    if (buffer.length < commands.length * FLOATS_PER_QUAD) buffer = new Float32Array(commands.length * FLOATS_PER_QUAD * 2);
    writeQuads(commands, atlas.width, atlas.height, buffer);
    const elapsed = performance.now() - start;
    if (tick < 120) {
      if (tick === 60) tint.misses = 0; // Discard cold misses from the first 60 frames.
      tint.record(commands);
    } else {
      times.push(elapsed);
      maxQuads = Math.max(maxQuads, commands.length);
    }
  }
  times.sort((a, b) => a - b);
  const quantile = (q: number) => +times[Math.floor(times.length * q)]!.toFixed(3);
  return { camera: camera.name, zoom, medianMs: quantile(.5), p95Ms: quantile(.95), maxQuads,
    tintPeakEntries: tint.peakEntries, tintPeakBytes: tint.peakBytes, tintMissesPerFrame: +(tint.misses / 60).toFixed(2) };
}

mkdirSync('artifacts/depth', { recursive: true });
const { atlas, png } = loadAssets();
if (process.argv.includes('--bench')) {
  const zooms = quick ? [desktop.zoom] : [desktop.zoom, .65, 2];
  const results = cameras.flatMap(camera => zooms.map(zoom => measure(atlas, camera, zoom)));
  console.table(results);
  const report = { node: process.version, arch: process.arch, results };
  writeFileSync(prefix + (quick ? '-quick' : '') + '-bench.json', JSON.stringify(report, null, 2) + '\n');
} else {
  await stills(atlas, png);
}
