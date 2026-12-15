/** Small botanical models keyed to the illustrated plant and accent sheets. */
import { Geometry, type Point } from '../../iso/three/geometry';
import { hash } from '../../iso/math';
import type { ACCENT_FORMS } from '../accents';
import { berry, blade, blend, bud, flower, radial, spiral, stem, type Detail } from './flora-mesh';

export type Accent = (typeof ACCENT_FORMS)[number];
export type GroundPlant = Accent | 'grass' | 'reeds' | 'litter' | 'pads' | 'lotus' | 'wing' | 'leaf' | 'fungi';
const origin: Point = [0, 0, 0];
const plants = new Map<string, Geometry>();

/** Fan of leaves. Outer leaves bend downwards, inner leaves have yet to unfold. */
function rosette(g: Geometry, p: Point, scale: number, detail: Detail, narrow = false): void {
  const count = [7, 14, 19][detail]!;
  for (let i = 0; i < count; i++) {
    const t = i / count, a = i * spiral;
    const hue = blend(0x126044, narrow ? 0xbacc49 : 0x81be39, .85 * t + .17 * hash(i, 8, 6));
    blade(g, p, a, scale * (.27 - .18 * t), scale * (.04 + .3 * t),
      (.142 - .08 * t) * scale, (narrow ? .026 : .071) * scale, hue, detail, 0, .32);
  }
}

/** Fern pinnae grow in opposite pairs along arching stems. */
function fern(g: Geometry, detail: Detail, low: boolean): void {
  const scale = low ? .59 : 1;
  const count = detail ? 8 : 6;
  for (let i = 0; i < count; i++) {
    const a = i * spiral, rise = scale * (.047 + .26 * i / count);
    const length = (.38 - rise * .53) * scale;
    const tint = blend(0x2d8337, 0xb7cd36, i / count);
    if (!detail) {
      blade(g, origin, a, length, rise, .16 * scale, .047 * scale, tint, 1, 0, .22);
      continue;
    }
    const points = [origin], radii = [.006 * scale], segments = detail === 1 ? 5 : 8;
    for (let j = 1; j <= segments; j++) {
      const t = j / segments;
      const p = radial(origin, a, length * t, rise * t + .16 * scale * 4 * t * (1 - t));
      points.push(p); radii.push((.005 - .004 * t) * scale);
      for (const side of [-1, 1]) blade(g, p, a + side * (1.3 - t * .65),
        scale * (.09 - .065 * t * t), -.02, .021, scale * .022, tint, 0, .22 * t, .042);
    }
    stem(g, points, radii, 0x81a538, 3, .22);
  }
}

/** Deeper greens and denser leaves below the bright young shoots. */
function shrub(g: Geometry, kind: GroundPlant, detail: Detail): void {
  const airy = kind === 'airy-bush', n = [5, 8, 11][detail]!;
  const flowers = kind === 'pink-tips' || kind === 'cream-bush';
  for (let i = 0; i < n; i++) {
    const t = i / n, angle = i * spiral + hash(i, 6, 132) * .38;
    const p = radial(origin, angle, (.14 - .102 * t) * (.75 + hash(i, 9, 13) * .63),
      (.08 + t * .17 + .05 * hash(i, 1, 54)) * (airy ? 1.46 : 1));
    stem(g, [origin, p], [.007, .003], 0x64622b, 3, .17);
    const hue = blend(0x11503c, 0x94c734, t);
    if (!airy) bud(g, p, .108, .073, hue, .17, 5);
    if (i < 4) {
      const root = radial(origin, angle, .047, 0);
      blade(g, root, angle, .14, .076, .064, .038, 0x265d35, 0, 0, .11);
    }
    for (let j = 0; j < (detail ? 8 : 4); j++) blade(g, p, j * spiral + angle, .132 - .009 * j,
      -.033 + .017 * j, .043, airy ? .018 : .045, hue, detail === 2 ? 1 : 0, .17, .12);
    if (kind === 'berries' && hash(i, 2, 341) < .64) {
      const cluster = radial(p, angle, .083, .048);
      stem(g, [p, cluster], [.005, .003], 0x64622b, 3, .21, .17);
      for (let j = 0; j < (detail ? 4 : 2); j++) {
        const q = radial(cluster, j * spiral, .016 + j * .004, j * .011 - .013);
        const size = .012 + hash(i, j, 782) * .009;
        const tint = blend(0x9d2343, 0xff5b22, hash(i, j, 752));
        if (detail) {
          stem(g, [cluster, q], [.003, .002], 0x638431, 3, .21, .21);
          berry(g, q, size, size * 1.1, tint, .21);
        }
        else bud(g, q, size, size, tint, .21);
      }
    }
    if (flowers) {
      const tip = radial(p, angle, .03, .088);
      stem(g, [p, tip], [.003, .002], 0x729934, 3, .18, .17);
      flower(g, tip, .045, kind === 'pink-tips' ? 0xff91b1 : 0xffedc1, .18);
    }
  }
}

/** Bright ornamental species from the sixteen reviewed accent forms. */
function inflorescence(g: Geometry, kind: GroundPlant, detail: Detail): void {
  const spire = kind === 'ginger' || kind === 'lavender' || kind === 'bells';
  const bird = kind === 'bird-of-paradise';
  const large = bird || kind === 'hibiscus';
  const count = large ? 3 : detail ? 7 : 4;
  rosette(g, origin, large || spire ? .84 : .49, detail, !large);
  for (let i = 0; i < count; i++) {
    const a = i * spiral;
    const p = radial(origin, a, .06 + .119 * hash(i, 7, 24), (large ? .29 : spire ? .245 : .21) * (.61 + .57 * hash(i, 6, 2)));
    stem(g, [origin, p], [.008, .004], 0x669432, 3, .24);
    if (spire) {
      const tint = kind === 'ginger' ? 0xe44720 : kind === 'lavender' ? 0xb483f3 : 0x76a7ee;
      const n = detail ? 8 : 4;
      const lean = .047 * hash(i, 15, 174);
      stem(g, [p, radial(p, a, lean, .1)], [.004, .002], 0x778c23, 3, .24, .24);
      for (let j = 0; j < n; j++) {
        const offset = radial(p, a, lean * j / n, .109 * j / n);
        const q = radial(offset, j * spiral, .01, 0);
        const hue = blend(tint, 0xffd1cf, hash(i, j, 848) * .56);
        if (detail) flower(g, q, .022 - .009 * j / n, hue, .24, 4, kind === 'bells' ? -1 : .74);
        else bud(g, q, .018, .023, hue, .24);
      }
    } else if (bird) {
      blade(g, p, a, .145, .033, .021, .031, 0x88264d, 1, .24);
      for (let j = 0; j < 4; j++) blade(g, p, a, .012 + j * .031, .135 - .015 * j,
        .016, .023, [0xfeab15, 0xef501f, 0xff9726, 0x495acf][j]!, 1, .24);
    } else {
      const tint = kind === 'daisies' ? 0xfff6df : kind === 'stars' ? 0xffd53f :
        kind === 'coral' ? 0xff7844 : 0xff3659;
      flower(g, p, large ? .092 : .048, tint, .24, kind === 'daisies' ? 8 : 5);
      if (large) stem(g, [p, radial(p, a, .031, .076)], [.007, .01], 0xffca30, 4, .24, .24);
    }
  }
}

/** Surface pads with a cleft, radial veins and a lifted rim. */
function lotus(g: Geometry, blossom: boolean, detail: Detail): void {
  const n = detail ? 14 : 8;
  for (let i = 0; i < (blossom ? 3 : 5); i++) {
    const angle = i * spiral, radius = .082 + .047 * hash(i, 6, 75);
    const p = radial(origin, angle, i === 0 ? 0 : .15 + .035 * i, .004 + i * .001);
    const tint = blend(0x23744e, 0x97af33, hash(i, 5, 27));
    const center = g.vertex(p, [0, 0, 1], 0xbedf61, .02);
    for (let j = 0; j < n; j++) {
      const q = radial(p, angle + j * Math.PI * 2 / n, radius, .005 + .005 * (j % 2));
      const v = g.vertex(q, [0, 0, 1], tint, .055);
      if (j) g.face(center, v - 1, v);
    }
  }
  if (blossom) {
    const p: Point = [0, 0, .039];
    stem(g, [origin, p], [.006, .005], 0x66a94d, 4, .06);
    flower(g, p, .077, 0xff78b2, .06, 8);
    flower(g, p, .049, 0xffcfda, .06, 6, 1.16);
  }
}

/** Blades of tall marsh grass grow amongst tipped reeds on the water's edge. */
function clump(g: Geometry, detail: Detail, reeds: boolean): void {
  const count = [6, 12, 19][detail]!;
  for (let i = 0; i < count; i++) {
    const a = i * spiral;
    const p = radial(origin, a, .08 * hash(i, 1, 12), -.009);
    const color = blend(reeds ? 0x286943 : 0x478430, 0xcccc53, hash(i, 3, 1));
    const h = (.051 + hash(i, 2, 10) * .085) * (reeds ? 1.93 : 1);
    const end = radial(p, a, .033 + hash(i, 5, 3) * .046, h + .032);
    if (reeds && i % 7 === 4) {
      stem(g, [p, end], [.005, .003], color, 3, .3);
      berry(g, end, .008, .031, 0xb87b33, .3);
      stem(g, [end, radial(end, a, .005, .049)], [.003, .001], 0xcbb076, 3, .3, .3);
    } else blade(g, p, a, .04 + hash(i, 9, 1) * .085, h, h * .32, reeds ? .013 : .009, color,
      detail === 2 ? 1 : 0, 0, reeds ? .41 : .21);
  }
}

/** Static shared detail templates. Coordinates, time and instance tint never enter the cache. */
export function groundModel(kind: GroundPlant, detail: Detail): Geometry {
  const key = kind + detail;
  const cached = plants.get(key);
  if (cached) return cached;
  const g = new Geometry();
  switch (kind) {
    case 'grass': case 'reeds': clump(g, detail, kind === 'reeds'); break;
    case 'lotus': case 'pads': lotus(g, kind === 'lotus', detail); break;
    case 'low-fern': case 'feather-fern': fern(g, detail, kind === 'low-fern'); break;
    case 'broadleaf': rosette(g, origin, 1.22, detail); break;
    case 'berries': case 'round-shrub': case 'airy-bush': case 'pink-tips': case 'cream-bush':
      shrub(g, kind, detail); break;
    case 'leaf':
      blade(g, origin, 0, .09, .003, .016, .027, 0xc8902b, 1, 0, 0); break;
    case 'litter':
      for (let i = 0; i < 10; i++) blade(g, radial(origin, i * spiral, .33 * hash(i, 8, 8), .007),
        i * 1.53, .076, 0, .011, .023, i % 2 ? 0xa06829 : 0xc6a033, 0, 0, 0);
      break;
    case 'fungi':
      for (let i = 0; i < 4; i++) {
        const p = radial(origin, i * spiral, .072, 0);
        const top = radial(p, 0, 0, .078 + hash(i, 4, 95) * .045);
        stem(g, [p, top], [.016, .008], 0xf4dfad, 5);
        bud(g, top, .043, .032, i % 2 ? 0xf27321 : 0xffab25, 0, 8);
      }
      break;
    case 'wing':
      for (const side of [-1, 1]) {
        const angle = side * .51;
        blade(g, origin, angle, .047, 0, .006, .025, 0x2bacff, 1, 0, 0);
        blade(g, origin, angle, .05, 0, .004, .014, 0x181532, 1, 0, 0);
      }
      break;
    default: inflorescence(g, kind, detail);
  }
  plants.set(key, g);
  return g;
}
