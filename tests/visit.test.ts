/** Visit preferences must not change streamed content or require DOM or audio devices. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG, validateConfig } from '../src/config';
import { ECO_CLASSES, SPACE_CLASSES } from '../src/jungle/agents';
import { InfiniteWorld } from '../src/jungle/infinite';
import { jungleSound } from '../src/jungle/sound';
import { homeView, QuietVisit } from '../src/jungle/visit';

test('an explicit Home bypasses scouting and keeps valid axes at both signed limits', () => {
  const world = new InfiniteWorld(0);
  world.riverLandmark = () => assert.fail('unexpected landmark search');
  assert.deepEqual(homeView(world, true, new URLSearchParams('x=-1e10&y=1e10')), { x: -1e8, y: 1e8 });
  assert.deepEqual(homeView(world, false, new URLSearchParams('x=-0.125&y=')), { x: -.125, y: world.origin.y });
  assert.deepEqual(homeView(world, false, new URLSearchParams('x=Infinity&y=0')), { x: world.origin.x, y: 0 });
  assert.equal(world.generated, 0);
  const bad = structuredClone(CONFIG);
  bad.world.opening.searchLimit = 2.5;
  assert.throws(() => validateConfig(bad), /whole chunks/);
});

test('a quiet visit admits one requested crew until departure, preserving sanctuary and birds', () => {
  const world = new InfiniteWorld(42);
  const site = world.zenLandmark()!;
  const { x, y } = site;
  world.pagodas = [site];
  const first = new SPACE_CLASSES.saucer('one', x, y, 1);
  const second = new SPACE_CLASSES.scout('two', x, y, 2);
  for (const ship of [first, second]) {
    ship.beginApproach();
    ship.altitude = 40;
  }
  const tiger = new ECO_CLASSES.tiger('tiger', x, y, 3);
  tiger.state = 'roar';
  world.agents = [first, second, tiger, new ECO_CLASSES.elephant('elephant', x, y, 4),
    new ECO_CLASSES.macaw('bird', x, y, 5)];
  const sources = (quiet?: QuietVisit) => jungleSound(world, x, y, false, true, quiet).emitters.map(e => e.id);
  const normal = sources();
  const quiet = new QuietVisit();
  assert.deepEqual(normal, [site.id, 'one', 'two', 'tiger', 'elephant', 'bird']);
  assert.deepEqual(sources(quiet), [site.id, 'bird']);
  quiet.invite(first);
  quiet.follow(x + 1, y);
  assert.deepEqual(sources(quiet), [site.id, 'one', 'bird']);
  quiet.follow(x, y - CONFIG.camera.visitRadius - 1);
  quiet.follow(x, y);
  assert.deepEqual(sources(quiet), [site.id, 'bird']);
  assert.deepEqual(sources(), normal);
});
