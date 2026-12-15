/** Optional field takes. Each failed or malformed file falls back independently to synthesis. */
import { decodePcmWav } from './pcm';
import type { SoundBuffer } from './synthesis';

export const FIELD_KINDS = ['forest', 'stream', 'drip', 'bird1', 'bird2', 'bird3'] as const;
export type FieldKind = typeof FIELD_KINDS[number];
export type FieldBank = Partial<Record<FieldKind, SoundBuffer>>;

/** Load local PCM files in parallel, accepting only the expected rate, layout and duration. */
export async function loadFieldBank(read: (kind: FieldKind) => Promise<Uint8Array>): Promise<FieldBank> {
  const bank: FieldBank = {};
  await Promise.all(FIELD_KINDS.map(async kind => {
    try {
      const bytes = await read(kind);
      if (bytes.length > 2_000_000) return;
      const pcm = decodePcmWav(bytes);
      const duration = pcm.channels[0]!.length / pcm.sampleRate;
      pcm.loop = kind === 'forest' || kind === 'stream';
      if (pcm.sampleRate !== 24000 || pcm.channels.length !== (kind === 'forest' ? 2 : 1)) return;
      if (duration < (pcm.loop ? 2 : .03) || duration > (pcm.loop ? 18 : 4)) return;
      bank[kind] = pcm;
    } catch {
      // A missing optional recording must never prevent Play or silence unrelated sounds.
    }
  }));
  return bank;
}

/** Separate starting phases and slightly different rates decorrelate concurrent copies of a loop. */
export function loopPhase(seed: number, name: string): number {
  let hash = seed;
  for (const char of name) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (Math.imul(hash ^ (hash >>> 16), 2246822519) >>> 0) / 4294967296;
}

/** Small independent rate offsets keep the same sample from lining up on successive passes. */
export function streamRate(slot: number): number {
  return [1, .936, 1.047][slot]!;
}

/** A missing take uses the ordinary tuned whistle. */
export function birdTake(take: number | undefined): FieldKind | undefined {
  return (['bird1', 'bird2', 'bird3'] as const)[take ?? -1];
}
