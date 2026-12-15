/** Bake the overhanging stream tree, with hand-placed limbs and seeded leaf sprays. */
import type { BakeSprite } from '../../src/iso/bake/atlas';
import { clamp, lerp, noise, random } from '../../src/iso/math';

/** Source-space knots specify the centreline and the radius of a tapering limb. */
type Knot = [x: number, y: number, radius: number];
/** A drawing operation writes one opaque texel. Empty space stays transparent. */
type Paint = (x: number, y: number, rgb: number) => void;

/** Untrimmed sprite, measured in logical pixels. Keep room for the long roots. */
const width = 238, height = 164;

/** Cool lower planes, warm bark ridges and a few sunlit leaf edges. */
const bark = [0x201c21, 0x34252a, 0x473032, 0x623f35, 0x80543c, 0xa47448, 0xc99862];
const greens = [0x0a211c, 0x113525, 0x194629, 0x235c32, 0x347232, 0x538c36,
  0x77a338, 0xabc44c, 0xe0d763, 0xffe699];

/** Shade each pixel against the nearest section, keeping the grain continuous at bends. */
function limb(paint: Paint, knots: Knot[], light = 0): void {
  const depths = new Map<number, number>();
  let length = 0;
  for (let j = 1; j < knots.length; j++) {
    const [ax, ay, ar] = knots[j - 1]!, [bx, by, br] = knots[j]!;
    const dx = bx - ax, dy = by - ay, span = Math.hypot(dx, dy);
    const margin = Math.ceil(Math.max(ar, br));
    for (let y = Math.min(ay, by) - margin; y <= Math.max(ay, by) + margin; y++) {
      for (let x = Math.min(ax, bx) - margin; x <= Math.max(ax, bx) + margin; x++) {
        const t = clamp(((x - ax) * dx + (y - ay) * dy) / (span * span), 0, 1);
        const u = x - lerp(ax, bx, t), v = y - lerp(ay, by, t);
        const r = lerp(ar, br, t), depth = r - Math.hypot(u, v);
        const key = y * width + x;
        if (depth < 0 || depth <= (depths.get(key) ?? -1)) continue;
        depths.set(key, depth);
        // The light comes from above the left bank. Flutes wind along the grain.
        const facing = -(u + v) / r, s = length + span * t;
        const across = (u * dy - v * dx) / span + 1.4 * Math.sin(s * .19);
        const grain = noise(across * .61, s * .1, 172) + .4 * noise(x, y, 278);
        const shade = Math.floor(1 + 2.1 * facing + 3.1 * grain + light);
        paint(x, y, bark[depth < .8 ? 0 : clamp(shade, 1, bark.length - 1)]!);
      }
    }
    length += span;
  }
}

/** A pointed blade arches out from its stem. The upper half catches more light. */
function leaf(paint: Paint, x: number, y: number, dx: number, dy: number, width: number, tone: number): void {
  const side = Math.sign(dx) || 1;
  const length = Math.hypot(dx, dy);
  const arch = Math.abs(dx) * .32;
  for (let i = 0; i <= Math.ceil(length * 2); i++) {
    const t = i / Math.ceil(length * 2), curve = Math.sin(t * Math.PI);
    const radius = curve * width;
    for (let j = -Math.floor(radius); j <= Math.floor(radius); j += .5) {
      const shade = tone + (j < 0 ? 1 : 0) - (j > radius * .75 ? 1 : 0);
      paint(x + dx * t - j * side * dy / length, y + dy * t - arch * curve + j * Math.abs(dx) / length,
        greens[clamp(shade, 0, greens.length - 1)]!);
    }
  }
}

/** Lay down the shadowed hanging fringe before adding the higher sunlit fans. */
function crown(paint: Paint, rng: () => number, x: number, y: number, w: number, h: number, light: number): void {
  for (let row = h; row >= -h; row -= 4) {
    const radius = w * Math.sqrt(1 - (row / h) ** 2);
    for (let col = -radius; col <= radius; col += 5) {
      const cx = x + col + rng() * 4 - 2, cy = y + row + rng() * 5 - 2;
      const tone = Math.floor(light - 2.7 * row / h - .9 * col / w + rng() * 2);
      for (let i = 0; i < 6; i++) {
        const angle = (.15 + rng() * .7) * Math.PI;
        const length = 6 + rng() * 8;
        leaf(paint, cx, cy, Math.cos(angle) * length, Math.sin(angle) * length,
          1.6 + rng() * 1.6, tone - Math.floor(rng() * 3));
      }
    }
  }
}

/** Strands with tiny alternating leaves hang in the gaps between major limbs. */
function liana(paint: Paint, x: number, y: number, length: number, bend: number): void {
  for (let i = 0; i <= length; i++) {
    const u = x + bend * Math.sin(i * .14) * i / length;
    paint(u + 1, y + i, greens[0]!);
    paint(u, y + i, greens[3]!);
    if (i % 7 === 3) leaf(paint, u, y + i, i % 2 ? 5 : -4, 5, 2, 3);
  }
}

/** The buttresses descend below the ground anchor, framing a narrow shaded cleft. */
function wood(paint: Paint): void {
  limb(paint, [[52,114,11],[33,136,7],[14,141,3],[7,146,1]], -1);
  limb(paint, [[53,111,10],[70,136,7],[92,143,3],[99,142,1]], -1);
  limb(paint, [[53,139,14],[49,109,12],[54,85,11],[52,66,9],[40,45,6],[34,24,2]]);
  limb(paint, [[48,111,1],[54,99,9],[66,79,9],[83,70,8],[113,64,7],[131,65,6],[154,58,5],[172,63,3],[200,58,1]]);
  limb(paint, [[49,81,1],[56,73,6],[69,54,6],[71,41,4],[88,20,1]]);
  limb(paint, [[83,70,5],[98,51,4],[105,32,1]]);
  limb(paint, [[128,64,4],[146,50,3],[154,31,1]]);
  limb(paint, [[161,59,3],[178,48,2],[197,44,1]]);
  limb(paint, [[47,98,1],[48,108,6],[44,129,8],[35,144,5],[23,151,2],[14,151,1]]);
  limb(paint, [[53,124,4],[54,143,6],[50,153,4],[54,160,1]]);
  limb(paint, [[57,112,4],[62,137,7],[74,149,4],[87,153,1]]);
}

/** A slack rope of leaves curves under the arch. A second climber wraps the trunk. */
function climbers(paint: Paint): void {
  for (let i = 0; i <= 100; i++) {
    const t = i / 100;
    const x = 153 + 35 * t, y = 58 + 30 * Math.sin(Math.PI * t);
    paint(x, y + 1, greens[0]!);
    paint(x, y, greens[2]!);
    if (i % 13 === 8) leaf(paint, x, y, i % 2 ? 6 : -4, 6, 2.2, 3);
  }
  for (let i = 0; i < 54; i++) {
    const x = 38 + i / 2, y = 121 - i * .4 + Math.sin(i / 15) * 4;
    paint(x, y + 2, greens[0]!);
    paint(x, y + 1, greens[2]!);
    paint(x, y, greens[4]!);
    if (i % 8 === 0) leaf(paint, x, y, -7, i % 16 ? -2 : 8, 2.5, 3);
  }
}

/** Small epiphytes gather where water collects in cracks and branch forks. */
function sprig(paint: Paint, rng: () => number, x: number, y: number, size: number): void {
  for (let side = -1; side <= 1; side += .25) {
    const dx = size * side * (.8 + rng() * .4);
    const dy = size * (Math.abs(side) * 1.1 - rng() * .7 - .6);
    leaf(paint, x, y, dx, dy, size * .23, 2 + Math.floor(rng() * 4));
  }
}

/** Paint one shared pose. The last blade's tip sits at (+148, -57) from the foot. */
export function bakeStreamBough(): BakeSprite {
  const data = new Uint8Array(width * height * 4);
  const rng = random(241);
  const paint: Paint = (x, y, rgb) => {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= width || y >= height) throw new RangeError(`Bough outside frame at ${x}, ${y}`);
    data.set([rgb >> 16, rgb >> 8, rgb, 255], (y * width + x) * 4);
  };
  crown(paint, rng, 38, 42, 23, 19, 2);
  crown(paint, rng, 97, 37, 22, 17, 1);
  liana(paint, 89, 66, 52, 4);
  liana(paint, 95, 65, 34, 3);
  liana(paint, 151, 59, 38, -3);
  wood(paint);
  // Moss follows the top of the limb and parts around the upward forks.
  for (let x = 65; x < 174; x++) {
    const y = 57 + .35 * Math.max(0, 91 - x) + 2 * Math.sin(x * .16) - .1 * Math.max(0, x - 120);
    leaf(paint, x, y + rng() * 3, 2 + rng() * 3, 1 + rng() * 5, 1.7, Math.floor(1 + rng() * 4));
  }
  crown(paint, rng, 31, 36, 15, 13, 3);
  crown(paint, rng, 58, 23, 26, 15, 3);
  crown(paint, rng, 91, 33, 16, 12, 3);
  crown(paint, rng, 147, 37, 21, 14, 3);
  crown(paint, rng, 181, 46, 18, 12, 2);
  crown(paint, rng, 206, 56, 15, 10, 3);
  climbers(paint);
  sprig(paint, rng, 48, 14, 9);
  sprig(paint, rng, 149, 29, 11);
  sprig(paint, rng, 192, 50, 7);
  sprig(paint, rng, 52, 78, 11);
  sprig(paint, rng, 72, 70, 6);
  sprig(paint, rng, 119, 62, 9);
  sprig(paint, rng, 31, 143, 7);
  sprig(paint, rng, 66, 139, 5);
  sprig(paint, rng, 86, 149, 5);
  leaf(paint, 196, 67, -6, 13, 3, 2);
  leaf(paint, 196, 67, 14, 11, 3, 3);
  leaf(paint, 195, 67, 7, 24, 5, 4);
  for (let i = 0; i <= 24; i++) {
    paint(195 + 7 * i / 24, 67 + i - 2 * Math.sin(Math.PI * i / 24), greens[i > 21 ? 7 : 5]!);
  }
  return { id: 'stream-bough', anchor: [54, 148], frames: [{ width, height, data }] };
}
