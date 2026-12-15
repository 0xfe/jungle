/** Default travel, orbit continuity and full climate cycles without a browser or renderer. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { CONFIG } from '../src/config';
import { InfiniteWorld } from '../src/jungle/infinite';
import { landingZoom, previewMotion, travelPose } from '../src/jungle/three/travel';
import { Climate } from '../src/jungle/weather';

test('ordinary visits travel on arrival and hold the exact camera in fixed or reduced-motion previews', () => {
  assert.ok(previewMotion(false, false));
  assert.ok(!previewMotion(true, false) && !previewMotion(false, true));
  const { driftSpeed, driftYaw, driftElevation } = CONFIG.camera;
  assert.deepEqual(travelPose(0), { yaw: 0, pitch: 0, speed: driftSpeed });
  const poses = Array.from({length: 6001}, (_, i) => travelPose(i / 10));
  for (const [i, pose] of poses.entries()) {
    const previous = poses[Math.max(0, i - 1)]!;
    assert.ok(pose.speed > 0);
    assert.ok(Math.abs(pose.yaw) <= driftYaw * Math.PI / 180);
    assert.ok(Math.abs(pose.pitch) <= driftElevation * Math.PI / 180);
    assert.ok(Math.abs(pose.yaw - previous.yaw) < .0013);
    assert.ok(Math.abs(pose.pitch - previous.pitch) < .001);
  }
  assert.ok(poses.some(p => p.yaw < -.06) && poses.some(p => p.yaw > .06));
  assert.ok(poses.some(p => p.pitch < -.03) && poses.some(p => p.pitch > .03));
});

test('every pair of automatic episodes includes a shower, twilight, moonlight and full daylight', () => {
  for (const seed of [0, 1, 2718, 4294967295]) {
    const weather = new Climate();
    weather.automate(seed, 0);
    const seen = new Set<string>();
    for (let i = 1; i <= 2 * CONFIG.weather.episodeSeconds; i++) {
      const current = weather.at(i);
      if (current.night === 1) assert.equal(current.dusk, 1);
      assert.ok(Math.abs(current.night - weather.at(i - 1).night) < .13);
      if (current.night === 1 || current.rain === 1 || current.light === 1 || current.dusk === 1) seen.add(current.target);
    }
    assert.deepEqual([...seen].sort(), ['dusk', 'night', 'rain', 'sun']);
    assert.equal(weather.at(2 * CONFIG.weather.episodeSeconds).light, 1);
  }
});

test('interrupted moonlight survives a checkpoint with manual and automatic control', () => {
  const world = new InfiniteWorld(2718);
  world.weather = 'night';
  world.time = 5;
  assert.equal(InfiniteWorld.restore(world.checkpoint()).weather, 'night');
  world.climate.select('rain', 5);
  const between = world.climate.at(6);
  assert.equal(between.night, .5);
  world.climate.automate(2718, 6);
  world.time = 7;
  const copy = InfiniteWorld.restore(world.checkpoint());
  for (const t of [4, 5, 6, 7, 78, 99, 400]) assert.deepEqual(copy.climate.at(t), world.climate.at(t));
});

test('an invited ship comes into focus near touchdown without widening an existing close view', () => {
  assert.equal(landingZoom(3, 1, 960, 540), 1);
  const full = landingZoom(7.2, 1, 960, 540);
  assert.ok(full > 2.5 && full < 3);
  assert.ok(landingZoom(5, 1, 960, 540) < full);
  assert.equal(landingZoom(8, 4, 960, 540), 4);
  assert.ok(landingZoom(8, 1, 390, 740) < 1.2);
});
