/** Deer foot registration and short, reversible trips to the water's edge. */
import type { AgentEnvironment } from '../agents';
import { CONFIG } from '../config';
import type { Vec2 } from '../iso/math';
import { DEER_CLIPS, DEER_DIRECTIONS, DEER_STRIDE, TAU, directionIndex } from './animation';
import type { DeerAgent, DeerSample } from './agents/deer';
import { TILE } from './geometry';

/** Matches the 21-pixel bake rescaled to 28 logical pixels in prepare-assets. */
const modelScale = 28 * 1.05 * Math.SQRT1_2 / (TILE.width / 2);
const angleStep = TAU / DEER_DIRECTIONS;
// Offsets in the deer rig, ordered by touchdown rather than by mesh index.
const walk = [
  { phase: 0, leg: 0 }, { phase: .25, leg: 3 }, { phase: .5, leg: 2 }, { phase: .75, leg: 1 },
];
const run = [
  { phase: 0, leg: 0 }, { phase: .44, leg: 3 }, { phase: .52, leg: 1 }, { phase: .92, leg: 2 },
];
// In reverse, the end of stance (+.66) is the first instant on the ground.
const back = [
  { phase: .91, leg: 3 }, { phase: .66, leg: 0 }, { phase: .41, leg: 1 }, { phase: .16, leg: 2 },
];

/** Missing or inconsistent wet samples cannot support a hoof. */
function shallow(depth?: number): boolean {
  return depth !== undefined && depth > 0 && depth <= CONFIG.world.deer.maxDepth;
}

/** The center of the dark hoof mesh at the first planted sample. Backing up
 * reverses the walk, so each hoof now touches at the other end of its stance. */
export function hoofPoint(root: Vec2, heading: number, size: number, leg: number, running = false, backing = false): Vec2 {
  const angle = directionIndex(heading) * angleStep;
  const reach = (running ? .75 : .38) * (backing ? -.5 : .5);
  const forward = ((leg % 2 ? .39 : -.43) + reach + .015) * modelScale * size;
  const side = (leg < 2 ? -.17 : .17) * 1.16 * modelScale * size;
  return {
    x: root.x + Math.cos(angle) * forward - Math.sin(angle) * side,
    y: root.y + Math.sin(angle) * forward + Math.cos(angle) * side,
  };
}

/** A baked pose advances every 1/24 cycle. Register its root at the same
 * phase so the supporting hoof stays put between two frame changes. */
export function walkPose(d: DeerSample, size: number) {
  const count = DEER_CLIPS.walk, pose = Math.round(d.gait * count);
  const shift = (pose / count - d.gait) * DEER_STRIDE * size;
  return {
    frame: (pose % count + count) % count,
    x: d.x + Math.cos(d.heading) * shift,
    y: d.y + Math.sin(d.heading) * shift,
  };
}

/** Catch crossings in travel order, including phase wraps. Validate each
 * proposed foothold before committing the step or any associated sounds. */
export function deerFootfalls(a: DeerAgent, env: AgentEnvironment, dt: number, x: number, y: number, next: number): boolean {
  if (next === a.gait) return true;
  const backing = next < a.gait, running = a.state === 'run';
  // Most walking ticks remain inside one quarter of a four-beat stride.
  if (!running && !backing && Math.floor(next * 4) === Math.floor(a.gait * 4)) return true;
  const steps = running ? run : backing ? back : walk;
  const pending = [];
  const first = Math.floor(a.gait), last = Math.floor(next);
  for (let index = 0; index <= Math.abs(last - first); index++) {
    const cycle = backing ? first - index : first + index;
    for (const { phase, leg } of steps) {
      const gait = cycle + phase;
      if (backing ? gait >= a.gait || gait < next : gait <= a.gait || gait > next) continue;
      const t = (gait - a.gait) / (next - a.gait);
      const root = { x: a.x + (x - a.x) * t, y: a.y + (y - a.y) * t };
      const foot = hoofPoint(root, a.heading, a.size, leg, running, backing);
      const ground = env.sample(foot.x, foot.y);
      if (ground.water) {
        if (!a.bank || leg % 2 === 0 || !shallow(ground.depth) ||
            !env.canWade?.(foot.x, foot.y)) return false;
      } else if (env.canWade && !env.canMove(foot.x, foot.y)) return false;
      pending.push({ ...foot, time: Math.max(0, env.time - dt * (1 - t)), wet: ground.water });
    }
  }
  for (const hit of pending) a.contacts.add(a.id, hit.time, hit.x, hit.y, 'hoof', hit.wet ? 'water' : 'soil');
  return true;
}

/** Keep the weight-bearing center and hind legs on land. The forefeet can
 * reach past it, but unknown depth, deep water and trunks refuse the step. */
export function bankClear(env: AgentEnvironment, x: number, y: number, heading: number, size: number): boolean {
  if (!env.canWade || !env.canMove(x, y)) return false;
  const dx = Math.cos(heading) * size, dy = Math.sin(heading) * size;
  for (const forward of [-.15, 0, .145]) {
    for (const side of [-.055, .055]) {
      const px = x + forward * dx - side * dy, py = y + forward * dy + side * dx;
      if (forward <= 0) {
        if (!env.canMove(px, py)) return false;
        continue;
      }
      if (!env.canWade(px, py)) return false;
      const ground = env.sample(px, py);
      if (ground.water && !shallow(ground.depth)) return false;
    }
  }
  return true;
}

/** Keep the animal aligned with one baked heading throughout weight transfer.
 * The exit retraces the last stride and a half. No pivot on the wet hoof. */
export interface BankTrip {
  exit: Vec2;
  foot: Vec2;
  phase: 'approach' | 'hold' | 'back';
}

/** Find the first reachable wet forefoot plant on a heading. Stay inside
 * the owning chunk and check the swept corridor in both directions. */
export function bankTarget(a: DeerAgent, env: AgentEnvironment, heading: number) {
  const stride = DEER_STRIDE * a.size;
  const at = (d: number) => ({ x: a.x + d * Math.cos(heading), y: a.y + d * Math.sin(heading) });
  const [left, top, right, bottom] = a.territory;
  for (let step = 0; step < 10; step++) {
    const distance = (.25 + step * .5) * stride;
    const foot = hoofPoint(at(distance), heading, a.size, step % 2 ? 1 : 3);
    if (foot.x < left || foot.x >= right || foot.y < top || foot.y >= bottom) break;
    const water = env.sample(foot.x, foot.y);
    if (!water.water) continue;
    if (!shallow(water.depth) || !env.canWade?.(foot.x, foot.y)) break;
    // Leave five baked frames of loaded stance after the first splash.
    const end = distance + stride * 5 / 24, target = at(end), margin = .18 * a.size;
    if (target.x < left + margin || target.x > right - margin || target.y < top + margin || target.y > bottom - margin) break;
    const n = Math.ceil(end / .035);
    for (let i = 0; i <= n; i++) {
      const p = at(i * end / n);
      if (!bankClear(env, p.x, p.y, heading, a.size)) return;
      if (env.nearby(p.x, p.y, .24 * a.size).some(other => other.id !== a.id && (other.altitude ?? 0) < 4)) return;
    }
    return { target, foot };
  }
}
