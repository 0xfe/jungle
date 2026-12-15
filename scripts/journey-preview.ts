/** Replay the opening and a signed round trip with the same clock and audio planner as the site. */
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import sharp from 'sharp';
import { Soundscape } from '../src/audio';
import { loadFieldBank } from '../src/audio/field';
import { CONFIG } from '../src/config';
import { MemoryRenderer } from '../src/iso/render';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraBounds, composeInfinite, panCamera } from '../src/jungle/infinite-scene';
import { openingView } from '../src/jungle/opening';
import type { AtlasManifest } from '../src/jungle/scene';
import { jungleSound } from '../src/jungle/sound';
import { createPreview } from './audio-render';

const review = process.argv.includes('--review');
const seed = Number(process.argv.find(arg => arg.startsWith('--seed='))?.slice(7) ?? 2718);
const root = 'artifacts/journey/';
mkdirSync(root, { recursive: true });
const prefix = root + seed + (review ? '-review' : '-travel');
const atlas: AtlasManifest = JSON.parse(readFileSync('public/assets/jungle.json', 'utf8'));
const { data, info } = await sharp('public/assets/jungle.png').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const renderer = new MemoryRenderer({ width: info.width, height: info.height, data });
const field = await loadFieldBank(kind => Promise.resolve(readFileSync('public/assets/audio/forest/' + kind + '.wav')));
const width = review ? 960 : 640, height = review ? 540 : 360, fps = 15;
const world = new InfiniteWorld(seed);
world.climate.automate(seed, 0);
const home = openingView(world);
const view = { width, height, zoom: 1, pixelRatio: 1, cameraX: home.x, cameraY: home.y, grid: false };
const seconds = review ? 1200 : 30;
const audio = createPreview(seconds, false, true, field);
const planner = new Soundscape(CONFIG.audio);
const samples: object[] = [];
const interval = Math.round(60 * CONFIG.audio.updateInterval);
const raw = prefix + '-' + process.pid + '.rgba';
const output = review ? undefined : openSync(raw, 'wx');

/** Run the whole visit in order, including the turn. Use a single planner so
 * chorus rests and stream handoffs carry across every boundary. */
async function replay() {
  for (let tick = 0; tick <= 60 * seconds; tick++) {
    const time = tick / 60;
    if (tick) {
      const direction = !review ? 1 : time <= 600 ? 0 : time <= 900 ? -1 : 1;
      panCamera(view, direction * CONFIG.camera.driftSpeed / 60, 0);
    }
    world.ensure(cameraBounds(view));
    if (tick) world.update(1 / 60);
    if (tick % interval === 0 && time < seconds) {
      const scene = jungleSound(world, view.cameraX, view.cameraY);
      const frame = planner.update(scene, interval / 60, CONFIG.audio.levels);
      audio.mixFrame(scene, frame, time);
      samples.push({ time, x: view.cameraX, y: view.cameraY, water: scene.water, canopy: scene.canopy,
        weather: world.weather, rain: scene.rain, dusk: scene.night, beds: frame.beds, streams: frame.spatial?.streams,
        stats: tick % 60 === 0 ? world.stats : undefined });
    }
    if (review ? tick % 1200 !== 0 : tick % (60 / fps) !== 0 || time === seconds) continue;
    renderer.render(composeInfinite(world, atlas, view));
    if (output !== undefined) writeSync(output, renderer.pixels.data);
    else {
      console.log(time, view.cameraX, view.cameraY, world.weather, world.cache.bytes);
      await sharp(renderer.pixels.data, { raw: { width, height, channels: 4 } })
        .flatten({ background: 'white' }).png().toFile(prefix + '-' + time + '.png');
    }
  }
}

/** Encode the travel sample at normal speed, with the unnormalized stereo mix. */
function encode() {
  const result = spawnSync(process.env.FFMPEG || 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo',
    '-pixel_format', 'rgba', '-video_size', width + 'x' + height, '-framerate', String(fps), '-i', raw,
    '-i', prefix + '.wav', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-c:a', 'aac',
    '-b:a', '128k', '-movflags', '+faststart', prefix + '.mp4'], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Travel encoding failed');
}

try {
  await replay();
  const pcmBytes = [...audio.bank.values()].reduce((sum, b) => sum + b.channels.reduce((n, c) => n + c.byteLength, 0), 0);
  const summary = { seed, home, seconds, pcmBytes, levels: audio.saveAudio(prefix), birds: audio.allBirds.count,
    longestGap: audio.allBirds.longestGap, stats: world.stats };
  writeFileSync(prefix + '.json', JSON.stringify({ ...summary, samples, events: audio.events }));
  console.log(summary);
  if (!review) encode();
} finally {
  if (output !== undefined) { closeSync(output); unlinkSync(raw); }
}
