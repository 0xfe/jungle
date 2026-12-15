/** Matched stream-bend captures using the real world, software renderer and sound planner.
 * --baseline disables study visuals and sound. --review samples a ten-minute stay
 * every 20 seconds and exports the entire mix without requiring a video encoder.
 */
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import sharp from 'sharp';
import { BED_KINDS, BIRD_KINDS, decodePcmWav, SOUND_KINDS, Soundscape, synthesize,
  type SoundBuffer, type SoundFrame, type SoundScene } from '../src/audio';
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
const { sampleRate, levels, sounds, maxVoices } = CONFIG.audio;
const bank = new Map<string, SoundBuffer>();
const impacts = new Map<string, { id: string; x: number; y: number; time: number }>();

/** Use the actual decoded bank so timing and memory estimates include every enabled voice. */
async function prepareAudio(): Promise<void> {
  for (const kind of SOUND_KINDS) {
    if (sounds[kind].enabled) bank.set(kind, synthesize(kind, sampleRate, CONFIG.audio.seed, sounds[kind]));
  }
  bank.set('elephant', decodePcmWav(readFileSync('public/assets/audio/elephant-trumpet.wav')));
  bank.set('tiger', decodePcmWav(readFileSync('public/assets/audio/tiger-roar.wav')));
  if (study) {
    const { synthesizeStudy } = await import('../src/audio/study');
    for (const kind of ['stream', 'gust', 'drip'] as const) {
      bank.set(kind, synthesizeStudy(kind, sampleRate, CONFIG.audio.seed));
    }
  }
}

/** Interleaved float PCM. Both cuts use the same master, with no peak normalization. */
const mix = new Float32Array(seconds * sampleRate * 2);
const events: { time: number; kind: string; gain: number; pan: number; rate: number }[] = [];
const gusts: { time: number; gain: number; pan: number }[] = [];
const bedLevels = new Map<string, number>();
let busyUntil: number[] = [];

/** Track gaps between whole phrase buffers. Pauses inside a clip count as occupied. */
class PhraseStats {
  count = 0;
  private end = 0;
  private gap = 0;

  /** Overlapping phrases extend the audible interval. */
  add(time: number, duration: number): void {
    this.count++;
    this.gap = Math.max(this.gap, time - this.end);
    this.end = Math.max(this.end, time + duration);
  }

  /** Include quiet time at the end of the recording. */
  get longestGap(): number { return Math.max(this.gap, seconds - this.end); }
}
const allBirds = new PhraseStats();
const strongerBirds = new PhraseStats();

/** Offline equal-power panning. Continuous loops ramp gains. Omit the browser compressor. */
function addSound(kind: string, at: number, gain: number, pan: number, speed = 1): void {
  const buffer = bank.get(kind);
  if (!buffer) return;
  const start = Math.round(at * sampleRate);
  const increment = speed * buffer.sampleRate / sampleRate;
  const length = buffer.channels[0]!.length;
  const duration = length / increment / sampleRate;
  const end = Math.min(mix.length / 2, start + Math.ceil((buffer.loop ? audioSteps / steps : duration) * sampleRate));
  if (!buffer.loop) {
    busyUntil = busyUntil.filter(t => t > at);
    if (busyUntil.length >= maxVoices) return;
    busyUntil.push(at + duration);
  }
  const left = buffer.channels[0]!, right = buffer.channels[1] ?? left;
  const mono = buffer.channels.length === 1;
  // A mono emitter splits between both speakers. A stereo emitter pans by
  // moving the quieter channel across, leaving the nearer channel intact.
  const angle = (mono ? (pan + 1) / 2 : Math.abs(pan)) * Math.PI / 2;
  const c = Math.cos(angle), s = Math.sin(angle);
  let level = buffer.loop ? bedLevels.get(kind) ?? 0 : gain;
  const fade = kind === 'stream' ? .24 : kind === 'gust' ? .08 : kind === 'hover' ? .12 : CONFIG.audio.environmentFade;
  const delta = 1 - Math.exp(-1 / (sampleRate * fade));
  if (!level && !gain) return;
  for (let i = start; i < end; i++) {
    const j = Math.floor((buffer.loop ? i : i - start) * increment) % length;
    const l = left[j]!, r = right[j]!;
    level += (gain - level) * delta;
    mix[2 * i]! += level * (mono || pan > 0 ? l * c : l + r * s);
    mix[2 * i + 1]! += level * (mono ? l * s : pan > 0 ? r + l * s : r * c);
  }
  if (buffer.loop) bedLevels.set(kind, level);
}

/** Count scheduled starts before the voice cap, using the same gain cutoff as the baseline. */
function mixFrame(scene: SoundScene, frame: SoundFrame, time: number): void {
  for (const impact of scene.study?.impacts ?? []) impacts.set(impact.id, impact);
  for (const kind of BED_KINDS) {
    addSound(kind, time, frame.beds[kind] * sounds[kind].gain * frame.master,
      kind === 'hover' ? frame.hoverPan ?? 0 : 0, sounds[kind].speed);
  }
  if (frame.study) {
    const { stream, streamPan, gust, gustPan } = frame.study;
    addSound('stream', time, stream * frame.master, streamPan);
    addSound('gust', time, gust * frame.master, gustPan);
    if (gust > 0) gusts.push({ time, gain: gust, pan: gustPan });
  }
  for (const event of [...(frame.study?.drips ?? []), ...frame.events]) {
    const { kind, gain, pan, rate } = event;
    events.push({ time, kind, gain, pan, rate });
    const tuning = kind === 'drip' ? { gain: 1, speed: 1 } : sounds[kind];
    const speed = rate * tuning.speed;
    if (BIRD_KINDS.some(bird => bird === kind)) {
      const pcm = bank.get(kind)!;
      const duration = pcm.channels[0]!.length / (speed * pcm.sampleRate);
      allBirds.add(time, duration);
      if (gain >= .16) strongerBirds.add(time, duration);
    }
    addSound(kind, time, gain * tuning.gain * frame.master, pan, speed);
  }
}

/** Export a portable lossless reference alongside the compressed synchronized cut. */
function saveAudio(): { peak: number; rms: number } {
  const wav = Buffer.alloc(44 + mix.length * 2);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 4, 28);
  wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  let peak = 0, energy = 0;
  for (let i = 0; i < mix.length; i++) {
    const value = mix[i]! * Math.min(1, i / sampleRate / .6, (mix.length - i) / sampleRate);
    peak = Math.max(peak, Math.abs(value));
    energy += value ** 2;
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + 2 * i);
  }
  writeFileSync(prefix + '.wav', wav);
  return { peak, rms: Math.sqrt(energy / mix.length) };
}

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

  await prepareAudio();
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
        const scene = jungleSound(world, view.cameraX, view.cameraY, study);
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
      audio: saveAudio()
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
