/** Directional gusts, bounded contact planning and the stream study's bird rests. */
import { stereoOffset } from './spatial';
import type { AudioSettings, SoundScene, SoundscapeOptions } from './mixer';
import type { AnimalHit, ImpactKind } from './study';
import { transmission } from './flock';
import { DRIP_TAKES, loopPhase, nextTake } from './field';

/** Legacy stream contacts are heavy water drops. Wildlife and rain supply a material. */
export interface Impact {
  id: string;
  x: number;
  y: number;
  time: number;
  kind?: 'rain' | 'drip' | 'hoof' | 'landing';
  material?: 'water' | 'leaf' | 'soil';
  /** A small sound may fall silent before the edge of the listening area. */
  range?: number;
  /** Intervening foliage cover, normalized as for other wildlife emitters. */
  cover?: number;
}

/** The browser and the offline renderer use the same per-voice controls.
 * A hoof in water replaces a step. Landing is independent of calls and rain. */
export function impactTuning(kind: ImpactKind, sounds: SoundscapeOptions['sounds']) {
  if (kind === 'splash' || kind === 'hoof') return sounds?.step;
  if (kind === 'drip' || kind === 'flutter') return;
  return sounds?.rain;
}

/** Select exactly one voice per contact, regardless of simultaneous weather. */
function impactVoice({ kind, material = 'water' }: Impact): ImpactKind {
  if (kind === 'landing') return 'flutter';
  if (kind === 'hoof') return material === 'water' ? 'splash' : 'hoof';
  if (material === 'leaf') return 'leafHit';
  if (material === 'soil') return 'soilHit';
  return kind === 'rain' ? 'rainHit' : 'drip';
}

/** Physical observations from the simulation. Positions are in the listener's coordinate system. */
export interface StudyScene {
  time: number;
  water: number;
  waterPan: number;
  gust: number;
  gustPan: number;
  impacts: readonly Impact[];
}

/** Linear gains at the default ambience setting and limits on shared quiet intervals. */
export interface StudyOptions {
  streamGain: number;
  gustGain: number;
  dripGain: number;
  quietMinSeconds: number;
  quietMaxSeconds: number;
}

/** Retain the simulation ID and time for synchronization checks in offline captures. */
export interface ImpactSound {
  id: string;
  time: number;
  material: NonNullable<Impact['material']>;
  kind: ImpactKind;
  /** Optional excerpt for a heavy drop striking water. */
  take?: number;
  rate: number;
  pan: number;
  gain: number;
}

/** The spatial mix uses its own water sources and shares the gust and impact paths. */
export interface StudyFrame {
  stream: number;
  streamPan: number;
  gust: number;
  gustPan: number;
  drips: ImpactSound[];
}

/** Reach full left or right at the edge of the listening area. */
function pan(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

/** Keep the recording rates used by the original stream and shower studies. */
function dripRate(id: string): number {
  let hash = 0;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return .8 + .4 * ((hash >>> 0) / 4294967296);
}

/** Fixed state independent of flock size, number of contacts or distance travelled. */
export class StudyMix {
  private previous?: { time: number; x: number; y: number; active: boolean };
  private quiet = 1.5;
  private lastDrop?: number;

  constructor(private readonly referenceVolume: number, private readonly options: StudyOptions = {
    streamGain: .22, gustGain: .12, dripGain: .34, quietMinSeconds: 5, quietMaxSeconds: 12,
  }, private readonly contacts: Record<AnimalHit, number> = { hoof: .12, splash: .26, flutter: .24 },
    private readonly sounds?: SoundscapeOptions['sounds']) {}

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
    const previous = this.previous;
    this.previous = { time: sample.time, x: scene.x, y: scene.y, active };
    // Curved response preserves zero and avoids a 20× jump at the top of the slider.
    const volume = active ? Math.max(0, settings.ambience) : 0;
    const level = 2 * volume / (volume + this.referenceVolume);
    const frame: StudyFrame = {
      stream: level * this.options.streamGain * sample.water, streamPan: pan(sample.waterPan),
      gust: level * this.options.gustGain * sample.gust, gustPan: pan(sample.gustPan),
      drips: [],
    };
    if (!active || !settings.master || !dt) return frame;

    // Successive samples overlap. Only consume (last time, now], and deduplicate
    // repeated observations of one impact in the same sample by its stable ID.
    // A listener arriving at a new place cannot hear the previous interval.
    // Reset the cursor after suspended playback or an unusually long clock gap.
    if (previous && (!previous.active || sample.time - previous.time > .25 ||
        Math.hypot(scene.x - previous.x, scene.y - previous.y) > radius / 2)) return frame;
    const since = previous?.time ?? sample.time - Math.min(dt, .25);
    if (!sample.impacts.length) return frame;
    const seen = new Set<string>();
    for (const impact of sample.impacts) {
      if (frame.drips.length >= maxEvents) break;
      if (impact.time <= since || impact.time > sample.time || seen.has(impact.id)) continue;
      const dx = impact.x - scene.x, dy = impact.y - scene.y;
      const distance = Math.hypot(dx, dy);
      const range = Math.min(radius, impact.range ?? radius);
      if (distance >= range) continue;
      seen.add(impact.id);
      const material = impact.material ?? 'water';
      const kind = impactVoice(impact);
      const tuning = impactTuning(kind, this.sounds);
      if (tuning?.enabled === false || tuning?.gain === 0) continue;
      let gain: number, rate: number;
      if (kind === 'hoof' || kind === 'splash' || kind === 'flutter') {
        gain = this.contacts[kind] * Math.min(1, settings.wildlife);
        // Animal IDs often differ by just the final digit. Scramble that
        // digit too, so consecutive hooves don't give a mechanical beat.
        rate = .84 + .32 * loopPhase(0, impact.id);
      } else {
        gain = level * this.options.dripGain * (impact.kind === 'rain' ? .43 : 1);
        const heavyTap = impact.kind === 'drip' && kind !== 'drip';
        rate = dripRate(impact.id) * (heavyTap ? .73 : 1);
      }
      if (gain <= 0) continue;
      const contact: ImpactSound = {
        id: impact.id, time: impact.time, material, kind, rate, pan: pan(stereoOffset(dx, dy, scene.spatial?.yaw) / range),
        gain: gain * (1 - distance / range) ** 2 * transmission(impact),
      };
      if (kind === 'drip') {
        this.lastDrop = nextTake(DRIP_TAKES, this.lastDrop, loopPhase(0, impact.id));
        contact.take = this.lastDrop;
      }
      frame.drips.push(contact);
    }
    return frame;
  }
}
