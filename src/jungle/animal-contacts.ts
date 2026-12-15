/** Short, world-space contact history shared by presentation and the sound planner. */
import type { BinaryReader, BinaryWriter } from '../agents';
import type { Vec2 } from '../iso/math';

/** A contact belongs to an animal, even when its home chunk goes to sleep. */
export interface AnimalContact extends Vec2 {
  id: string;
  time: number;
  kind: 'hoof' | 'landing';
  material: 'water' | 'soil' | 'leaf';
}

/** Enough for a full ripple and several overlapping audio windows, even at a run.
 * Discard expired entries on insertion. Idle animals do no maintenance per tick. */
const capacity = 16;
const surfaces = ['water', 'soil', 'leaf'] as const;

/** Neither muting nor rendering less frequently can consume an event. */
export class AnimalContacts {
  private readonly history: AnimalContact[] = [];
  private sequence = 0;
  get events(): readonly AnimalContact[] { return this.history; }

  /** Simultaneous hooves are separate even when quantized to one fixed tick. */
  add(owner: string, time: number, x: number, y: number, kind: AnimalContact['kind'], material: AnimalContact['material']) {
    const events = this.history;
    while (events.length && time - events[0]!.time > 1.25) events.shift();
    this.sequence = (this.sequence + 1) >>> 0;
    if (events.length === capacity) events.shift();
    events.push({ id: owner + '/' + kind + '/' + this.sequence, time, x, y, kind, material });
  }

  /** Only leaf impacts are landings, so one byte identifies both fields. */
  write(w: BinaryWriter): void {
    w.u32(this.sequence);
    w.u8(this.history.length);
    for (const hit of this.history) {
      w.f64(hit.time);
      w.f64(hit.x);
      w.f64(hit.y);
      w.u8(surfaces.indexOf(hit.material));
    }
  }

  /** Reject malformed histories before admitting an agent to the active world. */
  read(r: BinaryReader, owner: string): void {
    this.sequence = r.u32();
    const count = r.u8();
    if (count > capacity) throw new Error('Invalid contact count');
    this.history.length = 0;
    for (let i = 0; i < count; i++) {
      const time = r.f64(), x = r.f64(), y = r.f64(), material = surfaces[r.u8()];
      if (!material || time < (this.history.at(-1)?.time ?? 0)) throw new Error('Invalid animal contact');
      const kind = material === 'leaf' ? 'landing' : 'hoof';
      const id = owner + '/' + kind + '/' + ((this.sequence - count + i + 1) >>> 0);
      this.history.push({ id, time, x, y, material, kind });
    }
  }
}
