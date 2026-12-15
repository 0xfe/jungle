/** Spatial environment and shared bird rests for the opt-in stream soundscape. */
import type { AudioSettings, SoundScene } from './mixer';

/** Physical observations from the simulation. Positions are in the listener's coordinate system. */
export interface StudyScene {
  time: number;
  water: number;
  waterPan: number;
  gust: number;
  gustPan: number;
  impacts: readonly { id: string; x: number; y: number; time: number }[];
}

/** Linear gains at the default ambience setting and limits on shared quiet intervals. */
export interface StudyOptions {
  streamGain: number;
  gustGain: number;
  dripGain: number;
  quietMinSeconds: number;
  quietMaxSeconds: number;
}

/** The study bank is separate so a regular sound frame needs only the original buffers. */
export interface StudyFrame {
  stream: number;
  streamPan: number;
  gust: number;
  gustPan: number;
  drips: { kind: 'drip'; rate: number; pan: number; gain: number }[];
}

/** Reach full left or right at the edge of the listening area. */
function pan(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

/** Small stable variations avoid identical pitch across consecutive drops. */
function dripRate(id: string): number {
  let hash = 0;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return .8 + .4 * ((hash >>> 0) / 4294967296);
}

/** Fixed state independent of flock size, number of contacts or distance travelled. */
export class StudyMix {
  private previousTime?: number;
  private quiet = 1.5;

  constructor(private readonly referenceVolume: number, private readonly options: StudyOptions = {
    streamGain: .22, gustGain: .12, dripGain: .34, quietMinSeconds: 5, quietMaxSeconds: 12,
  }) {}

  /** A barely audible bird at the edge shouldn't occupy the whole flock's next turn. */
  admitBird(gain: number, variation: number): boolean {
    if (gain < .055 || this.quiet > 0) return false;
    const { quietMinSeconds, quietMaxSeconds } = this.options;
    this.quiet = quietMinSeconds + (quietMaxSeconds - quietMinSeconds) * variation;
    return true;
  }

  /** Consume the overlapping impact window even during pause or mute, so nothing queues. */
  update(sample: StudyScene, scene: SoundScene, settings: AudioSettings, dt: number, active: boolean,
    radius: number, maxEvents: number): StudyFrame {
    this.quiet -= dt;
    const previous = this.previousTime;
    this.previousTime = sample.time;
    // Curved response preserves zero and avoids a 20× jump at the top of the slider.
    const volume = active ? Math.max(0, settings.ambience) : 0;
    const level = 2 * volume / (volume + this.referenceVolume);
    const frame: StudyFrame = {
      stream: level * this.options.streamGain * sample.water, streamPan: pan(sample.waterPan),
      gust: level * this.options.gustGain * sample.gust, gustPan: pan(sample.gustPan),
      drips: [],
    };
    if (!level || !settings.master || !this.options.dripGain || !dt) return frame;

    // Successive samples overlap. Only consume (last time, now], and deduplicate
    // repeated observations of one impact in the same sample by its stable ID.
    const since = previous === undefined ? sample.time - dt : previous;
    if (!sample.impacts.length) return frame;
    const seen = new Set<string>();
    for (const impact of sample.impacts) {
      if (frame.drips.length >= maxEvents) break;
      if (impact.time <= since || impact.time > sample.time || seen.has(impact.id)) continue;
      const dx = impact.x - scene.x, dy = impact.y - scene.y;
      const distance = Math.hypot(dx, dy);
      if (distance >= radius) continue;
      seen.add(impact.id);
      frame.drips.push({
        kind: 'drip', rate: dripRate(impact.id), pan: pan((dx - dy) / radius),
        gain: level * this.options.dripGain * (1 - distance / radius) ** 2,
      });
    }
    return frame;
  }
}
