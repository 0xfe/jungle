/** Deterministic fine detail baked into shared PCM. No extra live voices or per-frame noise generators. */
import type { SoundBuffer } from './synthesis';

/** Scatter short, band-limited rustles or resonant droplets into an existing sample.
 * The tapered attack and release keep transients away from loop seams. */
function scatter(samples: Float32Array, rate: number, random: () => number, density: number,
  length: number, level: number, pitch: number, resonance: number) {
  const events = Math.round(samples.length / rate * density);
  for (let i = 0; i < events; i++) {
    const count = Math.floor(rate * length * (.45 + random()));
    const start = Math.floor((samples.length - count - 2) * random()) + 1;
    if (start < 1 || count < 2 || start + count >= samples.length) continue;
    const hz = Math.min(.3 * rate, pitch * (.6 + random() ** 2 * 1.8));
    const gain = level * (.15 + .85 * random() ** 2);
    const smoothing = Math.min(1, 5 * hz / rate);
    let body = 0, bass = 0;
    for (let j = 0; j < count; j++) {
      const u = j / count;
      const amplitude = gain * Math.min(1, 32*u) * (1-u)**3;
      body += (2 * random() - 1 - body) * smoothing;
      bass += (body - bass) * smoothing * .18;
      const bubble = Math.sin(2 * Math.PI * hz * j / rate * (1 + .18 * u));
      samples[start + j]! += amplitude * (body - bass + resonance * bubble);
    }
  }
}

/** A separate seeded stream per channel puts individual drops and leaves in different places. */
export function surfaceSound(kind: string, samples: Float32Array, rate: number, seed: number, level = 1) {
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const layer = (density: number, length: number, gain: number, hz: number, ring = 0) =>
    scatter(samples, rate, random, density, length, gain * level, hz, ring);
  switch (kind) {
    case 'forest': case 'leaves': case 'gust':
      // Groups of broad blades rub, punctuated by an occasional dry tip.
      layer(7, .22, kind === 'forest' ? .021 : .065, 1250);
      layer(3.2, .045, .024, 3800);
      break;
    case 'rain':
      layer(63, .048, .17, 2100, .23);
      layer(11, .10, .12, 620, .52);
      break;
    case 'water': case 'stream': case 'stream2': case 'stream3':
      layer(17, .095, .022, 820, .62);
      layer(5, .17, .018, 210);
      break;
    case 'insects':
      layer(6, .29, .0018, 3100, 1.1);
      break;
    case 'flutter': case 'step': case 'hoof':
      layer(46, .038, .083, kind === 'flutter' ? 3100 : 1250);
      break;
    case 'leafHit': case 'soilHit':
      layer(54, .027, .055, kind === 'leafHit' ? 2850 : 680, .24);
      break;
    case 'splash': case 'rainHit': case 'drip': case 'drip2': case 'drip3':
      layer(49, .038, .044, 1260, .67);
      break;
    case 'lava':
      layer(14, .09, .098, 1450, .12);
      layer(5, .28, .14, 160, .31);
  }
}

/** Preserve the source files and shared decoded bank. Add breath only where a recorded
 * animal is actually vocalizing, tracking its envelope with a short, damped follower. */
export function recordedDetail(name: string, pcm: SoundBuffer, seed: number): SoundBuffer {
  const channels = pcm.channels.map((original, channel) => {
    const samples = original.slice();
    let state = seed + channel * 8161;
    if (/^(elephant|tiger|bird|gull)/.test(name)) {
      const large = name === 'elephant' || name === 'tiger';
      let level = 0, breath = 0, body = 0;
      for (let i = 1; i < samples.length - 1; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        const s = original[i]!;
        level += (Math.abs(s) - level) * .012;
        breath += (state / 2147483648 - 1 - breath) * (large ? .09 : .38);
        body += (s - body) * (large ? .065 : .21);
        const taper = Math.min(1, (samples.length - 1 - i) / (.024 * pcm.sampleRate));
        samples[i] = s * .96 + taper * (body * .14 + level * breath * .4);
      }
    } else surfaceSound(name, samples, pcm.sampleRate, state);
    return samples;
  });
  return { ...pcm, channels };
}

/** One mono loop shared by all volcanic sites. Keep this low rumble distinct from the
 * individual higher crackles. A short overlap makes the turbulence continuous. */
export function lavaSound(rate: number, seed: number): SoundBuffer {
  const length = Math.round(rate * 6.8), overlap = Math.round(.42 * rate);
  const data = new Float32Array(length + overlap);
  let low = 0, floor = 0;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    low += (seed / 2147483648 - 1 - low) * Math.min(1, 780 / rate);
    floor += (low - floor) * Math.min(1, 265 / rate);
    data[i] = (low - floor) * (.64 + .2 * Math.sin(2.3*i/rate) + .12 * Math.sin(5.4*i/rate));
  }
  for (let i = 0; i < overlap; i++) {
    const angle = Math.PI * i / (2 * overlap);
    data[i] = data[i]! * Math.sin(angle) + data[length + i]! * Math.cos(angle);
  }
  const samples = data.slice(0, length);
  surfaceSound('lava', samples, rate, seed);
  return { sampleRate: rate, channels: [samples], loop: true };
}

/** Three gain knots follow the syllable, contact and release of each individual voice.
 * The planner's seeded playback rate selects an accent. Both sinks use the same envelope. */
export function articulation(kind: string, rate: number) {
  const weight = Math.sin(rate * 81.75 + kind.length * 3.7);
  const emphasis = Math.cos(rate * 117.1 + kind.length);
  switch (kind) {
    case 'step': case 'hoof': case 'splash': case 'flutter':
    case 'leafHit': case 'soilHit': case 'rainHit': case 'drip':
      return { peak: .19, body: 1 + .14 * weight, release: .82 + .35 * emphasis };
    case 'tiger': case 'elephant':
      return { peak: .42 + .15 * weight, body: .97 + .09 * emphasis, release: .89 - .12 * weight };
    default:
      return { peak: .49 + .22 * weight, body: .97 + .17 * emphasis, release: .87 - .29 * weight };
  }
}
