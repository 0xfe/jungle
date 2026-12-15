/** Bounded directional water playback and the balance between canopy, shore and weather. */
import type { AudioSettings, SoundFrame, SoundScene } from './mixer';

/** A nearby section of current. Pan is projected by the scene, gain includes distance and cover. */
export interface WaterSource { id: string; gain: number; pan: number }
/** A short, damped reflection of one-shots. Delay in seconds, linear send gain. */
export interface EarlyReflection { delay: number; gain: number; cutoff: number }

/** Signed horizontal position in the original isometric pan scale. Rotation
 * changes only stereo placement, never a source's world-space identity. */
export function stereoOffset(dx: number, dy: number, yaw = 0): number {
  return yaw ? (dx - dy) * Math.cos(yaw) + (dx + dy) * Math.sin(yaw) : dx - dy;
}

/** Optional local cues allow callers without a habitat map to keep the base mix. */
export interface SpatialScene {
  time: number;
  sources: WaterSource[];
  /** Only the nearest audible vent needs a directional voice. */
  lava?: WaterSource;
  /** Orbit in radians about vertical. Absent for the original isometric mix. */
  yaw?: number;
  reflection?: EarlyReflection;
  callGapScale?: number;
  daytimeInsects?: number;
}
export interface SpatialFrame { streams: WaterSource[]; lava?: WaterSource; reflection?: EarlyReflection }

/** Linear levels at the reference volume. Times are in seconds. */
export interface SpatialOptions {
  lavaGain?: number;
  forestGain: number;
  currentGain: number;
  pondGain: number;
  duskGain: number;
  referenceVolume: number;
  handoff: number;
  rustleScale: number;
}

/** Two audible reaches and one spare voice for the outgoing reach. */
export const STREAM_SLOTS = 3;

/** Preserve a source's playback offset when relative loudness changes or two reaches trade places. */
export class SpatialMix {
  private slots: WaterSource[] = [];

  reset(): void { this.slots = []; }

  /** Rank by level, then use stable identifiers for ties. A departing voice keeps its last pan. */
  private follow(input: WaterSource[], dt: number, fade: number): WaterSource[] {
    const strongest = input.slice().sort((a, b) => b.gain - a.gain || a.id.localeCompare(b.id)).slice(0, 2);
    while (this.slots.length < STREAM_SLOTS) this.slots.push({ id: '', gain: 0, pan: 0 });
    for (const source of strongest) {
      if (this.slots.some(slot => slot.id === source.id)) continue;
      const open = this.slots.filter(slot => !strongest.some(s => s.id === slot.id))
        .sort((a, b) => a.gain - b.gain)[0]!;
      // Never move a loud departing voice across the listener on a teleport.
      if (open.gain < .02) Object.assign(open, { id: source.id, gain: 0, pan: source.pan });
    }
    const blend = 1 - Math.exp(-dt / fade);
    for (const slot of this.slots) {
      const target = strongest.find(source => source.id === slot.id);
      slot.gain += ((target?.gain ?? 0) - slot.gain) * blend;
      if (target) slot.pan += (target.pan - slot.pan) * blend;
      if (!target && slot.gain < .001) Object.assign(slot, { id: '', gain: 0 });
    }
    return this.slots;
  }

  /** Smooth habitat changes independently of Web Audio, so the same handoffs survive offline rendering. */
  apply(frame: SoundFrame, scene: SoundScene, spatial: SpatialScene, settings: AudioSettings,
    options: SpatialOptions, dt: number, active: boolean): void {
    const volume = active ? Math.max(0, settings.ambience) : 0;
    const level = 2 * volume / (volume + options.referenceVolume);
    const slots = this.follow(spatial.sources, dt, options.handoff);
    const current = Math.min(1, slots.reduce((sum, source) => sum + source.gain, 0));
    // Slow independent swells break up the repetition of a short loop at a stationary camera.
    const time = spatial.time;
    frame.spatial = { streams: slots.map((source, i) => ({
      ...source, gain: level * options.currentGain * source.gain *
        (.92 + .12 * Math.sin(time * (.29 + i * .08) + i * 2) + .06 * Math.sin(time * .71 + i)),
    })) };
    if (spatial.lava) {
      frame.spatial.lava = { ...spatial.lava, gain: level * (options.lavaGain ?? 0) * spatial.lava.gain };
    }
    if (spatial.reflection) frame.spatial.reflection = spatial.reflection;
    if (frame.study) {
      frame.study.stream = 0;
      frame.study.gust *= options.rustleScale;
    }
    frame.beds.leaves = level * options.forestGain * (.46 + .54 * scene.canopy) *
      (.94 + .08 * Math.sin(time * .37) + .1 * Math.sin(time * .113));
    frame.beds.water = level * options.pondGain * Math.sqrt(scene.water) * (1 - current * .8);
    const insects = scene.night + (1 - scene.night) * (spatial.daytimeInsects ?? 0);
    frame.beds.insects = level * options.duskGain * insects * (.55 + .45 * scene.canopy);
    // Gentle late-evening swells continue across loop boundaries. Rain masks the high chorus.
    frame.beds.insects *= (.89 + .11 * Math.sin(time * .67) + .07 * Math.sin(time * 1.37)) * (1 - .38 * scene.rain);
    frame.beds.rain *= .98 + .10 * Math.sin(time * .83) + .06 * Math.cos(time * .31);
    if (!frame.study) for (const event of frame.events) if (event.kind === 'step') event.gain *= .2;
  }
}
