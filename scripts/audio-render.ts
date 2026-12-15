/** Offline stereo rendering, phrase measurements and contact onset logs. */
import { readFileSync, writeFileSync } from 'node:fs';
import { BED_KINDS, BIRD_KINDS, decodePcmWav, SOUND_KINDS, synthesize,
  type SoundBuffer, type SoundFrame, type SoundScene } from '../src/audio';
import { CALL_TAKES, DRIP_TAKES, eventTake, loopPhase, streamRate, STREAM_TAKES, type FieldBank } from '../src/audio/field';
import { ANIMAL_HITS, PATTER, synthesizeStudy } from '../src/audio/study';
import { impactTuning } from '../src/audio/study-mix';
import { articulation, recordedDetail, lavaSound } from '../src/audio/detail';
import { CONFIG } from '../src/config';

/** Every comparison starts with independent voices, level ramps and counters. */
export function createPreview(seconds: number, study: boolean, spatial = false, field: FieldBank = {}) {
  const { sampleRate, sounds, maxVoices, updateInterval } = CONFIG.audio;
  const bank = new Map<string, SoundBuffer>();
  const impacts = new Map<string, { id: string; x: number; y: number; time: number }>();

  /** Use the actual decoded bank so timing and memory estimates include every enabled voice. */
  function prepareAudio(): void {
    for (const kind of SOUND_KINDS) {
      if (kind === 'leaves' && field.forest) continue;
      if (sounds[kind].enabled) bank.set(kind, synthesize(kind, sampleRate, CONFIG.audio.seed, sounds[kind], spatial));
    }
    bank.set('elephant', decodePcmWav(readFileSync('public/assets/audio/elephant-trumpet.wav')));
    bank.set('tiger', decodePcmWav(readFileSync('public/assets/audio/tiger-roar.wav')));
    if (field.forest && sounds.leaves.enabled) bank.set('leaves', field.forest);
    for (const kind of ['bird', 'gull'] as const) {
      if (!sounds[kind].enabled) continue;
      for (const key of CALL_TAKES[kind]) if (field[key]) bank.set(key, field[key]);
    }
    if (study || spatial) {
      for (const kind of ['stream', 'gust', 'drip'] as const) {
        const take = kind === 'gust' ? undefined : field[kind];
        bank.set(kind, take ?? synthesizeStudy(kind, sampleRate, CONFIG.audio.seed));
      }
      for (const key of [...STREAM_TAKES, ...DRIP_TAKES]) if (field[key]) bank.set(key, field[key]);
      for (const kind of PATTER) bank.set(kind, synthesizeStudy(kind, sampleRate, CONFIG.audio.seed));
      if (spatial) for (const kind of ANIMAL_HITS) bank.set(kind, synthesizeStudy(kind, sampleRate, CONFIG.audio.seed));
    }
    // Match the live recording treatment while retaining the unmodified field bank for comparisons.
    for (const [kind, value] of bank) {
      const source = kind === 'leaves' ? 'forest' : kind;
      if (source === 'tiger' || source === 'elephant' || (source in field && field[source as keyof FieldBank] === value)) {
        bank.set(kind, recordedDetail(source, value, CONFIG.audio.seed));
      }
    }
  }

  /** Interleaved float PCM. Both cuts use the same master, with no peak normalization. */
  const mix = new Float32Array(seconds * sampleRate * 2);
  const events: { time: number; kind: string; gain: number; pan: number; rate: number; clip: string;
    id?: string; impactTime?: number; material?: string; played: boolean }[] = [];
  const gusts: { time: number; gain: number; pan: number }[] = [];
  const bedLevels = new Map<string, number>();
  let busyUntil: number[] = [];

  /** Track gaps between whole phrase buffers. Pauses inside a clip count as occupied. */
  class PhraseStats {
    count = 0;
    private end = 0;
    private gap = 0;
    readonly breaks: number[] = [];

    /** Overlapping phrases extend the audible interval. */
    add(time: number, duration: number): void {
      if (this.count && time > this.end) this.breaks.push(time - this.end);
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
  function addSound(kind: string, at: number, gain: number, pan: number, speed = 1, slot = kind, voice = kind, rate = speed): boolean {
    const buffer = bank.get(kind);
    if (!buffer) return false;
    const shape = spatial && !buffer.loop ? articulation(voice, rate) : undefined;
    const start = Math.round(at * sampleRate);
    const increment = speed * buffer.sampleRate / sampleRate;
    const length = buffer.channels[0]!.length;
    const duration = length / increment / sampleRate;
    const end = Math.min(mix.length / 2, start + Math.ceil((buffer.loop ? updateInterval : duration) * sampleRate));
    if (!buffer.loop) {
      busyUntil = busyUntil.filter(t => t > at);
      if (busyUntil.length >= maxVoices) return false;
      busyUntil.push(at + duration);
    }
    const left = buffer.channels[0]!, right = buffer.channels[1] ?? left;
    const mono = buffer.channels.length === 1;
    // A mono emitter splits between both speakers. A stereo emitter pans by
    // moving the quieter channel across, leaving the nearer channel intact.
    const angle = (mono ? (pan + 1) / 2 : Math.abs(pan)) * Math.PI / 2;
    const c = Math.cos(angle), s = Math.sin(angle);
    let level = buffer.loop ? bedLevels.get(slot) ?? 0 : gain;
    const fade = slot !== kind ? .06 : kind === 'stream' || kind === 'lava' ? .24 : kind === 'gust' ? .08 : kind === 'hover' ? .12 : CONFIG.audio.environmentFade;
    const offset = spatial && buffer.loop ? loopPhase(CONFIG.audio.seed, slot) * length : 0;
    const delta = 1 - Math.exp(-1 / (sampleRate * fade));
    if (!level && !gain) return false;
    for (let i = start; i < end; i++) {
      const j = Math.floor((buffer.loop ? i : i - start) * increment + offset) % length;
      const l = left[j]!, r = right[j]!;
      if (shape) {
        const u = (i - start) / (duration * sampleRate);
        level = gain * (u < shape.peak ? 1 + (shape.body - 1) * u / shape.peak
          : shape.body + (shape.release - shape.body) * (u - shape.peak) / (1 - shape.peak));
      } else level += (gain - level) * delta;
      mix[2 * i]! += level * (mono || pan > 0 ? l * c : l + r * s);
      mix[2 * i + 1]! += level * (mono ? l * s : pan > 0 ? r + l * s : r * c);
    }
    if (buffer.loop) bedLevels.set(slot, level);
    return end > start;
  }

  /** Count scheduled starts before the voice cap, using the same gain cutoff as the baseline. */
  function mixFrame(scene: SoundScene, frame: SoundFrame, time: number): void {
    for (const impact of (scene.study ?? scene.weather)?.impacts ?? []) impacts.set(impact.id, impact);
    for (const kind of BED_KINDS) {
      addSound(kind, time, frame.beds[kind] * sounds[kind].gain * frame.master,
        kind === 'hover' ? frame.hoverPan ?? 0 : 0, sounds[kind].speed);
    }
    const vent = frame.spatial?.lava;
    if (vent?.gain && !bank.has('lava')) bank.set('lava', lavaSound(sampleRate, CONFIG.audio.seed));
    if (bank.has('lava')) addSound('lava', time, (vent?.gain ?? 0) * frame.master, vent?.pan ?? 0);
    frame.spatial?.streams.forEach((s, i) => {
      const clip = STREAM_TAKES[i]!;
      if (sounds.water.enabled) addSound(bank.has(clip) ? clip : 'stream', time, s.gain * frame.master * sounds.water.gain,
        s.pan, streamRate(i) * sounds.water.speed, String(i));
    });
    if (frame.study) {
      const { stream, streamPan, gust, gustPan } = frame.study;
      addSound('stream', time, stream * frame.master, streamPan);
      addSound('gust', time, gust * frame.master, gustPan);
      if (gust > 0) gusts.push({ time, gain: gust, pan: gustPan });
    }
    for (const event of [...(frame.study?.drips ?? []), ...frame.events]) {
      const { kind, gain, pan, rate } = event;
      const take = eventTake(event);
      const clip = take && bank.has(take) ? take : kind;
      const contact = 'material' in event ? { id: event.id, impactTime: event.time, material: event.material } : {};
      const tuning = 'material' in event ? impactTuning(event.kind, sounds) : sounds[event.kind];
      const speed = rate * (tuning?.speed ?? 1);
      if (BIRD_KINDS.some(bird => bird === kind)) {
        const pcm = bank.get(clip)!;
        const duration = pcm.channels[0]!.length / (speed * pcm.sampleRate);
        allBirds.add(time, duration);
        if (gain >= .16) strongerBirds.add(time, duration);
      }
      const played = addSound(clip, time, gain * (tuning?.gain ?? 1) * frame.master, pan, speed, clip, kind, rate);
      events.push({ time, kind, gain, pan, rate, clip, ...contact, played });
    }
  }

  /** Export a portable lossless reference alongside the compressed synchronized cut. */
  function saveAudio(prefix: string): { peak: number; rms: number } {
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

  prepareAudio();
  return { impacts, mixFrame, events, gusts, bank, allBirds, strongerBirds, saveAudio };
}
