/** Optional field takes. Each failed or malformed file falls back independently to synthesis. */
import { decodePcmWav } from './pcm';
import type { SoundBuffer } from './synthesis';

/** A current slot keeps its own running loop even while its reach fades out. */
export const STREAM_TAKES = ['stream', 'stream2', 'stream3'] as const;
/** Keep the base drip available to callers that omit a take or ship just one recording. */
export const DRIP_TAKES = ['drip', 'drip2', 'drip3'] as const;
/** Only the spatial planner requests recorded bird phrases. */
export const CALL_TAKES = {
  bird: ['bird1', 'bird2', 'bird3'],
  gull: ['gull1', 'gull2', 'gull3'],
} as const;
export const FIELD_KINDS = ['forest', ...STREAM_TAKES, ...DRIP_TAKES, ...CALL_TAKES.bird, ...CALL_TAKES.gull] as const;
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
      pcm.loop = kind === 'forest' || STREAM_TAKES.some(name => name === kind);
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

/** Pick from the other takes using a supplied uniform draw in [0, 1). */
export function nextTake(takes: readonly FieldKind[], previous: number | undefined, draw: number): number {
  if (previous === undefined) return Math.floor(draw * takes.length);
  return (previous + 1 + Math.floor(draw * (takes.length - 1))) % takes.length;
}

/** Both sinks fall back to the base voice if a recording is absent. */
export function eventTake({ kind, take }: { kind: string; take?: number }): FieldKind | undefined {
  if (take === undefined) return;
  if (kind === 'drip') return DRIP_TAKES[take];
  if (kind === 'bird' || kind === 'gull') return CALL_TAKES[kind][take];
}
