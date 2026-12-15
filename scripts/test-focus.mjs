/** Run selected tests with Node's native runner, without preparing the atlas or building the site. */
import { normalize } from 'node:path';
import { atlasTests } from './test-files.mjs';
import { readdirSync } from 'node:fs';
import { run } from 'node:test';
import { spec } from 'node:test/reporters';

// Keep the fast and audio groups independent of generated assets.
const audio = [
  'audio.test.ts', 'config.test.ts', 'recordings.test.ts', 'stream-sound.test.ts', 'weather-audio.test.ts', 'contact-sound.test.ts',
  ...readdirSync('tests').filter(name => /^soundscape.*\.test\.ts$/.test(name)),
];
const groups = new Map([
  ['three', [...readdirSync('tests').filter(name => name.endsWith('-three.test.ts')),
    'soundscape-orbit.test.ts', 'collisions.test.ts']],
  ['atlas', ['../scripts/test-atlas.mjs']],
  ['all', ['../scripts/test-atlas.mjs', ...readdirSync('tests').filter(
    name => /\.test\.(?:ts|mjs)$/.test(name) && !atlasTests.has(name))]],
  ['fidelity', ['animal-kinematics.test.ts', 'collisions.test.ts', 'wildlife-shadow.test.ts', 'quad-batch.test.ts', 'atlas-delivery.test.mjs']],
  ['audio', audio],
  ['journey', ['opening.test.ts', 'visit.test.ts', 'navigation.test.ts', 'regions.test.ts', 'weather.test.ts']],
  ['weather', ['weather.test.ts', 'weather-motion.test.ts', 'weather-audio.test.ts']],
  ['contacts', ['collisions.test.ts', 'contact-sound.test.ts', 'toucan-contact.test.ts', 'deer-contact.test.ts', 'animal-contacts.test.ts']],
  // The occlusion case uses the prepared atlas. No build or rebake here.
  ['depth', ['canvas-tint.test.ts', 'forest-detail.test.ts', 'forest-light.test.ts', 'reflections.test.ts']],
  ['fast', [...audio, 'agents.test.ts', 'core.test.ts', 'navigation.test.ts',
    'platform.test.ts', 'settings-terrain.test.ts']],
]);

// Never let an empty selection fall through to Node's full test discovery.
const files = new Set();
const patterns = [];
let watch = false;
for (const arg of process.argv.slice(2)) {
  if (arg === '--watch') {
    watch = true;
  } else if (arg.startsWith('--test-name-pattern=')) {
    patterns.push(arg.slice('--test-name-pattern='.length));
  } else if (groups.has(arg)) {
    for (const name of groups.get(arg)) files.add(normalize('tests/' + name));
  } else if (/^(?:\.\/)?tests\/[^/]+\.test\.(?:ts|mjs)$/.test(arg)) {
    files.add(arg.replace(/^\.\//, ''));
  } else {
    console.error('Unknown test selection:', arg);
    process.exit(1);
  }
}

if (!files.size) {
  console.error('Select ' + [...groups.keys()].join(', ') + ' or test files, e.g. npm run test:focus -- tests/core.test.ts');
  process.exit(1);
}

// The CLI treats paths as glob patterns and watches the whole working tree.
// An explicit file list confines watch mode to the selected tests and their imports.
const results = run({
  files: [...files], watch, concurrency: true,
  testNamePatterns: patterns.length ? patterns : undefined,
});
results.on('test:fail', () => { process.exitCode = 1; });
results.pipe(spec()).pipe(process.stdout);
