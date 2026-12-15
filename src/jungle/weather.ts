/** Seeded weather in simulation seconds, shared by plants, light, rain and audio. */
import type { BinaryReader, BinaryWriter } from '../agents';
import { CONFIG } from '../config';
import { clamp, hash, lerp, noise } from '../iso/math';
import type { InfiniteWorld } from './infinite';
import { streamGust } from './stream-study';
import type { Weather } from './world';

/** The initial conditions of a transition survive interruption by another command. */
interface Change {
  time: number;
  target: Weather;
  rain: number;
  wetness: number;
  dusk: number;
  /** Only automatic changes use this clock. A seed of zero is valid. */
  automaticSeed?: number;
}

const modes = ['sun', 'rain', 'dusk'] as const;
const maxChanges = 16;

/** Automatic dusk and dawn are slower than a passing rain front. */
function fadeDuration(change: Change): number {
  if (change.automaticSeed === undefined) return CONFIG.weather.fadeSeconds;
  return CONFIG.weather.automaticFadeSeconds * (change.target === 'dusk' || change.dusk > 0 ? 2 : 1);
}

/** Reconstruct one interval in constant time, even after a long jump. Leave at
 * least 22% on either side for the previous weather to clear completely. */
function episode(source: Change, index: number, seed: number) {
  const span = CONFIG.weather.episodeSeconds;
  const start = source.time + span * (index + .22 + .21 * hash(index, 1, seed));
  const end = start + span * (.22 + .13 * hash(index, 2, seed));
  const rains = (index % 2 === 0) === (hash(0, 3, seed) < .5);
  const onset: Change = { time: start, target: rains ? 'rain' : 'dusk', rain: 0, wetness: 0, dusk: 0, automaticSeed: seed };
  const recovery: Change = { time: end, target: 'sun', rain: Number(rains), wetness: Number(rains), dusk: Number(!rains), automaticSeed: seed };
  return { source, index, onset, recovery };
}

/** Ease out of both endpoints so the first and last frames hold still. */
function smooth(t: number): number {
  const a = clamp(t, 0, 1);
  return a * a * (3 - 2 * a);
}

/** Bounded transition history supports interpolated frames, recent contacts and checkpoints. */
export class Climate {
  private changes: Change[] = [];
  /** Crowns and contacts usually sample the same interval many times per frame. */
  private current?: ReturnType<typeof episode>;
  revision = 0;

  constructor(start: Weather = CONFIG.startup.weather) { this.set(start); }

  /** Set a settled initial state, e.g. for a still or a freshly generated world. */
  set(target: Weather): void {
    const rain = Number(target === 'rain');
    this.changes = [{ time: 0, target, rain, wetness: rain, dusk: Number(target === 'dusk') }];
    this.revision++;
  }

  /** Selecting weather cancels automatic changes and review cues at the current levels. */
  select(target: Weather, time: number): void {
    const { rain, wetness, dusk } = this.at(time);
    this.changes = this.changes.filter(c => c.time < time).slice(1 - maxChanges);
    this.changes.push({ time, target, rain, wetness, dusk });
    this.revision++;
  }

  /** Return gently to daylight, then alternate showers and dusk without a ticking scheduler. */
  automate(seed: number, time: number): void {
    this.select('sun', time);
    this.changes.at(-1)!.automaticSeed = seed >>> 0;
  }

  /** Reflect the last user command, even while automatic weather is sunny. */
  get automatic(): boolean { return this.changes.at(-1)?.automaticSeed !== undefined; }

  /** One controlled shower, independent of ordinary automatic weather. */
  review(): void {
    this.set('sun');
    this.select('rain', 6);
    this.select('sun', 14);
  }

  /** Resolve both sides of an interrupted automatic fade for interpolated frames and recent impacts. */
  private resolve(change: Change, time: number): Change {
    const seed = change.automaticSeed;
    if (seed === undefined) return change;
    const index = Math.max(0, Math.floor((time - change.time) / CONFIG.weather.episodeSeconds));
    if (this.current?.source !== change || this.current.index !== index) {
      this.current = episode(change, index, seed);
    }
    const { onset, recovery } = this.current;
    if (time >= recovery.time) return recovery;
    return time >= onset.time ? onset : change;
  }

  /** Water accumulates on leaves, then drains much more slowly than rain stops. */
  at(time: number) {
    let i = this.changes.length - 1;
    while (i > 0 && this.changes[i]!.time > time) i--;
    const change = this.resolve(this.changes[i]!, time);
    const { target } = change;
    const age = time - change.time;
    const fadeSeconds = fadeDuration(change);
    const drySeconds = CONFIG.weather.drySeconds + (change.automaticSeed === undefined ? 0 : CONFIG.weather.automaticFadeSeconds);
    const fade = smooth(age / fadeSeconds);
    const raining = target === 'rain';
    const rain = lerp(change.rain, Number(raining), fade);
    const wetness = lerp(change.wetness, Number(raining), smooth(age / (raining ? fadeSeconds * 1.5 : drySeconds)));
    const dusk = lerp(change.dusk, Number(target === 'dusk'), fade);
    return { target, rain, wetness, dusk, light: (1 - .78 * dusk) * (1 - rain) };
  }

  /** Only the most recent shower can have a pending release at this instant. */
  release(time: number): number | undefined {
    let until = time;
    for (let i = this.changes.length - 1; i >= 0; i--) {
      const change = this.changes[i]!;
      if (change.time > time) continue;
      // A later manual selection cancels all future showers in an earlier run.
      const c = this.resolve(change, until);
      until = change.time;
      if (c.target === 'rain') return;
      if (c.rain > .3) return c.time + fadeDuration(c);
    }
  }

  /** Save the score. Rain impacts are reconstructed from it on demand. */
  write(w: BinaryWriter): void {
    w.u8(this.changes.length);
    for (const c of this.changes) {
      // Tag 3 starts automatic daylight. Only that tag carries an extra seed.
      w.u8(c.automaticSeed === undefined ? modes.indexOf(c.target) : 3);
      for (const value of [c.time, c.rain, c.wetness, c.dusk]) w.f64(value);
      if (c.automaticSeed !== undefined) w.u32(c.automaticSeed);
    }
  }

  /** Validate before replacing any state. */
  read(r: BinaryReader, allowAutomatic = true): void {
    const count = r.u8(), changes: Change[] = [];
    if (!count || count > maxChanges) throw new Error('Invalid climate history');
    for (let i = 0; i < count; i++) {
      const tag = r.u8();
      const target = allowAutomatic && tag === 3 ? 'sun' : modes[tag];
      const time = r.f64(), rain = r.f64(), wetness = r.f64(), dusk = r.f64();
      if (!target || !Number.isFinite(time) || time < 0 || time <= (changes.at(-1)?.time ?? -1)
          || ![rain, wetness, dusk].every(v => v >= 0 && v <= 1)) throw new Error('Invalid weather change');
      const automaticSeed = tag === 3 ? r.u32() : undefined;
      changes.push({ time, target, rain, wetness, dusk, automaticSeed });
    }
    this.changes = changes;
    this.revision++;
  }
}

/** Sample the same pulse at a crown, in its lee or from a trailing vine.
 * Mirroring the front also mirrors the direction in which vegetation bends. */
export function sampleWeather(world: InfiniteWorld, x: number, y: number, time: number, altitude = 0) {
  const base = world.climate.at(time);
  const height = world.canopyHeight(x, y);
  const exposure = 1 - clamp((height - altitude) / 130, 0, 1);
  const direction = hash(0, 0, world.seed) > .5 ? 1 : -1;
  const gust = streamGust(world.seed, direction * x, direction * y, time - .34 * (1 - exposure));
  const rain = base.rain * (.68 + .32 * noise(x * .42 - direction * time * .23, y * .42, world.seed + 211));
  // Water persists longer in sheltered stands than in exposed clearings.
  const wetness = base.wetness * (1 - .32 * exposure * (1 - base.rain));
  const wind = direction * gust * (.63 + .37 * exposure);
  return { rain, wetness, dusk: base.dusk, light: base.light, exposure, direction, gust, height, wind };
}

/** Signed response, damped but still visible in sheltered groups. */
export function windResponse(world: InfiniteWorld, x: number, y: number, time: number, delay = 0, altitude = 0): number {
  return sampleWeather(world, x, y, time - delay, altitude).wind;
}
