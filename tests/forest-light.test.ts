/** Render the real grove and river masks, including a streamed return trip. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import sharp from 'sharp';
import { MemoryRenderer, type DrawCommand } from '../src/iso/render';
import { DeerAgent } from '../src/jungle/agents/deer';
import { LandscapePatchAgent } from '../src/jungle/agents/patch';
import { forestCrowns } from '../src/jungle/forest-light';
import { InfiniteWorld } from '../src/jungle/infinite';
import { cameraBounds, cameraScale, composeInfinite } from '../src/jungle/infinite-scene';
import type { AtlasManifest } from '../src/jungle/scene';
import { TILE } from '../src/jungle/geometry';

const atlas: AtlasManifest = JSON.parse(await readFile('public/assets/jungle.json', 'utf8'));
const bend = { cameraX: -99.73, cameraY: 81.34, width: 960, height: 540, zoom: 1.4, pixelRatio: 1, grid: false };

test('a moving deer shares its tree’s shade and keeps its contact directly beneath its feet', () => {
  const world = new InfiniteWorld(2718);
  const view = { ...bend, cameraX: 0, cameraY: 0 };
  world.ensure(cameraBounds(view));
  const patch = new LandscapePatchAgent('stand', 0, 0, [
    { style: 'grove', x: 0, y: 0, trees: 1, scale: 1, variant: 0, tint: 0, phase: 0, opacity: 1 },
  ]);
  const [root] = patch.supports;
  assert.ok(root);
  const deer = new DeerAgent('buck', root.x + .15, root.y, 15);
  world.agents = [patch, deer];
  assert.equal(forestCrowns(world).length, 1);
  const frame = () => composeInfinite(world, atlas, view).commands;
  const shaded = frame();
  const shadow = shaded.find(c => c.id === 'canopy/stand:0:0')!;
  const contact = shaded.find(c => c.id === 'contact/stand:0:0')!;
  const foot = shaded.find(c => c.id === 'foot/buck')!;
  const body = shaded.find(c => c.id === 'buck')!;
  assert.ok(shadow.layer < contact.layer && contact.layer < body.layer);
  assert.equal(contact.depth, root.x + root.y);
  assert.equal(foot.depth, body.depth);
  assert.ok(foot.layer < body.layer);
  assert.ok(Math.abs(foot.x + foot.width / 2 - shadow.x - shadow.width / 2) < shadow.width / 2);
  deer.x += 2;
  const open = frame();
  assert.deepEqual(open.find(c => c.id === shadow.id), shadow);
  assert.ok(open.find(c => c.id === foot.id)!.x > foot.x);
  assert.ok(open.find(c => c.id === body.id)!.color[0] > body.color[0]);
});

test('the same forked twig disappears behind opaque branch pixels and emerges downstream', async () => {
  const world = new InfiniteWorld(2718);
  world.ensure(cameraBounds(bend));
  const { data, info } = await sharp('public/assets/jungle.png').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const renderer = new MemoryRenderer({ data, width: info.width, height: info.height });
  const twig = 'river:-4:2:0:12:';
  // Use the real ordering, with and without this twig. Compare RGBA bytes so
  // transparent foliage holes and a twig missing from the frame cannot pass.
  const sample = (seconds: number) => {
    world.previousTime = world.time = seconds;
    const frame = composeInfinite(world, atlas, bend, 1, 1, true);
    const wood = frame.commands.filter(c => c.id.startsWith(twig));
    const branch = frame.commands.find(c => c.id.startsWith('bough/'))!;
    assert.equal(wood.length, 2);
    assert.ok(wood.every(c => c.layer < branch.layer && c.color[3] > 0));
    const render = (commands: DrawCommand[]) => {
      renderer.render({ ...frame, commands });
      return Buffer.from(renderer.pixels.data);
    };
    const scene = frame.commands.filter(c => wood.includes(c) || c === branch);
    const visible = !render(scene).equals(render([branch]));
    return { visible, x: wood[0]!.x };
  };
  const before = sample(16), behind = sample(16.75), after = sample(19);
  assert.ok(before.x < behind.x && behind.x < after.x);
  assert.deepEqual([before.visible, behind.visible, after.visible], [true, false, true]);
});

test('two-way pan across −100 retains shadows, mist, reflections and foreground order', () => {
  const world = new InfiniteWorld(2718);
  const scale = cameraScale(bend);
  const sample = (cameraX: number) => {
    const view = { ...bend, cameraX };
    world.ensure(cameraBounds(view));
    const frame = composeInfinite(world, atlas, view, 1, 1, true);
    return frame.commands.filter(c => /^(canopy|contact|mist|reflection|bough)\//.test(c.id));
  };
  const start = sample(-97.5), original = forestCrowns(world);
  let last = start, changed = false;
  for (const step of [-.125, .125]) {
    for (let i = 1; i <= 40; i++) {
      const commands = sample((step < 0 ? -97.5 : -102.5) + i * step);
      if (forestCrowns(world) !== original) changed = true;
      const prior = new Map(last.map(c => [c.id, c]));
      for (const c of commands) {
        if (c.x < 20 || c.y < 20 || c.x + c.width > bend.width - 20 || c.y + c.height > bend.height - 20) continue;
        const p = prior.get(c.id);
        assert.ok(p, 'unexpected appearance inside viewport: ' + c.id);
        assert.ok(Math.abs(c.x - p.x + step * TILE.width * scale / 2) < 1e-8, c.id);
        assert.ok(Math.abs(c.y - p.y + step * TILE.height * scale / 2) < 1e-8, c.id);
        assert.equal(c.depth, p.depth);
        assert.deepEqual(c.color, p.color);
      }
      last = commands;
    }
  }
  assert.ok(changed, 'test must rebuild streamed membership');
  assert.deepEqual(last, start);
  const center = sample(bend.cameraX);
  const branch = center.findIndex(c => c.id.startsWith('bough/'));
  assert.ok(center.some((c, i) => c.id.startsWith('mist/') && c.layer === 2 && i < branch));
  assert.ok(center.some(c => c.id.startsWith('reflection/')));
});
