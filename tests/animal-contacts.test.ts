/** Contact persistence, material registration and signed shoreline continuity. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BinaryReader, BinaryWriter } from '../src/agents';
import { DeerAgent, ToucanAgent, jungleAgents } from '../src/jungle/agents';
import { AnimalContacts } from '../src/jungle/animal-contacts';
import { InfiniteWorld } from '../src/jungle/infinite';
import { composeInfinite } from '../src/jungle/infinite-scene';
import { drawHoof } from '../src/jungle/weather-scene';
import type { ForestView } from '../src/jungle/forest-light';
import { jungleSound } from '../src/jungle/sound';
import { TerrainKind } from '../src/jungle/terrain';

test('bounded contacts distinguish simultaneous steps and keep IDs across serialization', () => {
  const log = new AnimalContacts();
  for (let i = 0; i < 40; i++) log.add('doe', 1, -4, -5, 'hoof', 'soil');
  assert.equal(log.events.length, 16);
  assert.equal(new Set(log.events.map(hit => hit.id)).size, 16);
  const out = new BinaryWriter();
  log.write(out);
  assert.equal(out.length, 405);
  const restored = new AnimalContacts();
  restored.read(new BinaryReader(out.finish()), 'doe');
  assert.deepEqual(restored.events, log.events);
  for (const history of [restored, log]) history.add('doe', 4, -4, -5, 'hoof', 'water');
  assert.deepEqual(restored.events, log.events);
  assert.equal(restored.events.length, 1);
  assert.throws(() => restored.read(new BinaryReader(Uint8Array.of(0, 0, 0, 0, 17)), 'doe'), /count/);
});

test('schema 24 agents load without contacts and acquire the current layout on save', () => {
  // Empty histories are appended to the old record, plus one absent bank flag on deer.
  const w = new BinaryWriter();
  w.u8(24); w.u32(2);
  const agents = [new DeerAgent('old', -1, -1, 17), new ToucanAgent('bird', -2, -4, 29)];
  for (const a of agents) {
    const record = new BinaryWriter();
    a.write(record);
    w.u8(a.type);
    for (const byte of record.finish().slice(0, a instanceof DeerAgent ? -6 : -5)) w.u8(byte);
  }
  assert.deepEqual(jungleAgents.encode(jungleAgents.decode(w.finish())), jungleAgents.encode(agents));
});

/** On a real negative-coordinate bank, record the first shallow plant. */
function visit() {
  const world = new InfiniteWorld(2718);
  const bounds = { minX: -110, minY: -117, maxX: -101, maxY: -108 };
  world.ensure(bounds);
  for (let tick = 0; tick < 538; tick++) world.update(1 / 60);
  const deer = world.agents.find(a => a.id === 'herd:-27:-29:0');
  assert.ok(deer instanceof DeerAgent && deer.bank);
  const hit = deer.contacts.events.find(e => e.material === 'water');
  assert.ok(hit);
  return { world, bounds, deer, hit };
}

test('a real hoof ring follows the signed shoreline, survives sleep and goes silent on a late revisit', () => {
  const { world, bounds, deer, hit } = visit();
  assert.ok(world.canWade(hit.x, hit.y) && !world.canMove(hit.x, hit.y));
  assert.equal(world.tileAt(hit.x, hit.y)!.materialAt(hit.x, hit.y), TerrainKind.Shallow);
  const expected = jungleAgents.encode([deer]);
  // Full and reduced-detail presentation must observe exactly the same contact.
  const mask = { width: 12, height: 12, anchor: [6, 6], frames: [{ x: 0, y: 0, width: 12, height: 12 }] };
  const atlas = { version: 1, width: 12, height: 12, sprites: new Proxy({}, { get: () => mask }) };
  const camera = { width: 390, height: 240, cameraX: deer.x, cameraY: deer.y, zoom: 2, pixelRatio: 1, grid: false };
  const rings = (detail: number) => composeInfinite(world, atlas, camera, 1, detail).commands
    .filter(c => c.id.startsWith(hit.id + '/ring/'));
  const full = rings(1);
  assert.ok(full.length > 0);
  assert.deepEqual(rings(.3), full);
  assert.deepEqual(jungleAgents.encode([deer]), expected);
  const view: ForestView = {
    world, atlas: { version: 1, width: 1, height: 1, sprites: {} },
    width: 300, height: 300, commands: [], scale: 1, time: hit.time - .01,
    screen: (x, y) => ({ x: x + 200, y: y + 200 }),
  };
  drawHoof(view, hit);
  assert.equal(view.commands.length, 0);
  for (const age of [.05, .2, .55, 1]) {
    view.time = hit.time + age;
    view.commands = [];
    drawHoof(view, hit);
    const marks = view.commands.filter(c => c.id.includes('/ring/'));
    assert.ok(marks.length > 0);
    for (const c of marks) {
      const x = c.x + c.width / 2 - 200, y = c.y + c.height / 2 - 200;
      assert.ok(world.tileAt(x, y)!.materialAt(x, y) >= TerrainKind.Shallow);
    }
  }
  const heard = () => jungleSound(world, deer.x, deer.y).weather!.impacts.some(e => e.id === hit.id);
  assert.ok(heard());
  const restored = InfiniteWorld.restore(world.checkpoint());
  restored.ensure(bounds);
  const copy = (w: InfiniteWorld) => jungleAgents.encode([w.agents.find(a => a.id === deer.id)!]);
  assert.deepEqual(copy(restored), expected);
  world.ensure({ minX: -99, minY: -117, maxX: -96, maxY: -108 });
  for (let tick = 0; tick < 90; tick++) world.update(1 / 60);
  world.ensure(bounds);
  assert.deepEqual(copy(world), expected);
  assert.equal(heard(), false);
});
