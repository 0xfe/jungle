/** Read-only shared test fixture. Load lazily so name-filtered physics checks
 * can still run without building the artwork. No production singleton. */
import assert from 'node:assert/strict';
import { ATLAS_BUDGET_BYTES, CONFIG } from '../src/config';
import { readFileSync } from 'node:fs';
import type { AtlasManifest } from '../src/jungle/scene';

/** Retained production atlases always include packing statistics. */
type TestAtlas = AtlasManifest & { stats: NonNullable<AtlasManifest['stats']> };
let cached: TestAtlas | undefined;
export function testAtlas(): TestAtlas {
  if (cached) return cached;
  const atlas = JSON.parse(readFileSync('public/assets/jungle.json', 'utf8')) as TestAtlas;
  // All production-art suites share one check on both axes and actual RGBA bytes.
  assert.ok(atlas.width <= CONFIG.atlas.maxSide && atlas.height <= CONFIG.atlas.maxSide);
  assert.equal(atlas.stats.rgbaBytes, atlas.width * atlas.height * 4);
  assert.ok(atlas.stats.rgbaBytes <= ATLAS_BUDGET_BYTES);
  cached = atlas;
  return atlas;
}
