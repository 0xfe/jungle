/** Coordinated bird phrases for the spatial soundscape, independent of world RNG. */
import { stereoOffset } from './spatial';
import type { AudioEvent, SoundEmitter, SoundScene, SoundscapeOptions } from './mixer';
import { BIRD_KINDS, type BirdKind } from './synthesis';
import { CALL_TAKES, loopPhase, nextTake } from './field';

/** Times are in seconds. History is capped by both age and distinct caller count. */
export interface FlockOptions {
  quietMinSeconds: number;
  quietMaxSeconds: number;
  replyChance: number;
  historySeconds: number;
  maxHistory: number;
  leadGain: number;
  gullRestSeconds?: number;
}

/** A candidate exists for one planning update. No agent is retained by the mixer. */
interface Candidate {
  id: string;
  kind: BirdKind;
  gain: number;
  pan: number;
  rate: number;
}

/** A dense intervening crown takes the edge off a nearby sound. */
export function transmission(emitter: Pick<SoundEmitter, 'cover'>): number {
  return 1 - .6 * Math.min(1, Math.max(0, emitter.cover ?? 0));
}

/** Some consumers supply a named bird call without the generic bird flag. */
export function sings(emitter: SoundEmitter): boolean {
  return emitter.call ? BIRD_KINDS.some(kind => kind === emitter.call) : emitter.bird;
}

/** One lead may invite one softer answer. A group rest survives complete emitter churn. */
export class Flock {
  private time = 0;
  private nextLead = 1.5;
  private nextGull = 0;
  private reply?: { at: number; id: string; x: number; y: number };
  private lastKind?: BirdKind;
  private readonly lastTake: Partial<Record<keyof typeof CALL_TAKES, number>> = {};
  private readonly cooling = new Map<string, number>();
  private randomState: number;
  private readonly tuning: FlockOptions;

  constructor(private readonly options: SoundscapeOptions) {
    this.randomState = options.seed ?? 123;
    this.tuning = options.flock ?? {
      quietMinSeconds: 6, quietMaxSeconds: 9.5, replyChance: .34,
      historySeconds: 16, maxHistory: 64, leadGain: .85,
    };
  }

  /** Only draw for a real opportunity, never for every frame a bird is visible. */
  private random(): number {
    this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0;
    return this.randomState / 4294967296;
  }

  /** Expose the number of retained IDs for bounded-memory checks. */
  get size(): number { return this.cooling.size; }

  /** Keep individual pause and per-voice interval controls independent of group timing. */
  private remember(candidate: Candidate): void {
    const { callGapMin = 1.5, callGapMax = 6, sounds } = this.options;
    const { maxHistory, historySeconds, quietMinSeconds } = this.tuning;
    const variation = this.random();
    // Share this rest across shoreline caller IDs without delaying other species.
    if (candidate.kind === 'gull') {
      this.nextGull = this.time + (this.tuning.gullRestSeconds ?? 0) * (1 + variation);
    }
    if (maxHistory <= 0 || historySeconds <= 0) return;
    const delay = (callGapMin + variation * (callGapMax - callGapMin))
      * (sounds?.[candidate.kind]?.intervalScale ?? 1);
    this.cooling.set(candidate.id, this.time + Math.min(historySeconds, quietMinSeconds + delay));
    if (this.cooling.size > maxHistory) this.cooling.delete(this.cooling.keys().next().value!);
  }

  /** Prefer nearby leads, vary the species and leave space for a more distant reply. */
  private choose(scene: SoundScene, nearby: readonly SoundEmitter[], answering?: string): Candidate | undefined {
    const { radius = 5, sounds, chorus = true } = this.options;
    let best: Candidate | undefined, bestScore = 0;
    for (const a of nearby) {
      if (a.loop || !sings(a) || a.id === answering || this.cooling.has(a.id)) continue;
      const kind = (a.call ?? 'bird') as BirdKind;
      if (sounds?.[kind]?.enabled === false || (kind === 'gull' && this.time < this.nextGull)) continue;
      const dx = a.x - scene.x, dy = a.y - scene.y;
      const gain = (1 - Math.hypot(dx, dy, a.z ?? 0) / radius) ** 1.25 * transmission(a);
      if (gain < .08) continue;
      // Two shoreline birds can otherwise alternate the same loud call for a minute.
      const novelty = kind === this.lastKind ? .25 : 1;
      // A loud shoreline pair would otherwise take nearly every second turn.
      const score = (answering ? 1 - Math.abs(gain - .35) : gain) * novelty *
        (kind === 'gull' ? .65 : 1) * (.7 + .3 * this.random());
      if (score <= bestScore) continue;
      bestScore = score;
      best = { id: a.id, kind, gain, pan: Math.max(-1, Math.min(1, stereoOffset(dx, dy, scene.spatial?.yaw) / radius)), rate: a.rate ?? 1 };
    }
    // A canopy voice can fill an empty scene. With local birds it rarely leads.
    if (!chorus || scene.canopy <= .06 || (best && this.random() > (answering ? .35 : .06))) return best;
    const choices = BIRD_KINDS.filter(kind => kind !== 'gull' && sounds?.[kind]?.enabled !== false &&
      answering !== 'canopy/' + kind && !this.cooling.has('canopy/' + kind));
    if (!choices.length) return best;
    const kind = choices[Math.floor(this.random() * choices.length)]!;
    const side = this.random() < .5 ? -1 : 1;
    return { id: 'canopy/' + kind, kind, gain: .15 + .16 * scene.canopy, pan: side * (.42 + .4 * this.random()), rate: 1 };
  }

  /** Re-evaluate live emitters when an answer is due. Mutes and jumps cancel it. */
  update(scene: SoundScene, nearby: readonly SoundEmitter[], dt: number, audible: boolean,
    wildlife: number): AudioEvent | undefined {
    this.time += dt;
    for (const [id, expiry] of this.cooling) if (expiry <= this.time) this.cooling.delete(id);
    if (!audible || !wildlife || !dt) {
      this.reply = undefined;
      return;
    }
    if (this.reply && Math.hypot(this.reply.x - scene.x, this.reply.y - scene.y) > (this.options.radius ?? 5) / 2) {
      this.reply = undefined;
    }
    if (this.time < (this.reply?.at ?? this.nextLead)) return;
    const answer = this.reply;
    this.reply = undefined;
    const chosen = this.choose(scene, nearby, answer?.id);
    if (!chosen) return;
    this.remember(chosen);
    this.lastKind = chosen.kind;
    const { quietMinSeconds, quietMaxSeconds, replyChance, leadGain } = this.tuning;
    const { pitchMin = .8, pitchMax = 1.24 } = this.options;
    const rate = chosen.rate * (pitchMin + this.random() * (pitchMax - pitchMin));
    const weather = 1 + .45 * scene.rain + .85 * scene.night;
    // Apply a change in habitat at the next phrase. Crossing a boundary never
    // shortens a rest already in progress or resets individual caller history.
    const rest = scene.spatial?.callGapScale ?? 1;
    if (!answer) {
      const gap = quietMinSeconds + this.random() * (quietMaxSeconds - quietMinSeconds);
      this.nextLead = this.time + gap * weather * rest;
      if (this.random() < replyChance / (weather * rest)) {
        const duration = (this.options.sounds?.[chosen.kind]?.duration ?? 1.8)
          / (rate * (this.options.sounds?.[chosen.kind]?.speed ?? 1));
        this.reply = { id: chosen.id, at: this.time + duration + .45 + this.random(), x: scene.x, y: scene.y };
      }
    } else {
      this.nextLead = Math.max(this.nextLead, this.time + quietMinSeconds * rest);
    }
    const gain = .55 * chosen.gain * wildlife * leadGain * (answer ? .45 : 1)
      * (chosen.kind === 'gull' ? .6 : 1) / weather;
    const event: AudioEvent = { kind: chosen.kind, pan: chosen.pan, rate, gain };
    const kind = chosen.kind;
    if (kind === 'bird' || kind === 'gull') {
      // Derive the new gull selection without advancing the flock's schedule RNG.
      const draw = kind === 'bird' ? this.random() : loopPhase(this.randomState, chosen.id);
      event.take = nextTake(CALL_TAKES[kind], this.lastTake[kind], draw);
      this.lastTake[kind] = event.take;
    }
    return event;
  }
}
