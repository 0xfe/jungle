/** Body clearance in world tiles. These tests run before accepting movement or producing contacts. */
import { extraReach, poseClear } from './body-capsules';
import type { AgentEnvironment } from '../agents';
import type { Vec2 } from '../iso/math';
import type { WildlifeKind } from './agents/wildlife';

/** Root-to-body extents in tiles at adult scale. Include the snout when meeting
 * another animal. A deer can still reach its head across a bank to drink. */
const radii: Record<WildlifeKind | 'deer', number> = {
  deer: .23, jaguar: .16, orangutan: .09, toucan: .07, monkey: .075,
  bison: .22, elephant: .24, hippo: .23, zebra: .16, giraffe: .15, blackBear: .16,
  wolf: .105, boar: .11, tiger: .17, squirrel: .035, boa: .055, smallSnake: .035,
  beaver: .07, crocodile: .13, toad: .03, fish: .035, whale: .65, crab: .035,
  seagull: .06, macaw: .075, parakeet: .045, kingfisher: .045, hawk: .09, vulture: .1,
};

/** Only wildlife take part. Plants and landed spacecraft have separate fixed geometry. */
interface Body extends Vec2 { id: string; kind: string; heading?: number; state?:string|number; groupId?: string; size?: number; altitude?: number }

// Generated adults top out below 1.25. Bound malformed scales and the grid query together.
const maxScale = 1.5;
const maxRadius = Math.max(...Object.values(radii)) * maxScale;

/** Use the same scale for both sides of a pair, including juvenile and volcanic records. */
export function bodyRadius(body: Body): number {
  const radius = radii[body.kind as keyof typeof radii] ?? 0;
  return radius * Math.min(maxScale, body.size ?? 1);
}

/** Deer families stand shoulder to shoulder and groom. Keep the
 * load-bearing bodies separate while allowing snouts into this space. */
function pairRadius(body: Body, other: Body): number {
  const family = body.kind === 'deer' && other.kind === 'deer' && body.groupId && body.groupId === other.groupId;
  const total = bodyRadius(body) + bodyRadius(other);
  return family ? total * .5 : total;
}

/** Reserve half of the free space along each line of centers for each actor.
 * A linear sweep stays in its half-space for the entire tick if its endpoint
 * does. Neither actor can cross it, even when both advance in the same tick.
 * Previously overlapping bodies may separate or move tangentially. */
export function actorsClear(body: Body, env: AgentEnvironment, x: number, y: number, altitude = body.altitude ?? 0): boolean {
  // Normalize vertical logical pixels to tile distances for overflights.
  const z = body.altitude ?? 0;
  const vx = x - body.x, vy = y - body.y, vz = (altitude - z) / 96;
  const radius = bodyRadius(body);
  const travel = 2 * Math.hypot(vx, vy, vz);
  const reach = Math.max(radius,extraReach(body.kind)*Math.min(maxScale,body.size??1));
  const nearby = env.nearby(body.x, body.y, reach + maxRadius + travel);
  // Heading can already have changed during this tick. Reserve space using the same
  // pre-turn geometry as the neighbor will see when it updates.
  const initial = nearby.find(a => a.id === body.id) ?? body;
  for (const other of nearby) {
    if (other.id === body.id) continue;
    const r = bodyRadius(other);
    if (!r) continue;
    const dx = other.x - body.x, dy = other.y - body.y, dz = ((other.altitude ?? 0) - z) / 96;
    const approach = vx * dx + vy * dy + vz * dz;
    if (approach > 0) {
      const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const gap = pairRadius(body, other);
      if (2 * approach > distance * (distance - gap)) return false;
    }
    // Crossed axes in an old overlapping spawn should never prevent a retreat.
    if (approach < 0 && dx*dx+dy*dy+dz*dz < pairRadius(body,other)**2) continue;
    // Deer families nuzzle and bison follow at .42 tile intervals. Keep the existing
    // torso clearance above without blocking those formations with a neighbor's head.
    if (body.kind===other.kind && (body.kind==='deer'||body.kind==='bison') &&
      body.groupId && body.groupId===other.groupId) continue;
    if (!extraReach(body.kind) && !extraReach(other.kind)) continue;
    const reachB = Math.max(r,extraReach(other.kind)*Math.min(maxScale,other.size??1));
    if (dx*dx+dy*dy > (reach+reachB+travel)**2) continue;
    const rise = 48*Math.sqrt(6);
    if (!poseClear(initial, other, radius, r, env.sample(body.x,body.y).elevation/rise,
      env.sample(other.x,other.y).elevation/rise, vx,vy,(altitude-z)/rise)) return false;
  }
  return true;
}

/** Closest approach to a solid circle, allowing an old save's overlap to recede. */
export function clearsDisc(from: Vec2, to: Vec2, center: Vec2, radius: number): boolean {
  const dx = from.x - center.x, dy = from.y - center.y;
  const vx = to.x - from.x, vy = to.y - from.y;
  const dot = dx * vx + dy * vy;
  if (dot >= 0) return true;
  const t = Math.min(1, -dot / (vx * vx + vy * vy));
  return (dx + t * vx) ** 2 + (dy + t * vy) ** 2 >= radius ** 2;
}

/** Slab test against a building expanded by the moving body's radius. */
export function clearsSquare(from: Vec2, to: Vec2, cx: number, cy: number, extent: number): boolean {
  const x = from.x - cx, y = from.y - cy;
  const vx = to.x - from.x, vy = to.y - from.y;
  if (Math.max(Math.abs(x), Math.abs(y)) < extent) {
    return Math.abs(x) > Math.abs(y) ? x * vx >= 0 : y * vy >= 0;
  }
  if (!vx && Math.abs(x) >= extent || !vy && Math.abs(y) >= extent) return true;
  const x1 = vx ? (-extent - x) / vx : -Infinity, x2 = vx ? (extent - x) / vx : Infinity;
  const y1 = vy ? (-extent - y) / vy : -Infinity, y2 = vy ? (extent - y) / vy : Infinity;
  const enter = Math.max(0, Math.min(x1, x2), Math.min(y1, y2));
  const exit = Math.min(1, Math.max(x1, x2), Math.max(y1, y2));
  return enter >= exit;
}

// Shorelines are interpolated fields. Probe the rim as well as the center,
// at most .04 tiles apart along a coarse simulation step.
const d = Math.SQRT1_2;
const offsets = [[0,0], [1,0], [0,1], [-1,0], [0,-1], [d,d], [-d,d], [d,-d], [-d,-d]] as const;
type Footing = 'dry' | 'bank' | 'amphibious' | 'water' | 'deep';

/** Dry ground, deliberate shallow contacts and swimming have distinct constraints. */
function supported(env: AgentEnvironment, x: number, y: number, footing: Footing): boolean {
  if (env.depthAt && env.sweep) {
    const depth = env.depthAt(x, y);
    if (depth === undefined) return false;
    if (footing === 'dry') return depth === 0;
    if (footing === 'bank') return depth < .5;
    if (footing === 'deep') return depth > .5;
    return footing === 'amphibious' || depth > 0;
  }
  if (!env.sweep && footing === 'dry') return env.canMove(x, y);
  const s = env.sample(x, y);
  if (footing === 'deep') return s.water && (s.depth ?? 0) > .5;
  if (footing === 'water') return s.water;
  if (s.water) return footing === 'amphibious' || (footing === 'bank' && (s.depth ?? 1) < .5);
  return !!env.sweep || env.canMove(x, y);
}

/** Validate the current move only. Long-term route choice and intentional
 * contacts such as hooves and snake grips remain with the species controller. */
export function stepClear(body: Body, env: AgentEnvironment, x: number, y: number, footing: Footing = 'dry', grip = false): boolean {
  if (!actorsClear(body, env, x, y)) return false;
  const radius = grip ? 0 : body.kind === 'deer' ? .11 * (body.size ?? 1) : bodyRadius(body);
  if (env.sweep && !env.sweep(body, { x, y }, radius)) return false;
  const dx = x - body.x, dy = y - body.y;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / .04));
  for (let i = 1; i <= steps; i++) {
    const px = body.x + dx * i / steps, py = body.y + dy * i / steps;
    for (const [ox, oy] of offsets) {
      if (!supported(env, px + ox * radius, py + oy * radius, footing)) {
        // An old shoreline spawn can straddle the waterline. Never lose a
        // supported probe, but let the rim withdraw onto the correct terrain.
        if ((!ox && !oy) || supported(env, body.x + ox * radius, body.y + oy * radius, footing)) return false;
      }
      if (!radius) break;
    }
  }
  return true;
}

/** Steer toward the nearer tangent around a neighbor in the path. The normal
 * turn-rate limit still applies, and the final swept test is authoritative.
 * Both animals pick their own right side in a perfectly head-on encounter. */
export function passingHeading(body: Body, env: AgentEnvironment, desired: number, remaining: number): number {
  const ux = Math.cos(desired), uy = Math.sin(desired);
  let ahead = Math.min(remaining, 1.2), turn = 0, blocker: string | undefined;
  for (const other of env.nearby(body.x, body.y, ahead + maxRadius)) {
    if (other.id === body.id || !bodyRadius(other) || Math.abs(other.altitude ?? 0) > 8) continue;
    const dx = other.x - body.x, dy = other.y - body.y;
    const forward = ux * dx + uy * dy, side = ux * dy - uy * dx;
    if (forward <= 0 || forward > ahead || (forward === ahead && blocker && other.id >= blocker)) continue;
    const gap = pairRadius(body, other) + .015;
    if (Math.abs(side) >= gap) continue;
    const tangent = Math.asin(Math.min(1, gap / Math.hypot(dx, dy)));
    turn = Math.atan2(side, forward) + (side > 1e-8 ? -tangent : tangent);
    blocker = other.id;
    ahead = forward;
  }
  return desired + turn;
}
