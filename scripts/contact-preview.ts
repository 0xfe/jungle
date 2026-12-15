/** Four ordinary seed-2718 encounters. Capture M5 first, then use --before on
 * M4 with the same artifacts directory to match the approaching animal's pose. */
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import sharp from 'sharp';
import { Soundscape } from '../src/audio';
import { loadFieldBank } from '../src/audio/field';
import { CONFIG } from '../src/config';
import { MemoryRenderer } from '../src/iso/render';
import { DeerAgent, ToucanAgent } from '../src/jungle/agents';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraBounds, composeInfinite } from '../src/jungle/infinite-scene';
import type { AtlasManifest } from '../src/jungle/scene';
import { jungleSound } from '../src/jungle/sound';
import { createPreview } from './audio-render';

const shots = [
  { name: 'fork', id: 'flock:13:-24:2', cameraX: 53.878, cameraY: -97.831, start: 5.1, hit: 404 },
  { name: 'grove', id: 'flock:-17:-15:2', cameraX: -69.372, cameraY: -59.34, start: 7.6, hit: 553 },
  { name: 'shore', id: 'herd:-27:-29:0', cameraX: -104.774, cameraY: -112.441, start: 7.2, hit: 532 },
  { name: 'cover', id: 'herd:-15:-5:0', cameraX: -58.667, cameraY: -18.318, start: 8.7, hit: 620 },
];
const before = process.argv.includes('--before'), quick = process.argv.includes('--quick');
const root = 'artifacts/contacts/', prefix = root + (before ? 'before' : 'after');
const hz = 60, fps = 20, seconds = 6;
const width = 512, height = 288, seed = 2718;
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
mkdirSync(root, { recursive: true });

/** Keep the M4 simulation and renderer intact. Give just the subject the same
 * starting pose, gait, velocity and goal. M4 has no bank plan or contact log. */
function matchStart(subject: DeerAgent | ToucanAgent, name: string) {
  const path = root + name + '-approach.json';
  if (!before) {
    writeFileSync(path, JSON.stringify(subject));
    return;
  }
  const saved = JSON.parse(readFileSync(path, 'utf8'));
  for (const [key, value] of Object.entries(subject)) {
    if (!(key in saved)) continue;
    if (typeof value === 'object' && value) Object.assign(value, saved[key]);
    else Object.assign(subject, { [key]: saved[key] });
  }
}

/** Frames are centered on the world contact. Enlarge the diagnostic crop with
 * nearest-neighbor sampling and opaque white gutters between moments. */
async function strip(path: string, frames: Buffer[]) {
  const w = 200, h = 144;
  const tiles = await Promise.all(frames.map(async (input, i) => ({
    left: 4 + i * (w + 4), top: 4, input: await sharp(input, { raw: { width, height, channels: 4 } })
      .extract({ left: (width - w) / 2, top: (height - h) / 2, width: w, height: h }).png().toBuffer(),
  })));
  const sheet = await sharp({ create: { width: tiles.length * (w + 4) + 4, height: h + 8, channels: 3, background: 'white' } })
    .composite(tiles).png().toBuffer();
  await sharp(sheet).resize({ width: (tiles.length * (w + 4) + 4) * 2, kernel: 'nearest' })
    .flatten({ background: 'white' }).png().toFile(path);
}

/** All four shots run at wall-clock speed with a common, unnormalized stereo mix. */
function encode(raw: string) {
  const result = spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pixel_format', 'rgba',
    '-video_size', width + 'x' + height, '-framerate', String(fps), '-i', raw, '-i', prefix + '.wav',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-c:a', 'aac', '-b:a', '128k',
    '-movflags', '+faststart', prefix + '.mp4'], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('Contact preview encoding failed');
}

const atlas: AtlasManifest = JSON.parse(readFileSync('public/assets/jungle.json', 'utf8'));
const { data, info } = await sharp('public/assets/jungle.png').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const renderer = new MemoryRenderer({ width: info.width, height: info.height, data });
const field = await loadFieldBank(kind => Promise.resolve(readFileSync('public/assets/audio/forest/' + kind + '.wav')));
const audio = createPreview(shots.length * seconds, false, true, field);
const raw = prefix + '-' + process.pid + '.rgba';
const output = quick ? undefined : openSync(raw, 'wx');

/** Simulate from the beginning. The fast path skips every raster except the strip. */
async function capture(shot: typeof shots[number], index: number) {
  const { cameraX, cameraY, name, hit } = shot;
  const view = { cameraX, cameraY, width, height, pixelRatio: 1, zoom: 2, grid: false };
  const world = new InfiniteWorld(seed);
  world.ensure(cameraBounds(view));
  const actor = world.agents.find(a => a.id === shot.id);
  if (!(actor instanceof DeerAgent || actor instanceof ToucanAgent)) throw new Error('Missing subject ' + shot.id);
  const start = Math.round(shot.start * hz);
  for (let i = 0; i < start; i++) world.update(1 / hz);
  matchStart(actor, name);
  const planner = new Soundscape(CONFIG.audio);
  const frames: Buffer[] = [];
  let peak = 0;
  const interval = Math.round(CONFIG.audio.updateInterval * hz);
  for (let tick = 0; tick < seconds * hz; tick++) {
    if (tick) world.update(1 / hz);
    if (tick % interval === 0) {
      const scene = jungleSound(world, cameraX, cameraY);
      audio.mixFrame(scene, planner.update(scene, interval / hz, CONFIG.audio.levels), index * seconds + tick / hz);
    }
    const diagnostic = [-25, 0, 7, 29, 93].includes(start + tick - hit);
    const video = !quick && tick % (hz / fps) === 0;
    if (!video && !diagnostic) continue;
    const frame = composeInfinite(world, atlas, view);
    peak = Math.max(peak, frame.commands.length);
    renderer.render(frame);
    if (video && output !== undefined) writeSync(output, renderer.pixels.data);
    if (diagnostic) frames.push(Buffer.from(renderer.pixels.data));
  }
  const sounds = audio.events.filter(e => e.id?.startsWith(shot.id + '/') && e.played && e.kind !== 'hoof');
  if (!before && (sounds.length !== 1 || Math.ceil(sounds[0]!.impactTime! * hz - 1e-6) !== hit)) {
    throw new Error('Recheck ' + name + ' timing ' + JSON.stringify(sounds));
  }
  await strip(prefix + '-' + name + '.png', frames);
  console.log({ name, peak, sounds });
}

try {
  for (const [i, shot] of shots.entries()) await capture(shot, i);
  const levels = audio.saveAudio(prefix);
  writeFileSync(prefix + '.json', JSON.stringify({ shots, fps, levels, events: audio.events }, null, 2));
  if (!quick) encode(raw);
} finally {
  if (output !== undefined) { closeSync(output); unlinkSync(raw); }
}
