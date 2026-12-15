/** Project soft body shadows and small support contacts onto the local ground. */
import { unproject, type Vec2 } from '../iso/math';
import { quadBounds, type QuadCorners } from '../iso/quad';
import { visible, type DrawCommand, type Region } from '../iso/render';
import { bodyRadius } from './collisions';
import { hoofPoint } from './deer-bank';
import { TILE } from './geometry';

/** No atlas, simulation or DOM dependency in the geometry calculation. */
export interface GroundLight {
  screen: (x: number, y: number) => Vec2;
  light: number;
  dusk: number;
}

/** Coordinates in tiles, altitude in projected logical pixels. */
export interface ShadowPose extends Vec2 {
  id: string;
  kind: string;
  heading: number;
  size: number;
  altitude?: number;
  resting?: boolean;
  action?: string;
  phase?: number;
  sheltered?: boolean;
  /** Unsnapped ground depth for a gait whose root compensates for frame quantization. */
  depth?: number;
}

const birds = new Set(['macaw', 'toucan', 'parakeet', 'kingfisher', 'seagull', 'hawk', 'vulture']);
const longNeck = new Set(['deer', 'giraffe', 'zebra', 'bison', 'elephant']);
const low = new Set(['boa', 'smallSnake', 'crocodile', 'toad', 'beaver']);

/** Follow the same light vector as the crowns. An oblique sun lengthens casts
 * at dusk. The diffuse patch remains under the torso even in heavy rain. */
export function shadowGeometry(view: GroundLight, pose: ShadowPose) {
  const { x, y, heading, size, kind, resting } = pose;
  const altitude = Math.max(0, pose.altitude ?? 0);
  const bird = birds.has(kind);
  // Deer use an extended collision radius for the snout. Only the torso
  // contributes to the broad patch beneath the body.
  const radius = kind === 'deer' ? .145 * size : bodyRadius(pose) || .08 * size;
  const height = radius * (TILE.width / 2) * (resting || low.has(kind) ? .39 : kind === 'giraffe' ? 2.2 : 1.12);
  const reach = (height + altitude) * (1 + .9 * view.dusk);
  const shift = unproject({ x: reach * .32, y: reach * .11 }, TILE);
  const sun = view.light * (pose.sheltered ? .24 : 1);
  const spread = 1 + Math.min(altitude / 250, .5);
  const length = radius * spread * (resting ? 1.14 : 1.46);
  const width = radius * spread * (bird && altitude > 0 ? 1.85 : resting ? .96 : .74);
  const cos = Math.cos(heading), sin = Math.sin(heading);
  // Sample all four ground heights. The two renderer triangles can differ on
  // banks and saddle points. Never use the animal's altitude as ground height.
  const corner = (fore: number, side: number) => view.screen(
    x + shift.x + cos * fore - sin * side, y + shift.y + sin * fore + cos * side);
  const corners: QuadCorners = [corner(-length, -width), corner(length, -width),
    corner(-length, width), corner(length, width)];
  const opacity = Math.round((22 + sun * 154) / (1 + altitude / 76));
  // The head moves ahead of the rib cage and away from the feet as it
  // rises. Grazing draws the second penumbra back toward the muzzle.
  let head: Vec2 | undefined;
  if (longNeck.has(kind) && !resting && sun > 0) {
    const raised = pose.action === 'graze' ? 0 : pose.action === 'raise' ? (pose.phase ?? 0) : 1;
    const forward = radius * (1.28 - .28 * raised);
    const offset = .25 + raised * (kind === 'giraffe' ? 1.55 : 1.2);
    head = { x:x + cos * forward + shift.x * offset, y:y + sin * forward + shift.y * offset };
  }
  return { corners, opacity, radius, head, sun };
}

/** The supporting leg's fore-aft position follows the displayed, quantized
 * gait. Airborne hooves contribute no ambient occlusion. */
export function deerSupports(pose: ShadowPose): Vec2[] {
  const running = pose.action === 'run', walking = pose.action === 'walk';
  const offsets = running ? [0, .48, .08, .56] : [0, .25, .5, .75];
  const stance = running ? .36 : .66;
  const supports: Vec2[] = [];
  for (const [leg, offset] of offsets.entries()) {
    const t0 = offset + (pose.phase ?? 0);
    const cycle = t0 - Math.floor(t0);
    if ((running || walking) && cycle > stance) continue;
    const t = running || walking ? cycle / stance : .5;
    const start = hoofPoint(pose, pose.heading, pose.size, leg, running);
    const end = hoofPoint(pose, pose.heading, pose.size, leg, running, true);
    supports.push({ x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t });
  }
  return supports;
}

/** Shared by the island and streaming scenes. Ground layers stay below the coat. */
export function drawWildlifeShadow(view: GroundLight & {
  commands: DrawCommand[]; scale: number; width: number; height: number; mask: Region;
}, pose: ShadowPose) {
  const { corners, opacity, radius, head, sun } = shadowGeometry(view, pose);
  const bounds = quadBounds(corners);
  const depth = pose.depth ?? pose.x + pose.y;
  if (opacity && visible(bounds, view.width, view.height)) {
    view.commands.push({ ...bounds, corners, id: pose.id + '-shadow', layer: 1, depth,
      region: view.mask, color: [255, 255, 255, opacity] });
  }
  const contact = (id: string, p: Vec2, span: number, alpha: number, layer=1.08) => {
    const center = view.screen(p.x, p.y);
    const width = span * view.scale, height = width * .43;
    const box = { x: center.x - width / 2, y: center.y - height / 2, width, height };
    if (visible(box, view.width, view.height)) view.commands.push({ ...box, id, layer,
      depth, region: view.mask, color: [255, 255, 255, alpha] });
  };
  if (head) contact('head-shade/' + pose.id, head, radius * 132, Math.round(130 * sun), 1);
  const weight = 1 - Math.max(0, pose.altitude ?? 0) / 4;
  if (weight <= 0) return;
  contact('foot/' + pose.id, pose, radius * (pose.resting ? 258 : 166), Math.round(weight * (pose.resting ? 226 : 143)));
  if (pose.kind === 'deer' && !pose.resting) {
    for (const [i, foot] of deerSupports(pose).entries()) {
      contact('hoof/' + pose.id + '/' + i, foot, 7 * pose.size, 194);
    }
  }
}
