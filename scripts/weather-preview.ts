/** Fixed-camera shower comparison. Run on M4 or copy to M3 and add --before.
 * --quick skips video encoding and samples peak rain at 60 fps.
 * The renderer, planner and offline mixer share the same 60 Hz simulation.
 */
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import sharp from 'sharp';
import { Soundscape } from '../src/audio';
import { loadFieldBank } from '../src/audio/field';
import { CONFIG } from '../src/config';
import { FLOATS_PER_QUAD, writeQuads } from '../src/iso/batch';
import { MemoryRenderer } from '../src/iso/render';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraBounds, composeInfinite } from '../src/jungle/infinite-scene';
import type { AtlasManifest } from '../src/jungle/scene';
import { jungleSound } from '../src/jungle/sound';
import { createPreview } from './audio-render';

const quick = process.argv.includes('--quick');
const before = process.argv.includes('--before');
const prefix = 'artifacts/weather/' + (before ? 'before' : 'after') + (quick ? '-quick' : '');
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const view = { width: 800, height: 450, pixelRatio: 1, zoom: 1.4, grid: false, cameraX: -99.73, cameraY: 81.34 };
const seed = 2718, seconds = 30, fps = 12, hz = 60;
const audioSteps = Math.round(CONFIG.audio.updateInterval * hz);

/** Write lossless, opaque stills at the same simulation times in both cuts. */
async function still(renderer: MemoryRenderer, name: string): Promise<void> {
  const { width, height } = view;
  await sharp(renderer.pixels.data, { raw: { width, height, channels: 4 } })
    .flatten({ background: 'white' }).png().toFile(prefix + '-' + name + '.png');
}

/** Keep the download small and preserve the unnormalized stereo mix. */
function encode(raw: string) {
  const result = spawnSync(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pixel_format', 'rgba',
    '-video_size', view.width + 'x' + view.height, '-framerate', String(fps), '-i', raw,
    '-i', prefix + '.wav', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '17',
    '-maxrate', '1600k', '-bufsize', '3200k', '-c:a', 'aac', '-b:a', '112k',
    '-movflags', '+faststart', prefix + '.mp4'], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('FFmpeg failed with exit code ' + result.status);
}

/** Locate the first delayed bough ring and its corresponding sound. Report both
 * planner time and the first sample over 1% of the recorded drip's peak. */
function releaseTiming(audio: ReturnType<typeof createPreview>, id: string, frame: number) {
  const impact = audio.impacts.get(id);
  const starts = audio.events.filter(e => e.id === id && e.played);
  if (!impact || starts.length !== 1) throw new Error('Expected exactly one sound for ' + id);
  const event = starts[0]!;
  const pcm = audio.bank.get(event.clip)!;
  const channel = pcm.channels[0]!;
  const peak = channel.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
  const lead = channel.findIndex(sample => Math.abs(sample) >= peak * .01);
  const offset = Math.ceil(lead * CONFIG.audio.sampleRate / (pcm.sampleRate * event.rate));
  return { id, impactTime: impact.time, frame, frameTime: frame / fps, plannerTime: event.time,
    onset: event.time + offset / CONFIG.audio.sampleRate };
}

/** Use integer tick boundaries so video frame zero and audio sample zero coincide. */
async function capture() {
  if (!quick && spawnSync(ffmpeg, ['-version']).status !== 0) throw new Error('Set FFMPEG to an FFmpeg executable.');
  mkdirSync('artifacts/weather', { recursive: true });
  const world = new InfiniteWorld(seed);
  if (before && 'climate' in world) throw new Error('Copy this script to M3 (4d6bbc5) to render --before.');
  if (!before) world.climate.review();
  world.ensure(cameraBounds(view));
  const atlas: AtlasManifest = JSON.parse(readFileSync('public/assets/jungle.json', 'utf8'));
  const { data, info } = await sharp('public/assets/jungle.png').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const renderer = new MemoryRenderer({ width: info.width, height: info.height, data });
  const field = await loadFieldBank(kind => Promise.resolve(readFileSync('public/assets/audio/forest/' + kind + '.wav')));
  const planner = new Soundscape(CONFIG.audio);
  const audio = createPreview(seconds, true, true, field);
  const raw = prefix + '-' + process.pid + '.rgba';
  const output = quick ? undefined : openSync(raw, 'wx');
  // M3 predates the weather module. Count the review window after each timed frame.
  const contacts = quick && !before ? (await import('../src/jungle/impacts')).weatherImpacts : undefined;
  const elapsed = new Set<string>();
  let peakHistory = 0;
  let releaseId = '', releaseFrame = -1;
  const costs: number[] = [];
  let vertices = new Float32Array(0), maxQuads = 0, maxContacts = 0;
  try {
    for (let tick = 0; tick < seconds * hz; tick++) {
      const time = tick / hz;
      if (before && time === 6) world.weather = 'rain';
      if (before && time === 14) world.weather = 'sun';
      const start = performance.now();
      if (tick > 0) world.update(1 / hz);
      let mixMs = 0;
      if (tick > 0 && tick % audioSteps === 0) {
        const scene = jungleSound(world, view.cameraX, view.cameraY, true, true);
        maxContacts = Math.max(maxContacts, scene.study?.impacts.length ?? 0);
        const sound = planner.update(scene, audioSteps / hz, CONFIG.audio.levels);
        const mixing = performance.now();
        audio.mixFrame(scene, sound, time);
        mixMs = performance.now() - mixing;
      }
      const filmFrame = tick % (hz / fps) === 0;
      if (!filmFrame && !quick) continue;
      const frame = composeInfinite(world, atlas, view, 1, 1, true);
      if (quick) {
        if (vertices.length < frame.commands.length * FLOATS_PER_QUAD) vertices = new Float32Array(frame.commands.length * FLOATS_PER_QUAD * 2);
        writeQuads(frame.commands, atlas.width, atlas.height, vertices);
        // Measure the same four seconds on both revisions, after the shower builds.
        if (time >= 9 && time < 13) {
          costs.push(performance.now() - start - mixMs);
          maxQuads = Math.max(maxQuads, frame.commands.length);
        }
      }
      if (contacts) {
        const history = contacts(world, world.time, true);
        peakHistory = Math.max(peakHistory, history.length);
        for (const hit of history) if (hit.time <= world.time) elapsed.add(hit.id);
      }
      if (!filmFrame) continue;
      const index = tick * fps / hz;
      if (!releaseId && time >= 16) {
        const first = frame.commands.find(c => c.id.includes('/release/') && c.id.includes('/ring/'));
        if (first) {
          releaseId = first.id.split('/ring/')[0]!;
          releaseFrame = index;
        }
      }
      const labels = [3, 11, 15, 18, 28, 29].includes(time) ? [String(time)] : [];
      // Matched frames show rain over the first ring and the later bead in flight.
      if (index === 115) labels.push('shower');
      if (index === 238) labels.push('fall');
      if (releaseId && index === releaseFrame) labels.push('impact');
      if (releaseId && index === releaseFrame + 5) labels.push('ring');
      if (!labels.length && quick) continue;
      renderer.render(frame);
      if (output !== undefined) writeSync(output, renderer.pixels.data);
      for (const label of labels) {
        await still(renderer, label);
        console.log(prefix, label, time + 's');
      }
    }
    const levels = audio.saveAudio(prefix);
    const { events, gusts } = audio;
    const impacts = [...audio.impacts.values()];
    costs.sort((a, b) => a - b);
    const rainMs = quick ? {
      median: costs[Math.floor(costs.length / 2)], p95: costs[Math.floor(costs.length * .95)],
      max: costs.at(-1), maxQuads,
    } : undefined;
    const history = contacts ? { distinct: elapsed.size, peakHistory } : undefined;
    const release = before ? undefined : releaseTiming(audio, releaseId, releaseFrame);
    const summary = { seed, view, seconds, fps, levels, release, rainMs, maxContacts, history };
    writeFileSync(prefix + '.json', JSON.stringify({ ...summary, events, gusts, impacts }, null, 2));
    console.log({ ...summary, events: events.length, impacts: impacts.length });
    if (!quick) encode(raw);
  } finally {
    if (output !== undefined) {
      closeSync(output);
      unlinkSync(raw);
    }
  }
}

await capture();
