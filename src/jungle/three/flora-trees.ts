/** Three-dimensional crowns, buttress roots, branch forks and river overhangs.
 * Tree proportions follow the tiered canopies in assets/source/landscape-groves.png. */
import { Geometry, type Point } from '../../iso/three/geometry';
import { hash } from '../../iso/math';
import { berry, blade, blend, bud, flower, radial, spiral, stem, type Detail } from './flora-mesh';

/** A compact library of trees with separate bark and leaf materials. Each tree
 * reaches a perch height of one, scaled by its actual simulated support. */
export type Species = 'kapok' | 'fig' | 'palm' | 'banana' | 'cherry' | 'maple' | 'pine';
export interface Tree {
  wood: Geometry;
  crown: Geometry;
  blossoms: Geometry;
  fruit: Geometry;
}
const trees = new Map<string, Tree>();
const palette: Record<Species, readonly [number, number, number]> = {
  kapok: [0x133e34, 0x458139, 0xc3d440],
  fig: [0x0f413c, 0x26744b, 0x76b748],
  banana: [0x0f4b3d, 0x33914c, 0xb7c433],
  palm: [0x0c4e3d, 0x379652, 0xa3d455],
  cherry: [0x843b57, 0xf5829d, 0xffe5d5],
  maple: [0x7b2925, 0xda4921, 0xffad29],
  pine: [0x153b3b, 0x14665a, 0x7cb876],
};

/** Place a whorl of broad leaves on each twig. Compact shading cores keep
 * distant trees from turning transparent when the smallest leaves drop out. */
function tuft(tree: Tree, p: Point, radius: number, level: number, kind: Species,
    index: number, detail: Detail): void {
  const [dark, green, gold] = palette[kind];
  const pine = kind === 'pine';
  const base = blend(dark, green, .44 + .54 * level);
  const color = blend(base, gold, .14 + level * .44);
  const wind = .32 + level * .36;
  const n = [6, 13, 24][detail]!;
  const garden = kind === 'cherry' || kind === 'maple';
  bud(tree.crown, p, radius * (detail ? .72 : .88), radius * (pine ? .24 : .47), base, wind, 6);
  for (let i = 0; i < n; i++) {
    const angle = i * spiral + 2.18 * index + .4 * hash(index, i, 10);
    const t = (i + .5) / n;
    const l = radius * (.69 + .58 * hash(i, index, 33)) * (1 - .46 * t);
    const start = radial(p, angle, (.025 + .19 * hash(index, i, 92)) * radius, radius * (.48 * t - .03));
    const tint = blend(dark, color, .22 + .56 * t + .38 * hash(i, index, 43));
    const rise = (.78 * t - .56 + hash(i, index, 5) * .22) * radius * (pine ? .45 : 1);
    const w = l * (pine ? .26 : .36) * (detail === 0 ? 1.43 : 1);
    const sections = t < .42 && detail ? (detail - 1) as Detail : detail;
    blade(tree.crown, start, angle, l, rise, radius * (.2 + .19 * hash(index, i, 354)), w, tint, sections, wind);
    // Split the outer edge into smaller sprays. This softens the repeated fan silhouette.
    if (i % (detail === 2 ? 3 : 5) === 0 && !pine && (detail || garden)) {
      const tip = radial(start, angle, l * .66, rise * .68 + .19 * radius);
      const hue = blend(tint, gold, .29);
      if (kind === 'cherry') {
        flower(tree.crown, tip, .036, blend(0xff7b98, 0xffeed2, hash(i, index, 906)), wind + .12);
      } else {
        for (const side of [-1, 1]) blade(tree.crown, tip, angle + side * .63, l * .49, -.026, .022, w * .46, hue, 0, wind + .12);
      }
    }
  }
  if (garden || pine) return;
  // Decorative meshes have fixed attachment points across levels of detail.
  if (index % 3 !== 1) {
    for (let j = 0; j < (detail ? 4 : 2); j++) {
      const q = radial(p, index * 2.18 + .37 * j, radius * (.52 + .33 * hash(index, j, 74)),
        radius * (.08 + hash(index, j, 3) * .34));
      const hue = j % 2 ? 0xff86a3 : 0xf34878;
      if (detail) flower(tree.blossoms, q, radius * (.12 + .12 * hash(index, j, 13)), hue, wind, 5, .45);
      else bud(tree.blossoms, q, radius * .22, radius * .16, hue, wind);
      const fruit = radial(p, index * spiral + .23 * j, radius * .62, -radius * (.21 + .36 * hash(index, j, 45)));
      if (detail) stem(tree.fruit, [p, fruit], [.006, .003], 0x7b6626, 3, wind, wind);
      const pigment = blend(0xc7491c, 0xffbc2e, hash(index, j, 543));
      if (detail) berry(tree.fruit, fruit, radius * .12, radius * .16, pigment, wind);
      else bud(tree.fruit, fruit, radius * .13, radius * .16, pigment, wind);
    }
  }
}

/** Splayed roots continue below the soil to embed the trunk on sloping banks. */
function buttresses(tree: Tree, thick: number, color: number, detail: Detail): void {
  const count = detail === 2 ? 7 : detail === 1 ? 5 : 3;
  for (let i = 0; i < count; i++) {
    const angle = i * 2 * Math.PI / count + hash(i, 3, 127) * .5;
    const r = thick * (2.8 + hash(i, 4, 127) * 1.55);
    const a: Point = [0, 0, thick * (2.1 + hash(i, 5, 127))];
    const b = radial([0, 0, thick * .54], angle, r * .48, 0);
    const c = radial([0, 0, -.055], angle + .21, r, 0);
    stem(tree.wood, [a, b, c], [thick * .48, thick * .4, .006], color, detail ? 5 : 3);
    if (detail === 2) stem(tree.wood, [b, radial(c, angle - 1.1, .1, .028)], [.019, .005], color, 4);
  }
}

/** Hanging lianas share the high branch's displacement. Weight grows towards the loose tip. */
function vine(tree: Tree, p: Point, index: number, detail: Detail): void {
  const length = .31 + .28 * hash(index, 115, 6);
  const path = [p], radii = [.007];
  for (let j = 1; j <= 8; j++) {
    const a = j * 1.13 + index;
    const q = radial(p, a, .019, -length * j / 8);
    path.push(q); radii.push(.007 - j * .00063);
    blade(tree.crown, q, a, .034, -.037, .012, .019, j % 2 ? 0x759728 : 0x35712e, 0, .085 * j, .05);
  }
  stem(tree.crown, path, radii, 0x667331, detail === 2 ? 4 : 3, .68);
}

/** Branches separate into tiered fans. Pine shelves and emergent kapok tops
 * share the same trunk profile but distribute leaf mass differently. */
function branching(tree: Tree, kind: Species, detail: Detail): void {
  const pine = kind === 'pine', fig = kind === 'fig';
  const thick = fig ? .092 : .075, bark = fig ? 0x875837 : pine ? 0x633e29 : 0x976237;
  const fork: Point = [.024, -.02, .47];
  const elbow: Point = [-.032, .012, .73];
  const tip: Point = [.022, .039, pine ? 1.33 : 1.15];
  stem(tree.wood, [[0, 0, -.09], [-.01, 0, .17], fork, elbow, tip],
    [thick * 1.72, thick * .96, thick * .85, .044, .014], bark, detail === 2 ? 11 : 7, .28);
  buttresses(tree, thick, bark, detail);
  const count = pine ? 9 : fig ? 8 : 7;
  // A sinuous climbing vine roots in the buttress and winds around the fork.
  if ((detail === 2 || (fig && detail)) && !pine) {
    const path: Point[] = [], widths: number[] = [];
    for (let i = 0; i <= 17; i++) {
      const t = i / 17, angle = t * 8.4;
      const p = radial([-.01 + .035 * t, -.02 * t, -.02 + t * .53], angle,
        thick * (1.11 - .22 * t) + .026 * (1 - t) ** 6, 0);
      path.push(p);
      widths.push(.009 - .005 * t);
      if (i % 2) blade(tree.crown, p, angle + .43, .051, .026, .02, .027, 0x709944, 0, 0, .03);
    }
    stem(tree.wood, path, widths, 0x63452a, 4);
  }
  for (let i = 0; i < count; i++) {
    const a = spiral * i + (fig ? 1.8 : .5), level = i / count;
    const radius = (pine ? .38 - .24 * level : .329 - level * .103) * (.83 + .34 * hash(i, 42, 3));
    const root = i < 4 ? fork : elbow;
    const z = pine ? .51 + level * .75 : (fig ? .63 : .81) + level * (fig ? .48 : .33);
    const q = radial([0, 0, z], a, radius, hash(i, 4, 136) * .102 - .042);
    const knee = radial(root, a - .24, radius * .63, (z - root[2]) * .41);
    stem(tree.wood, [root, knee, q], [.042 - level * .019, .024, .008], bark, detail ? 5 : 3, .35);
    tuft(tree, q, (pine ? .213 - .07 * level : .221) * (fig ? 1.04 : 1), level, kind, i, detail);
    if (detail && i % (detail === 2 ? 2 : 3) === 0) {
      const lower = radial(knee, a + 1.27, .15, .08);
      stem(tree.wood, [knee, lower], [.014, .005], bark, 4, .27);
      tuft(tree, lower, .151, level * .64, kind, i + 13, 0);
    }
    if (detail && !pine && (i === 0 || (fig && i === 4))) vine(tree, q, i, detail);
  }
  tuft(tree, tip, pine ? .17 : .26, 1, kind, 9, detail);
  // Ferns nestled in the root crotch and the first fork.
  if (detail && (fig || kind === 'kapok')) {
    for (const base of [radial(fork, 2.17, .059, 0), [.06, .025, .1] as const]) {
      for (let i = 0; i < 9; i++) blade(tree.crown, base, i * spiral, .145 - i * .008,
        -.05 + i * .023, .094 - i * .007, .025, 0x6bad40, 1, 0, .21);
    }
  }
}

/** Arching feather palms and broad banana leaves face every direction.
 * At close range, individual pinnae hang from a segmented rachis. */
function palm(tree: Tree, banana: boolean, detail: Detail): void {
  const crown: Point = [.061, -.015, banana ? .83 : 1.04];
  const bark = banana ? 0x918041 : 0xad7248;
  stem(tree.wood, [[0, 0, -.07], [-.031, 0, .29], [0, 0, .71], crown],
    [.08, .044, .037, .056], bark, 7, .21);
  buttresses(tree, .046, bark, detail);
  for (let i = 0; i < 13; i++) {
    const a = i * spiral, level = i / 13;
    const length = (.56 - .29 * level ** 2) * (.79 + .36 * hash(i, 18, 21));
    const rise = -.41 + .84 * level + .086 * hash(i, 14, 74);
    const tint = blend(0x116046, banana ? 0xaccd31 : 0x82bc40, level);
    if (banana || detail === 0) {
      blade(tree.crown, crown, a, length, rise, .23, banana ? .099 : .081, tint, detail ? 2 : 1, .21, .71);
    } else {
      const parts = detail === 2 ? 12 : 7;
      const spine = [crown], width = [.011];
      for (let j = 1; j <= parts; j++) {
        const t = j / parts;
        const q = radial(crown, a, t * length, rise * t + .23 * 4 * t * (1 - t));
        spine.push(q); width.push(.011 - .01 * t);
        const l = .136 * (1.07 - .73 * t ** 3) * (.78 + .36 * hash(i, j, 12));
        for (const side of [-1, 1]) blade(tree.crown, q, a + side * 1.1, l, -.077, .032,
          length / parts * .6, tint, detail === 2 ? 1 : 0, .21 + .7 * t, .29);
      }
      stem(tree.crown, spine, width, tint, 3, .91, .21);
    }
    const fruit = radial(crown, a, .078, -.088 + .057 * level);
    bud(tree.fruit, fruit, .034, .047, i % 2 ? 0xe9a920 : 0xc37627, .18);
    flower(tree.blossoms, fruit, .05, 0xff6853, .2);
  }
}

/** Geometry is authored once per species and detail level. No world coordinates
 * enter this key. The complete library has a fixed upper bound of 21 entries. */
export function treeModel(kind: Species, detail: Detail): Tree {
  const key = kind + detail;
  let tree = trees.get(key);
  if (!tree) {
    tree = { wood: new Geometry(), crown: new Geometry(), blossoms: new Geometry(), fruit: new Geometry() };
    if (kind === 'palm' || kind === 'banana') palm(tree, kind === 'banana', detail);
    else branching(tree, kind, detail);
    trees.set(key, tree);
  }
  return tree;
}

/** The reach spans one local unit along X. The unsupported terminal leaf
 * ends at [1, 0, 0] so it can be registered directly over the wet contact. */
export function streamTree(): Tree {
  const tree = { wood: new Geometry(), crown: new Geometry(), blossoms: new Geometry(), fruit: new Geometry() };
  const elbow: Point = [.06, .026, .05];
  const fork: Point = [.32, -.025, .27];
  const wrist: Point = [.585, .04, .241];
  const end: Point = [.787, 0, .119];
  stem(tree.wood, [[0, 0, -.6], [-.036, 0, -.21], elbow, fork, wrist, end],
    [.119, .08, .066, .043, .029, .011], 0x89572e, 8);
  for (const [i, base] of [elbow, fork, wrist].entries()) {
    for (const side of [-1, 1]) {
      const point = radial(base, 1.57 * side + .46 * i, .26, .24 - i * .05);
      stem(tree.wood, [base, point], [.039, .007], 0x744b29, 6, .33);
      tuft(tree, point, .24 - i * .025, .8 - .18 * i, 'fig', i, 2);
    }
  }
  vine(tree, fork, 2, 1);
  for (let i = 1; i <= 8; i++) blade(tree.crown, end, i * .697, .16, i * .024 - .13, .08, .046, 0x65ac46, 2, 0, .38);
  blade(tree.crown, end, 0, 1 - end[0], -end[2], .055, .069, 0x83bf45, 2, 0, 0);
  return tree;
}
