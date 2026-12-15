/** A short weather score in simulation seconds, shared by plants, light, rain and audio. */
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
}

const modes = ['sun', 'rain', 'dusk'] as const;
const maxChanges = 16;

/** Ease out of both endpoints so the first and last frames hold still. */
function smooth(t: number): number {
  const a = clamp(t, 0, 1);
  return a * a * (3 - 2 * a);
}

/** Bounded transition history supports interpolated frames, recent contacts and checkpoints. */
export class Climate {
  private changes: Change[] = [];
  revision = 0;

  constructor(start: Weather = CONFIG.startup.weather) { this.set(start); }

  /** Set a settled initial state, e.g. for a still or a freshly generated world. */
  set(target: Weather): void {
    const rain = Number(target === 'rain');
    this.changes = [{ time: 0, target, rain, wetness: rain, dusk: Number(target === 'dusk') }];
    this.revision++;
  }

  /** Selecting weather cancels any remaining review cues and starts at the current levels. */
  select(target: Weather, time: number): void {
    const { rain, wetness, dusk } = this.at(time);
    this.changes = this.changes.filter(c => c.time < time).slice(1 - maxChanges);
    this.changes.push({ time, target, rain, wetness, dusk });
    this.revision++;
  }

  /** One controlled shower. Ordinary travel has no automatic weather cycle. */
  review(): void {
    this.set('sun');
    this.select('rain', 6);
    this.select('sun', 14);
  }

  /** Water accumulates on leaves, then drains much more slowly than rain stops. */
  at(time: number) {
    let i = this.changes.length - 1;
    while (i > 0 && this.changes[i]!.time > time) i--;
    const change = this.changes[i]!;
    const { target } = change;
    const age = time - change.time;
    const { fadeSeconds, drySeconds } = CONFIG.weather;
    const fade = smooth(age / fadeSeconds);
    const raining = target === 'rain';
    const rain = lerp(change.rain, Number(raining), fade);
    const wetness = lerp(change.wetness, Number(raining), smooth(age / (raining ? fadeSeconds * 1.5 : drySeconds)));
    const dusk = lerp(change.dusk, Number(target === 'dusk'), fade);
    return { target, rain, wetness, dusk, light: (1 - .78 * dusk) * (1 - rain) };
  }

  /** Only the most recent shower can have a pending release at this instant. */
  release(time: number): number | undefined {
    for (let i = this.changes.length - 1; i >= 0; i--) {
      const c = this.changes[i]!;
      if (c.time > time) continue;
      if (c.target === 'rain') return;
      if (c.rain > .3) return c.time + CONFIG.weather.fadeSeconds;
    }
  }

  /** Save the score. Rain impacts are reconstructed from it on demand. */
  write(w: BinaryWriter): void {
    w.u8(this.changes.length);
    for (const c of this.changes) {
      w.u8(modes.indexOf(c.target));
      for (const value of [c.time, c.rain, c.wetness, c.dusk]) w.f64(value);
    }
  }

  /** Validate before replacing any state. */
  read(r: BinaryReader): void {
    const count = r.u8(), changes: Change[] = [];
    if (!count || count > maxChanges) throw new Error('Invalid climate history');
    for (let i = 0; i < count; i++) {
      const target = modes[r.u8()], time = r.f64(), rain = r.f64(), wetness = r.f64(), dusk = r.f64();
      if (!target || !Number.isFinite(time) || time < 0 || time <= (changes.at(-1)?.time ?? -1)
          || ![rain, wetness, dusk].every(v => v >= 0 && v <= 1)) throw new Error('Invalid weather change');
      changes.push({ time, target, rain, wetness, dusk });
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
