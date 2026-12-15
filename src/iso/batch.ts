/** Ordered quad geometry for a reusable WebGL 1 index buffer. */
import type { DrawCommand } from './render';
/** Leave the primitive-restart sentinel unused even in WebGL 2. */
export const QUADS_PER_BATCH = 16383;
/** Each vertex has two position, two UV and four straight color components. */
export const FLOATS_PER_QUAD = 32;

/** Keep the same triangle diagonal, winding and painter order as quadUV. */
export function quadIndices(count: number): Uint16Array {
  if (!Number.isInteger(count) || count < 0 || count > QUADS_PER_BATCH) throw new RangeError('Invalid quad count');
  const indices = new Uint16Array(count * 6);
  for (let i = 0; i < count; i++) {
    const start = i * 6, base = i * 4;
    indices[start] = base;
    indices[start + 1] = indices[start + 4] = base + 1;
    indices[start + 2] = indices[start + 3] = base + 2;
    indices[start + 5] = base + 3;
  }
  return indices;
}

/** Fill a retained interleaved GPU buffer without allocating arrays per vertex. */
export function writeQuads(commands: readonly DrawCommand[], width: number, height: number, output: Float32Array): number {
  const length = commands.length * FLOATS_PER_QUAD;
  if (output.length < length) throw new Error('Vertex buffer is too small');
  let i = 0;
  for (const c of commands) {
    const r = c.region;
    const u0 = (r?.x ?? 0) / width, v0 = (r?.y ?? 0) / height;
    const uw = (r?.width ?? 1) / width, vh = (r?.height ?? 1) / height;
    const red = c.color[0] / 255, green = c.color[1] / 255, blue = c.color[2] / 255, alpha = c.color[3] / 255;
    for (let corner = 0; corner < 4; corner++) {
      const x = corner & 1, y = corner >> 1;
      const point = c.corners?.[corner];
      output[i++] = point?.x ?? c.x + x * c.width; output[i++] = point?.y ?? c.y + y * c.height;
      const uv=c.uvCorners?.[corner],u=uv?.x??x,v=uv?.y??y;
      output[i++] = u0 + (c.flip ? 1 - u : u) * uw; output[i++] = v0 + v * vh;
      output[i++] = red; output[i++] = green; output[i++] = blue; output[i++] = alpha;
    }
  }
  return length;
}
