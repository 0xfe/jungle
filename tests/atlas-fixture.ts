/** Read-only shared test fixture. Load lazily so name-filtered physics checks
 * can still run without building the artwork. No production singleton. */
import { readFileSync } from 'node:fs';
import type { AtlasManifest } from '../src/jungle/scene';

/** Retained production atlases always include packing statistics. */
type TestAtlas = AtlasManifest & { stats: NonNullable<AtlasManifest['stats']> };
let cached: TestAtlas | undefined;
export function testAtlas(): TestAtlas {
  return cached ??= JSON.parse(readFileSync('public/assets/jungle.json', 'utf8')) as TestAtlas;
}
