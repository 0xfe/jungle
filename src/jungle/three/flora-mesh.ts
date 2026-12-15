/** Shared botanical geometry. All shapes grow from a fixed attachment point in local tile units. */
import { Geometry, rgb, type Point, type Tint } from '../../iso/three/geometry';
import { clamp, hash } from '../../iso/math';

/** Distant, ordinary and close models share a silhouette and root. */
export type Detail = 0 | 1 | 2;
/** Phyllotaxis angle separates consecutive leaves without a radial seam. */
export const spiral = Math.PI * (3 - Math.sqrt(5));
const tau = 2 * Math.PI;

/** Move radially around an attachment. Axis Z points up. */
export function radial(p: Point, angle: number, length: number, dz: number): Point {
  return [p[0] + Math.cos(angle) * length, p[1] + Math.sin(angle) * length, p[2] + dz];
}

/** Blend sRGB palette values for the hand-painted gradients of each leaf and twig. */
export function blend(a: Tint, b: Tint, amount: number): Point {
  const x = rgb(a), y = rgb(b), t = clamp(amount, 0, 1);
  return [x[0] + t * (y[0] - x[0]), x[1] + t * (y[1] - x[1]), x[2] + t * (y[2] - x[2])];
}

/** A folded, arching blade with its longitudinal ridge registered to u=.5.
 * A pair of curved halves catches separate highlights. Coarse blades keep the ridge. */
export function blade(g: Geometry, root: Point, angle: number, length: number, rise: number,
    arch: number, halfWidth: number, color: Tint, detail: Detail, wind: number, flutter = .17): void {
  const dx = Math.cos(angle), dy = Math.sin(angle);
  const intervals = [2, 3, 5][detail]!;
  // Offset the two margins independently. The root and tip remain exact for
  // attachments, dripping leaves and contacts at all three levels of detail.
  const seed = Math.floor(angle * 1007);
  const form = hash(seed, Math.round(length * 405), 34);
  const twist = .52 * (form - .5);
  const shoulder = 1.33 * (hash(seed, 2, 91) - .5);
  const baseColor = blend(color, 0x0a2520, .29);
  const tipColor = blend(color, 0xfff69a, .18);
  let center = g.vertex(root, [0, 0, 1], baseColor, wind, .5, 0);
  let left = center, right = center;
  for (let j = 1; j <= intervals; j++) {
    const t = j / intervals;
    const z = root[2] + rise * t + arch * 4 * t * (1 - t);
    const x = root[0] + dx * length * t, y = root[1] + dy * length * t;
    const slope = (rise + arch * 4 * (1 - 2 * t)) / length;
    const up = 1 / Math.hypot(1, slope), out = -slope * up;
    const motion = wind + t * flutter;
    const mid = g.vertex([x, y, z], [out * dx, out * dy, up], j === intervals ? tipColor : color, motion, .5, t);
    if (j === intervals) {
      g.face(left, mid, center);
      g.face(center, mid, right);
      break;
    }
    const w = halfWidth * Math.sin(t * Math.PI) ** (.54+.45*form) * (1 + shoulder*(t-.5));
    const edge = (side: number) => {
      const nick = hash(seed, j * side, 417);
      const radius = w * (detail === 2 && nick < .085 ? .68 : .92 + .16 * nick);
      const fold = .28 + side * twist * t + (nick-.5) * .24;
      return g.vertex(
        [x - dy * side * radius, y + dx * side * radius, z - radius * fold],
        [out * dx - dy * side * fold, out * dy + dx * side * fold, up],
        blend(baseColor, color, t + (side > 0 ? .15 : -.1)), motion, (side + 1) / 2, t);
    };
    const l = edge(-1), r = edge(1);
    g.face(left, l, mid);
    g.face(center, mid, r);
    if (j > 1) {
      g.face(left, mid, center);
      g.face(center, r, right);
    }
    center = mid; left = l; right = r;
  }
}

/** Tapered stem with shared rings, subtle longitudinal striping and no gaps at bends.
 * The polygon seam follows the same side through changing slopes. */
export function stem(g: Geometry, path: Point[], radii: number[], color: Tint, sides: number, wind = 0, attachmentWind = 0): void {
  let normal: Point = [1, 0, 0], start = 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i]!, a = path[i - 1] ?? p, b = path[i + 1] ?? p;
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const inv = 1 / (Math.hypot(dx, dy, dz) || 1);
    const ax = dx * inv, ay = dy * inv, az = dz * inv;
    if (Math.abs(ax) > .95 && !i) normal = [0, 1, 0];
    const dot = normal[0] * ax + normal[1] * ay + normal[2] * az;
    const nx = normal[0] - dot * ax, ny = normal[1] - dot * ay, nz = normal[2] - dot * az;
    const size = Math.hypot(nx, ny, nz) || 1;
    normal = [nx / size, ny / size, nz / size];
    const u = normal, v = [ay * u[2] - az * u[1], az * u[0] - ax * u[2], ax * u[1] - ay * u[0]] as const;
    const ring = g.vertices.length / 12;
    for (let j = 0; j < sides; j++) {
      const c = Math.cos(tau * j / sides), s = Math.sin(tau * j / sides);
      const n: Point = [c * u[0] + s * v[0], c * u[1] + s * v[1], c * u[2] + s * v[2]];
      const r = radii[i]! * (.9 + .18 * hash(j, 1, 910));
      g.vertex([p[0] + r * n[0], p[1] + r * n[1], p[2] + r * n[2]], n,
        blend(color, 0x23141a, .25 * hash(j, 8, 72)), attachmentWind + (wind - attachmentWind) * i / (path.length - 1));
      if (i > 0) {
        const k = (j + 1) % sides;
        g.face(start + j, start + k, ring + j);
        g.face(ring + j, start + k, ring + k);
      }
    }
    start = ring;
  }
}

/** A packed canopy interior, berry, bud or seed head shaded from the underside up. */
export function bud(g: Geometry, p: Point, radius: number, height: number, color: Tint, wind: number, sides = 5): void {
  const shade = blend(color, 0x081b19, .44);
  const top = g.vertex([p[0], p[1], p[2] + height], [0, 0, 1], color, wind);
  const bottom = g.vertex([p[0], p[1], p[2] - height], [0, 0, -1], shade, wind);
  for (let i = 0; i < sides; i++) {
    const a = i * tau / sides;
    const j = g.vertex(radial(p, a, radius, 0), [Math.cos(a), Math.sin(a), .2], blend(shade, color, .64), wind);
    const next = i === sides - 1 ? bottom + 1 : j + 1;
    g.face(top, j, next);
    g.face(bottom, next, j);
  }
}

/** Slightly cupped petal whorl. A second staggered whorl makes a lotus. */
export function flower(g: Geometry, p: Point, size: number, color: Tint, wind: number, petals = 5, cup = .36): void {
  for (let j = 0; j < petals; j++) {
    const a = tau * j / petals + p[0] * 13;
    blade(g, p, a, size, size * cup, size * .12, size * .53, color, 0, wind, .014);
  }
  bud(g, radial(p, 0, 0, size * .23), size * .31, size * .26, 0xffc843, wind, 4);
}

/** Two shoulder rings avoid pointed silhouettes on round fruits and catkins. */
export function berry(g: Geometry, p: Point, radius: number, height: number, color: Tint, wind: number): void {
  const shade = blend(color, 0x300913, .43);
  const axis: Point = [0, 0, 1];
  const bottom = g.vertex([p[0], p[1], p[2] - height], [0, 0, -1], shade, wind);
  const top = g.vertex([p[0], p[1], p[2] + height], axis, blend(color, 0xffed71, .13), wind);
  const count = 6;
  for (let i = 0; i < count; i++) {
    const a = i * tau / count;
    const n: Point = [Math.cos(a), Math.sin(a), -.52];
    const j = g.vertex(radial(p, a, radius * .91, -height * .54), n, shade, wind);
    const k = g.vertex(radial(p, a, radius * .86, height * .57), [n[0], n[1], .53], color, wind);
    const next = i === count - 1 ? top + 1 : j + 2;
    g.face(bottom, next, j);
    g.face(j, next, k);
    g.face(next, next + 1, k);
    g.face(k, next + 1, top);
  }
}
