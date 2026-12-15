/** Matched stream-bend captures using the real world, software renderer and sound planner.
 * --baseline disables study visuals and sound. --review samples a ten-minute stay
 * every 20 seconds and exports the entire mix without requiring a video encoder.
 */
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import sharp from 'sharp';
import { Soundscape } from '../src/audio';
import { createPreview } from './audio-render';
import { CONFIG } from '../src/config';
import { MemoryRenderer } from '../src/iso/render';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraBounds, composeInfinite } from '../src/jungle/infinite-scene';
import type { AtlasManifest } from '../src/jungle/scene';
import { jungleSound } from '../src/jungle/sound';

// A frame is sampled every five simulation steps, the audio planner every six.
const study = !process.argv.includes('--baseline');
const review = process.argv.includes('--review');
const seconds = review ? 600 : 60;
const fps = 12;
const steps = 60;
const audioSteps = Math.round(CONFIG.audio.updateInterval * steps);
const frameSteps = review ? steps * 20 : steps / fps;
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const prefix = 'artifacts/stream/' + (study ? 'study' : 'baseline') + (review ? '-review' : '');
const view = { width: 960, height: 540, pixelRatio: 1, zoom: 1.4, grid: false, cameraX: -99.73, cameraY: 81.34 };
const second = { ...view, cameraX: -18.90, cameraY: .97 };
const seed = 2718;
const { levels } = CONFIG.audio;

/** Store opaque stills suitable for issue attachments. */
async function still(renderer: MemoryRenderer, name: string): Promise<void> {
  await sharp(renderer.pixels.data, { raw: { width: view.width, height: view.height, channels: 4 } })
    .flatten({ background: 'white' }).png().toFile(prefix + '-' + name + '.png');
}

/** Report single-step and per-frame timings separately from I/O and encoding. */
function timings(samples: number[]) {
  samples.sort((a, b) => a - b);
  return { median: samples[Math.floor(samples.length * .5)], p95: samples[Math.floor(samples.length * .95)] };
}

/** The full minute requires ffmpeg on PATH or FFMPEG pointing to a local binary. */
function encodeVideo(raw: string): void {
  const result = spawnSync(ffmpeg, ['-y', '-loglevel', 'error',
    '-f', 'rawvideo', '-pixel_format', 'rgba', '-video_size', view.width + 'x' + view.height,
    '-framerate', String(fps), '-i', raw, '-i', prefix + '.wav', '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '18', '-maxrate', '950k', '-bufsize', '1900k',
    '-c:a', 'aac', '-b:a', '112k', '-movflags', '+faststart', prefix + '.mp4'], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('ffmpeg failed with exit status ' + result.status);
}

/** Use integer step numbers to align the audio and video clocks without accumulating drift. */
async function capture(): Promise<void> {
  if (!review && spawnSync(ffmpeg, ['-version']).status !== 0) {
    throw new Error('Set FFMPEG to an ffmpeg executable or use --review for PNG, WAV and JSON only.');
  }
  mkdirSync('artifacts/stream', { recursive: true });
  const atlas: AtlasManifest = JSON.parse(readFileSync('public/assets/jungle.json', 'utf8'));
  const { data, info } = await sharp('public/assets/jungle.png').raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  const renderer = new MemoryRenderer({ width: info.width, height: info.height, data });
  const alternate = new InfiniteWorld(seed);
  alternate.ensure(cameraBounds(second));
  renderer.render(composeInfinite(alternate, atlas, second, 1, 1, study));
  await still(renderer, 'second');

  const { impacts, mixFrame, events, gusts, bank, allBirds, strongerBirds, saveAudio } = createPreview(seconds, study);
  const world = new InfiniteWorld(seed), planner = new Soundscape(CONFIG.audio);
  world.ensure(cameraBounds(view));
  const simulation: number[] = [], composition: number[] = [], rendering: number[] = [];
  const raw = prefix + '-' + process.pid + '.rgba';
  const output = review ? undefined : openSync(raw, 'wx');
  let ringTime: number | undefined;
  try {
    for (let step = 0; step < seconds * steps; step++) {
      const time = step / steps;
      if (step % frameSteps === 0) {
        const start = performance.now();
        const frame = composeInfinite(world, atlas, view, 1, 1, study);
        const composed = performance.now();
        renderer.render(frame);
        rendering.push(performance.now() - composed);
        composition.push(composed - start);
        if (output !== undefined) writeSync(output, renderer.pixels.data);
        if (step % (steps * 20) === 0) {
          await still(renderer, String(time));
          console.log(prefix, time + 's');
        }
        // Sample an existing ring after it has had time to expand.
        const first = impacts.values().next().value;
        if (!review && ringTime === undefined && first && time >= first.time + .4) {
          await still(renderer, 'ring');
          ringTime = time;
        }
      }
      const before = performance.now();
      world.update(1 / steps);
      simulation.push(performance.now() - before);
      if ((step + 1) % audioSteps === 0) {
        // Keep the historical M1 comparison reproducible. M2 has its own audio:study command.
        const scene = jungleSound(world, view.cameraX, view.cameraY, study, false);
        mixFrame(scene, planner.update(scene, audioSteps / steps, levels), (step + 1) / steps);
      }
    }
    const summary = {
      seed, view, second, seconds, study, frames: rendering.length, levels,
      simulationMs: timings(simulation), compositionMs: timings(composition), softwareRenderMs: timings(rendering),
      atlasBytes: data.byteLength,
      audioBytes: [...bank.values()].flatMap(pcm => pcm.channels).reduce((n, ch) => n + ch.byteLength, 0),
      plannedBirds: allBirds.count, strongerBirds: strongerBirds.count, ringTime,
      longestBirdGap: allBirds.longestGap, longestStrongBirdGap: strongerBirds.longestGap,
      audio: saveAudio(prefix)
    };
    writeFileSync(prefix + '.json', JSON.stringify({ summary, events, gusts, impacts: [...impacts.values()] }, null, 2));
    console.log(summary);
    if (output !== undefined) encodeVideo(raw);
  } finally {
    if (output !== undefined) {
      closeSync(output);
      unlinkSync(raw);
    }
  }
}

await capture();
