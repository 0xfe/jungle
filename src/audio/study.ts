/** Deterministic mono sounds for water, weather and wildlife. The sink supplies stereo position. */
import { surfaceSound } from './detail';
import type { SoundBuffer } from './synthesis';

/** The heavy stream drip can use a recording. Small impacts share three short PCM buffers. */
export const PATTER = ['leafHit', 'soilHit', 'rainHit'] as const;
/** Each contact gets a single buffer, including the whole wing fold or splash tail. */
export const ANIMAL_HITS = ['hoof', 'splash', 'flutter'] as const;
export type AnimalHit = typeof ANIMAL_HITS[number];
export type ImpactKind = 'drip' | typeof PATTER[number] | AnimalHit;
export type StudyKind = 'stream' | 'gust' | ImpactKind;

/** Local noise source. Building or skipping a buffer never advances the world clock or RNG. */
function noiseSource(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2147483648 - 1;
  };
}

/** A short splash followed by the higher, rising resonance of an air bubble. */
function drip(rate: number, noise: () => number): Float32Array {
  const samples = new Float32Array(Math.round(rate * .24));
  let splash = 0;
  for (let i = 1; i < samples.length - 1; i++) {
    const t = i / rate, u = Math.max(0, t - .009);
    splash += (noise() - splash) * .55;
    const contact = (.35 * splash + .1 * Math.sin(2 * Math.PI * 440 * t))
      * Math.min(1, t / .0015) * Math.exp(-t * 155);
    const bubble = Math.sin(2 * Math.PI * (930 * u + 3100 * u * u))
      * .205 * Math.min(1, u / .003) * Math.exp(-u * 44);
    samples[i] = contact + bubble;
  }
  return samples;
}

/** A leaf flexes with a short resonant slap, soil absorbs the high frequencies,
 * and a small water contact has a brighter tail than the large stream drop. */
function patter(kind: typeof PATTER[number], rate: number, noise: () => number): Float32Array {
  const samples = new Float32Array(Math.round(rate * .085));
  let body = 0;
  for (let i = 1; i < samples.length - 1; i++) {
    const t = i / rate, input = noise();
    body += (input - body) * .25;
    const edge = input - body;
    const attack = Math.min(1, t * 1600);
    const tap = kind === 'soilHit' ? .59 * body
      : kind === 'leafHit' ? .22 * edge + .23 * Math.sin(2 * Math.PI * t * (620 - 1900 * t))
      : .27 * edge + .17 * Math.sin(2 * Math.PI * t * (1520 + 8900 * t));
    samples[i] = attack * tap * Math.exp(-t * (kind === 'leafHit' ? 98 : 156));
  }
  return samples;
}

/** A shallow hoof displaces a small pocket of water. Scatter the bubbles at
 * different offsets so their rising pitches blend into the wash. */
function splashTail(samples: Float32Array, rate: number, noise: () => number): void {
  for (let i = 0; i < 10; i++) {
    const start = Math.round(rate * (.012 + .115 * noise() ** 2));
    const pitch = 420 + 1550 * noise() ** 2;
    for (let j = start; j < samples.length - 1; j++) {
      const t = (j - start) / rate;
      samples[j]! += .071 * Math.sin(2 * Math.PI * pitch * t * (1 + 2 * t))
        * Math.min(1, t / .002) * Math.exp(-t * 94);
    }
  }
}

/** The toe or twig takes the initial weight. Air, water and soil have
 * different noise bands and decay times over that first dull knock. */
function animalHit(kind: AnimalHit, rate: number, noise: () => number): Float32Array {
  const wing = kind === 'flutter', wet = kind === 'splash';
  const samples = new Float32Array(Math.round(rate * (wing ? .22 : wet ? .2 : .12)));
  let bass = 0, body = 0, edge = 0;
  for (let i = 1; i < samples.length - 1; i++) {
    const t = i / rate, input = noise();
    bass += (input - bass) * .042;
    body += (input - body) * .17;
    edge += (input - edge) * .58;
    const knock = (bass + .13 * Math.sin(2 * Math.PI * t * (wing ? 310 : 138))) * Math.exp(-t * 66);
    let texture: number;
    if (wing) {
      // A broad stroke and a softer rustle as the flight feathers close.
      const fold = Math.exp(-(((t - .039) / .024) ** 2)) + .64 * Math.exp(-(((t - .132) / .035) ** 2));
      texture = (.67 * body + .09 * (edge - body)) * fold;
    } else if (wet) {
      texture = .44 * body * Math.exp(-t * 16) + .095 * (edge - body) * Math.exp(-t * 27);
    } else {
      texture = (.21 * body + .041 * edge) * Math.exp(-t * 48);
    }
    samples[i] = Math.min(1, t / .005, (samples.length - i) / (.01 * rate))
      * ((wing ? .35 : wet ? .68 : 1) * knock + texture);
  }
  if (wet) splashTail(samples, rate, noise);
  return samples;
}

/** In a running stream, many small bubbles overlap at irregular pitches and intervals. */
function addBubbles(samples: Float32Array, rate: number, noise: () => number): void {
  for (let start = 0; start < samples.length; start += Math.max(1, Math.round(rate * (.012 + .01 * noise())))) {
    const frequency = 320 + 1650 * noise() ** 2;
    const level = .022 + .021 * noise();
    for (let j = 0; j < rate * .09 && start + j < samples.length; j++) {
      const t = j / rate;
      const phase = 2 * Math.PI * frequency * t * (1 + 1.8 * t);
      samples[start + j]! += level * Math.sin(phase) * Math.min(1, t / .003) * Math.exp(-t * 76);
    }
  }
}

/** Crossfade uncorrelated noise at equal power. Different loop lengths keep the beds independent. */
function bed(stream: boolean, rate: number, noise: () => number): Float32Array {
  const length = Math.round(rate * (stream ? 8.7 : 6.1)), overlap = Math.round(rate * .35);
  const samples = new Float32Array(length + overlap);
  let bass = 0, body = 0, detail = 0, movement = 0;
  // Groups of leaves turn in little flurries within the broad sweep of air.
  const flutter = noiseSource(Math.floor(1e6 * noise()));
  let next = 0, target = 0;
  for (let i = 0; i < samples.length; i++) {
    const input = noise();
    bass += (input - bass) * .012;
    body += (input - body) * .105;
    detail += (input - detail) * .53;
    if (stream) {
      samples[i] = .71 * (body - bass) + .07 * (detail - body);
      continue;
    }
    if (i >= next) {
      next = i + Math.max(1, Math.round(rate * (.09 + .075 * flutter())));
      target = flutter() ** 2;
    }
    movement += (target - movement) * .0015;
    samples[i] = .36 * (body - bass) + (.08 + .35 * movement) * (detail - body);
  }
  if (stream) addBubbles(samples, rate, noise);
  for (let i = 0; i < overlap; i++) {
    const phase = Math.PI * .5 * i / overlap;
    samples[i] = samples[length + i]! * Math.cos(phase) + samples[i]! * Math.sin(phase);
  }
  return samples.subarray(0, length);
}

/** Synthesize once on entry. No PCM allocation or signal generation per impact. */
export function synthesizeStudy(kind: StudyKind, sampleRate = 24000, seed = 123): SoundBuffer {
  const noise = noiseSource(seed + (kind === 'stream' ? 1103 : kind === 'gust' ? 4201 : 7669));
  const loop = kind === 'stream' || kind === 'gust';
  const samples = loop ? bed(kind === 'stream', sampleRate, noise)
    : kind === 'drip' ? drip(sampleRate, noise)
    : kind === 'hoof' || kind === 'splash' || kind === 'flutter' ? animalHit(kind, sampleRate, noise)
    : patter(kind, sampleRate, noise);
  surfaceSound(kind, samples, sampleRate, seed + 3089);
  return { sampleRate, channels: [samples], loop };
}
