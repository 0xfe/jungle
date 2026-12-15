/** Small shared cutouts for broken canopy shade and scattered light on the bank. */
import { clamp, noise } from '../../src/iso/math';
import type { BakeSprite } from '../../src/iso/bake/atlas';

/** Bake coarse clusters with ragged edges and narrow, brighter gaps. At runtime
 * a gust only moves these masks, keeping the underlying terrain cacheable. */
export function bakeStreamLight(): BakeSprite[] {
  const width = 192, height = 120;
  return ['stream-shade', 'stream-light'].map((id, index) => {
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const d = Math.hypot(x / 96 - 1, y / 60 - 1);
      const fringe = clamp((1 - d) * 2, 0, 1);
      const clusters = noise(x / 21, y / 15, 456) + .52 * noise(x / 7.5, y / 4.5, 332);
      const light = clamp((clusters - .88) * 3, 0, 1);
      const opacity = fringe * (index ? light : 1 - .85 * light);
      data.set(index ? [255, 239, 139, Math.round(255 * opacity)]
        : [3, 31, 41, Math.round(255 * opacity)], (y * width + x) * 4);
    }
    return { id, anchor: [96, 60], trim: false, frames: [{ width, height, data }] };
  });
}
