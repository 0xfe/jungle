/** Keep the real atlas in one test worker. Every other test remains isolated.
 * A new unlisted test is always discovered and runs in its own process. */
export const atlasTests = new Set([
  'botany.test.ts',
  'ecology.test.ts',
  'forest-light.test.ts',
  'ground-blend.test.ts',
  'landscape-wind.test.ts',
  'patches.test.ts',
  'render.test.ts',
  'rivers.test.ts',
  'smoothness.test.ts',
  'spacecraft.test.ts',
  'stream-study.test.ts',
  'terrain-render.test.ts',
  'volcanoes.test.ts',
]);
