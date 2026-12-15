/** Local sound paths through the same trunks, crown ledges and terrain used by
 * the renderer. All positions are world tiles, elevations arrive in logical pixels. */
import type { EarlyReflection } from '../audio/spatial';
import { clamp, lerp, type Vec2 } from '../iso/math';
import type { InfiniteWorld } from './infinite';

const rise = 48 * Math.sqrt(6);
interface Crown extends Vec2 { height?: number }

/** Probe one listener neighborhood at the sound planner rate. No audio context,
 * ray history or dependency on the number of animation frames. */
export function acousticField(world: InfiniteWorld, listener: Vec2, trees: readonly Crown[], exposure: number) {
  // A listener stands at ground level. Keep the ear above little banks and rocks.
  const elevation = (p: Vec2) => world.heightAt(p.x, p.y) / rise;
  const ear = elevation(listener) + .18;
  let nearest = 3, density = 0;
  const trunks = trees.map(tree => {
    const x = tree.x - listener.x, y = tree.y - listener.y;
    const distance = Math.hypot(x, y);
    const base = elevation(tree), top = base + (tree.height ?? 75) / rise;
    const range = Math.hypot(distance, top - ear);
    density += 1 / (1 + range * range);
    nearest = Math.min(nearest, range);
    return { x, y, base, top };
  });

  // One quiet return from the nearest crown. Closely spaced leaves damp
  // the high end. Keep the delay short and bounded, even over open water.
  const shelter = 1 - exposure;
  const reflection: EarlyReflection = {
    delay: .011 + .014 * nearest,
    gain: .025 + .084 * shelter + .048 * clamp(density / 3, 0, 1),
    cutoff: 4150 - 1700 * shelter,
  };

  /** Signed source height and a bounded transmission loss along the line of
   * sight. High calls can clear a short tree or ridge that screens a hoof. */
  function path(source: Vec2, height = 0) {
    const dx = source.x - listener.x, dy = source.y - listener.y;
    const horizontal = Math.hypot(dx, dy);
    const z = elevation(source) + height / rise - ear;
    if (horizontal < .3) return { z, cover: 0 };
    let cover = 0;
    for (const tree of trunks) {
      const along = (tree.x * dx + tree.y * dy) / horizontal;
      if (along < .18 || along > horizontal - .22) continue;
      const across = Math.abs(tree.x * dy - tree.y * dx) / horizontal;
      if (across > .62) continue;
      const h = ear + z * along / horizontal;
      if (h > tree.top + .15 || h < tree.base) continue;
      // A direct trunk hit and a glancing leaf path attenuate differently.
      const throughLeaves = clamp((h - tree.base) / Math.max(.01, tree.top - tree.base), 0, 1);
      cover += .64 * Math.max(0, 1 - across / .15) +
        (.09 + .32 * throughLeaves) * Math.max(0, 1 - across / .62);
      if (cover >= 1) return { z, cover: 1 };
    }

    // Source count is local. Bound the number of terrain probes per source.
    const segments = Math.min(12, Math.ceil(horizontal * 2));
    for (let i = 1; i < segments; i++) {
      const t = i / segments;
      const x = lerp(listener.x, source.x, t), y = lerp(listener.y, source.y, t);
      const h = world.heightAt(x, y) / rise;
      const line = ear + z * t;
      if (h > line + .01) cover = Math.max(cover, .69);
      if (world.pagodas.some(site => Math.abs(x - site.x + 1.2) < .78 && Math.abs(y - site.y + .2) < .78)
        && line < h + 1.25) cover = Math.max(cover, .78);
      if (world.volcanoes.some(site => Math.hypot(x - site.x, y - site.y) < site.radius * .72)
        && line < h + 1.5) cover = Math.max(cover, .94);
    }
    return { z, cover };
  }
  return { reflection, path };
}
export type AcousticField = ReturnType<typeof acousticField>;
