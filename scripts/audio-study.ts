/** Render the seeded listening comparisons without loading the sprite atlas or a browser. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Soundscape } from '../src/audio';
import { loadFieldBank } from '../src/audio/field';
import { CONFIG } from '../src/config';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraBounds, type InfiniteView } from '../src/jungle/infinite-scene';
import { jungleSound } from '../src/jungle/sound';
import { createPreview } from './audio-render';

const cameras = {
  opening: [.5, .5, 'sun'],
  bend: [-99.73, 81.34, 'sun'],
  wooded: [-18.9, .97, 'dusk'],
  flowers: [-48.29, 31.39, 'rain'],
} as const;
type Camera = keyof typeof cameras;
type Mode = 'original' | 'spacing' | 'm1' | 'synthesis' | 'final';
const directory = 'artifacts/listening/';
mkdirSync(directory, { recursive: true });
const started = performance.now();
const field = await loadFieldBank(kind => Promise.resolve(readFileSync('public/assets/audio/forest/' + kind + '.wav')));
console.log('Field takes', Object.keys(field), 'read + decode ms', (performance.now() - started).toFixed(1));

/** Cross left to right in 20 seconds, then retrace the route. Positive pan means water on the right. */
function render(camera: Camera, mode: Mode, seconds = 60, walk = false) {
  const [x, y, weather] = cameras[camera];
  const view: InfiniteView = { width: 960, height: 540, zoom: 1.4, pixelRatio: 1, grid: false, cameraX: x, cameraY: y };
  const world = new InfiniteWorld(2718);
  world.weather = weather;
  const spatial = mode === 'final' || mode === 'synthesis';
  const study = mode === 'm1' || (spatial && camera === 'bend');
  const planner = new Soundscape({ ...CONFIG.audio, spatial: spatial ? CONFIG.audio.spatial : undefined });
  const start = performance.now();
  const audio = createPreview(seconds, study, spatial, mode === 'final' ? field : {});
  const bankMs = performance.now() - start;
  const pan: number[] = [];
  const prefix = directory + (walk ? 'crossing' : seconds === 600 ? 'stay' : camera + '-' + mode);
  for (let tick = 1; tick <= seconds * 10; tick++) {
    if (walk) {
      const distance = 3 - Math.abs(tick / 100 - 2) * 3;
      view.cameraX = x + distance;
      view.cameraY = y - distance;
    }
    if (tick === 1 || walk) world.ensure(cameraBounds(view));
    for (let step = 0; step < 6; step++) world.update(1 / 60);
    const scene = jungleSound(world, view.cameraX, view.cameraY, study, spatial || mode === 'spacing');
    const frame = planner.update(scene, .1, CONFIG.audio.levels);
    audio.mixFrame(scene, frame, tick / 10);
    if (walk) {
      const streams = frame.spatial!.streams;
      const level = streams.reduce((sum, s) => sum + s.gain, 0);
      pan.push(level ? streams.reduce((sum, s) => sum + s.pan * s.gain, 0) / level : 0);
    }
  }
  const { events, allBirds, strongerBirds, bank } = audio;
  const summary = {
    camera, mode, seconds, walk, weather, levels: CONFIG.audio.levels,
    phrases: allBirds.count, prominent: strongerBirds.count, gap: allBirds.longestGap,
    breaks: strongerBirds.breaks.filter(gap => gap >= 5 && gap <= 12).length,
    peakAndRms: audio.saveAudio(prefix), bankMs,
    bytes: [...bank.values()].flatMap(pcm => pcm.channels).reduce((n, ch) => n + ch.byteLength, 0),
  };
  writeFileSync(prefix + '.json', JSON.stringify({ summary, events, pan, gaps: strongerBirds.breaks }, null, 2));
  return summary;
}

if (process.argv.includes('--review')) {
  console.table([render('bend', 'final', 600)]);
} else {
  const results = [];
  for (const camera of Object.keys(cameras) as Camera[]) {
    if (process.argv.includes('--bend') && camera !== 'bend') continue;
    for (const mode of ['original', 'spacing', 'final'] as const) results.push(render(camera, mode));
  }
  results.push(render('bend', 'm1'), render('bend', 'synthesis'), render('bend', 'final', 40, true));
  console.table(results.map(({ levels, peakAndRms, ...rest }) => ({ ...rest, rms: peakAndRms.rms.toFixed(5) })));
}
