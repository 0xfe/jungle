/** Fast receiver geometry and leg contacts, without a scene or any generated assets. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { project } from '../src/iso/math';
import { TILE } from '../src/jungle/geometry';
import { deerSupports, drawWildlifeShadow, shadowGeometry } from '../src/jungle/wildlife-shadow';
import type { DrawCommand } from '../src/iso/render';
import { hoofPoint } from '../src/jungle/deer-bank';

const deer = { id: 'buck', x: -4, y: 0, size: 1, kind: 'deer', heading: 0 };
const day = { light: 1, dusk: 0, screen(x:number, y:number) { return project({ x: x + 4, y }, TILE); } };
const mean = (points: readonly {x:number}[]) => points.reduce((s, p) => s + p.x, 0) / points.length;

test('sun, shade, rain and changing altitude modulate a directional cast', () => {
  const sun = shadowGeometry(day, deer);
  const shade = shadowGeometry(day, { ...deer, sheltered: true });
  const rain = shadowGeometry({ ...day, light: 0 }, deer);
  const dusk = shadowGeometry({ ...day, dusk: 1, light: .22 }, deer);
  assert.ok(sun.opacity > shade.opacity && shade.opacity > rain.opacity);
  assert.ok(mean(dusk.corners) > mean(sun.corners));
  assert.ok(mean(shadowGeometry(day, { ...deer, resting: true }).corners) < mean(sun.corners));
  const higher = shadowGeometry(day, { ...deer, altitude: 65 });
  assert.ok(higher.opacity < sun.opacity && mean(higher.corners) > mean(sun.corners));
});

test('heading rotates the footprint and a signed bank changes corner heights independently', () => {
  const turned = shadowGeometry(day, { ...deer, heading: Math.PI / 2 });
  const flat = shadowGeometry(day, deer);
  assert.ok(flat.corners[0].x < flat.corners[1].x && turned.corners[0].x > turned.corners[1].x);
  const slope = shadowGeometry({ ...day, screen(x,y) {
    const p = day.screen(x,y);
    return { x:p.x, y:p.y - 10 * (x + 4) };
  } }, deer);
  assert.ok(slope.corners[0].y > flat.corners[0].y);
  assert.ok(slope.corners[1].y < flat.corners[1].y);
});

test('planted hooves agree with the sound contact, leave the ground and loop in reverse', () => {
  const pose = { ...deer, action:'walk', phase:0 };
  assert.deepEqual(deerSupports(pose)[0], hoofPoint(pose, pose.heading, 1, 0));
  assert.equal(deerSupports(pose).length, 3);
  assert.deepEqual(deerSupports({ ...pose, phase:-.25 }), deerSupports({ ...pose, phase:.75 }));
  assert.ok(deerSupports({ ...pose, action:'run', phase:.4 }).length < 3);
});

test('overflight keeps a cast but loses the ground contact patch', () => {
  const commands:DrawCommand[] = [];
  const view = { ...day, commands, width:200, height:200, scale:1, mask:{ x:0,y:0,width:2,height:2 } };
  drawWildlifeShadow(view, { ...deer, kind:'hawk', altitude:40 });
  assert.deepEqual(commands.map(c=>c.id), ['buck-shadow']);
  drawWildlifeShadow(view, { ...deer, resting:true });
  assert.equal(commands.at(-1)!.id, 'foot/buck');
  assert.equal(commands.at(-1)!.depth, -4);
});

test('raising the head moves its shadow while the planted body keeps its depth', () => {
  const low = shadowGeometry(day, { ...deer, action:'graze' });
  const high = shadowGeometry(day, { ...deer, action:'raise', phase:1 });
  assert.ok(low.head && high.head && low.head.x !== high.head.x);
  assert.deepEqual(low.corners, high.corners);
  const commands:DrawCommand[]=[];
  drawWildlifeShadow({ ...day, commands, width:200, height:200, scale:1, mask:{ x:0,y:0,width:2,height:2 } },
    { ...deer, depth:-4.01 });
  assert.ok(commands.length > 2 && commands.every(c=>c.depth === -4.01));
});
