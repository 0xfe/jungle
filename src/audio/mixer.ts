/** Bounded, DOM-free sound planning for the spatial mix and the two reference mixes. */
import { BIRD_KINDS, type BirdKind, type SoundTuning, type SoundKind } from './synthesis';
import { StudyMix, type StudyFrame, type StudyOptions, type StudyScene } from './study-mix';
import type { AnimalHit } from './study';
import { Flock, sings, transmission, type FlockOptions } from './flock';
import { stereoOffset, SpatialMix, type SpatialFrame, type SpatialOptions, type SpatialScene } from './spatial';

export type AudioKind = SoundKind | 'elephant' | 'tiger';
export type BedKind = 'leaves' | 'water' | 'rain' | 'insects' | 'hover' | 'zen';
export type CallKind = BirdKind | 'elephant' | 'tiger' | 'alien';
/** Take selects an optional recording. The synthetic fallback uses the same kind. */
export interface AudioEvent { kind: 'step' | CallKind; gain: number; pan: number; rate: number; take?: number }
export interface SoundFrame {
  beds: Record<BedKind, number>;
  events: AudioEvent[];
  master: number;
  hoverPan?: number;
  study?: StudyFrame;
  spatial?: SpatialFrame;
}
export interface AudioSink { apply(frame: SoundFrame): void; dispose(): void }
/** Loop intensity and intervening foliage cover are normalized. Rate scales playback pitch. */
export interface SoundEmitter {
  id: string; x: number; y: number; speed: number; phase: number; bird: boolean;
  call?: CallKind; loop?: 'hover' | 'zen'; intensity?: number; rate?: number; cover?: number;
  /** Signed elevation relative to the listener, in the same units as X and Y. */
  z?: number;
  /** When the contact layer is active, never infer a second footfall from gait. */
  contactSteps?: boolean;
}
export interface SoundScene {
  x: number; y: number; water: number; rain: number; canopy: number; night: number;
  emitters: readonly SoundEmitter[];
  study?: StudyScene;
  /** Spatial exploration shares the weather layers without enabling the M1 stream. */
  weather?: StudyScene;
  spatial?: SpatialScene;
}
export interface AudioSettings { master: number; ambience: number; wildlife: number }
export const DEFAULT_AUDIO: Readonly<AudioSettings> = Object.freeze({ master: .6, ambience: .05, wildlife: .8 });
const clamp = (n: number, a = 0, b = 1) => Math.max(a, Math.min(b, n));

/** Stride phase and timers belong to the mixer, never to the simulation. */
interface Caller { phase: number; remaining: number; random: number }
function seed(id: string): number {
  let n = 2166136261;
  for (const c of id) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return n >>> 0;
}
function random(c: Caller): number {
  c.random = (Math.imul(c.random, 1664525) + 1013904223) >>> 0;
  return c.random / 4294967296;
}
function caller(id: string): Caller {
  const c = { phase: 0, remaining: 0, random: seed(id) };
  c.remaining = .3 + random(c) * 3.5;
  return c;
}

/** Reference chorus for reproducing the original mix and M1 study. */
const CHOIR_PALETTES: readonly (readonly BirdKind[])[] = [['bird', 'warble'], ['trill', 'chatter'], ['woodpecker', 'bird']];
export interface SoundscapeOptions {
  study?: StudyOptions;
  /** Linear contact gains at full animal volume, independent of weather. */
  contacts?: Record<AnimalHit, number>;
  flock?: FlockOptions;
  spatial?: SpatialOptions;
  seed?: number;
  radius?: number; maxEmitters?: number; maxEvents?: number; callGapMin?: number; callGapMax?: number;
  pitchMin?: number; pitchMax?: number; chorus?: boolean; sounds?: Partial<Record<AudioKind, SoundTuning>>;
}

/** Independent callers share bounded PCM, never simulation RNG or unbounded event history. */
export class Soundscape {
  private study?: StudyMix;
  private flock?: Flock;
  private readonly water = new SpatialMix();
  private voices = new Map<string, Caller>();
  private choir = [caller('canopy-low'), caller('canopy-trill'), caller('canopy-drum')];
  private eventClock = 0;
  // A passing herd shares one trumpet recording, even as the nearest 32 IDs change.
  private herdRest = 0;

  constructor(private readonly options: SoundscapeOptions = {}) {}

  /** Plan one batch. Contacts have first claim on the finite event budget. */
  update(scene: SoundScene, dt: number, settings: AudioSettings = DEFAULT_AUDIO, active = true): SoundFrame {
    const o = this.options, radius = o.radius ?? 5;
    const events: AudioEvent[] = [], step = active ? clamp(dt, 0, .5) : 0;
    this.herdRest = Math.max(0, this.herdRest - step);
    this.eventClock = Math.max(0, this.eventClock - step);
    const distance = (a: SoundEmitter) => Math.hypot(a.x - scene.x, a.y - scene.y, a.z ?? 0);
    const nearby = scene.emitters.filter(a => distance(a) < radius)
      .sort((a, b) => distance(a) - distance(b) || a.id.localeCompare(b.id)).slice(0, o.maxEmitters ?? 32);
    const next = new Map<string, Caller>(), wildlife = clamp(settings.wildlife);
    let study: StudyFrame | undefined;
    const environment = scene.study ?? (o.spatial && scene.weather);
    if (environment) {
      this.study ??= new StudyMix(DEFAULT_AUDIO.ambience, o.study, o.contacts, o.sounds);
      study = this.study.update(environment, scene, settings, step, active, radius, o.maxEvents ?? 4);
      if (o.sounds?.leaves?.enabled === false) study.gust = 0;
    } else this.study = undefined;
    const remainingEvents = (o.maxEvents ?? 4) - (study?.drips.length ?? 0);

    // M2 chooses one leader or reply across the local birds and distant chorus.
    if (scene.spatial) {
      this.flock ??= new Flock(o);
      const audible = active && settings.master > 0 && remainingEvents > 0;
      const phrase = this.flock.update(scene, nearby, step, audible, wildlife);
      if (phrase) events.push(phrase);
    } else this.flock = undefined;

    // Keep the original per-caller timing for nonbirds and the reference mixes.
    const emit = (c: Caller, kind: CallKind, gain: number, pan: number, voiceRate = 1) => {
      const rate = (kind === 'elephant' || kind === 'tiger') ? .92 + random(c) * .16
        : (o.pitchMin ?? .8) + random(c) * ((o.pitchMax ?? 1.24) - (o.pitchMin ?? .8));
      const trumpet = scene.spatial && kind === 'elephant';
      const eligible = !trumpet || this.herdRest === 0;
      if (eligible && o.sounds?.[kind]?.enabled !== false && events.length < remainingEvents) {
        if (scene.study && this.study && kind !== 'tiger' && kind !== 'elephant' && kind !== 'alien') {
          if (this.study.admitBird(gain, random(c))) {
            events.push({ kind, gain: gain * wildlife * .43, pan, rate: rate * voiceRate });
          }
        } else events.push({ kind, gain: gain * wildlife, pan, rate: rate * voiceRate });
      }
      const delay = kind === 'tiger' ? 30 : kind === 'elephant' ? 18 + random(c) * 24
        : (o.callGapMin ?? 1.5) + random(c) * ((o.callGapMax ?? 6) - (o.callGapMin ?? 1.5));
      c.remaining = delay * (1 + scene.rain * .45 + scene.night * .55) * (o.sounds?.[kind]?.intervalScale ?? 1);
      // A skipped caller draws another individual rest. Never queue an answer
      // or extend a rest indefinitely while other elephants take their turns.
      if (trumpet && eligible) this.herdRest = c.remaining;
    };

    let hover = 0, hoverPan = 0, zen = 0;
    for (const a of nearby) {
      const distanceGain = (1 - distance(a) / radius) ** 2;
      const pan = clamp(stereoOffset(a.x - scene.x, a.y - scene.y, scene.spatial?.yaw) / 6, -1, 1);
      if (a.loop === 'zen') { zen += distanceGain * clamp(a.intensity ?? 1); continue; }
      if (a.loop === 'hover') {
        const weight = distanceGain * clamp(a.intensity ?? 1);
        hover += weight;
        hoverPan += pan * weight;
        continue;
      }
      if (this.flock && sings(a)) continue;
      const gain = distanceGain * (scene.spatial ? transmission(a) : 1);
      const phase = Math.floor(a.phase * 2), old = this.voices.get(a.id), c = old ?? caller(a.id);
      if (!old && a.call === 'tiger') c.remaining = .1;
      c.remaining -= step;
      if (active && (events.length < remainingEvents || study && a.bird) && wildlife > 0) {
        if ((a.bird || a.call !== undefined) && c.remaining <= 0) {
          emit(c, a.call ?? BIRD_KINDS[Math.floor(random(c) * 4)]!, gain * .55, pan, a.rate);
        } else if (!a.bird && !(study && a.contactSteps) && a.speed > .03 && old && phase !== old.phase && this.eventClock <= 0) {
          if (o.sounds?.step?.enabled !== false) {
            events.push({ kind: 'step', gain: gain * wildlife * .5, pan, rate: .92 + random(c) * .16 });
          }
          this.eventClock = .18 * (o.sounds?.step?.intervalScale ?? 1);
        }
      }
      c.phase = phase;
      next.set(a.id, c);
    }
    this.voices = next;

    // Three fixed distant callers are available only in the reference mixes.
    if (!this.flock && o.chorus !== false && scene.canopy > .06) {
      for (const [i, c] of this.choir.entries()) {
        c.remaining -= step;
        if (!active || wildlife <= 0 || c.remaining > 0 || (events.length >= remainingEvents && !study)) continue;
        const choices = CHOIR_PALETTES[i]!.filter(kind => o.sounds?.[kind]?.enabled !== false);
        if (!choices.length) continue;
        emit(c, choices[Math.floor(random(c) * choices.length)]!, (.12 + .2 * scene.canopy) * (.8 + random(c) * .4),
          (i - 1) * .65 + (random(c) - .5) * .3);
        c.remaining *= 1.25 - .35 * clamp(scene.canopy);
      }
    }

    const g = clamp(settings.ambience);
    const frame: SoundFrame = {
      master: active ? clamp(settings.master) * .75 : 0,
      beds: {
        zen: active && o.sounds?.zen?.enabled !== false ? clamp(zen) * g * 3 : 0,
        leaves: g * (.3 + .55 * clamp(scene.canopy)),
        water: g * .65 * clamp(scene.water),
        rain: g * .8 * clamp(scene.rain),
        insects: g * .5 * clamp(scene.night),
        hover: active && o.sounds?.hover?.enabled !== false ? clamp(hover) * wildlife * .65 : 0,
      },
      hoverPan: hover ? hoverPan / hover : 0, events,
    };
    if (study) {
      frame.study = study;
      frame.beds.water *= .35;
      for (const event of events) if (event.kind === 'step') event.gain *= .2;
    }
    if (scene.spatial && o.spatial) this.water.apply(frame, scene, scene.spatial, settings, o.spatial, step, active);
    return frame;
  }

  get trackedEmitters() { return this.voices.size; }
  get trackedBirds() { return this.flock?.size ?? 0; }

  /** A fresh world inherits neither previous habitat handoffs nor pending replies. */
  reset() {
    this.study = undefined;
    this.flock = undefined;
    this.water.reset();
    this.voices.clear();
    this.choir = [caller('canopy-low'), caller('canopy-trill'), caller('canopy-drum')];
    this.eventClock = 0;
    this.herdRest = 0;
  }
}

/** In-memory sink useful for application tests. Keeps only the latest frame. */
export class MemoryAudioSink implements AudioSink {
  frame?: SoundFrame;
  apply(frame: SoundFrame) { this.frame = structuredClone(frame); }
  dispose() { this.frame = undefined; }
}
export const BED_KINDS: readonly BedKind[] = ['leaves', 'water', 'rain', 'insects', 'hover', 'zen'];
export const SOUND_KINDS: readonly SoundKind[] = [...BED_KINDS, 'step', 'alien', ...BIRD_KINDS];
