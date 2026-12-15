/** Canvas fallback and bounded tint cache for ordered textured quads. */
import type { Color, DrawCommand, Frame, PixelImage, Region, Renderer } from './render';

/** White modulation reads straight from the sheet, even with global alpha. */
function white(c: DrawCommand): boolean {
  return c.color[0] === 255 && c.color[1] === 255 && c.color[2] === 255;
}

/** Only axis-aligned tiles have independent, pixel-aligned destination spans. */
function tiny(c: DrawCommand): boolean {
  return !c.corners && c.region?.width === 2 && c.region.height === 2;
}

/** Affine quads can be drawn in one call with no triangle clips. */
function affine({ corners: q, uvCorners }: DrawCommand): boolean {
  return !!q && !uvCorners && Math.abs(q[0].x + q[3].x - q[1].x - q[2].x) < 1e-6
    && Math.abs(q[0].y + q[3].y - q[1].y - q[2].y) < 1e-6;
}

/** Single-pixel fragments of multipart sprites should never evict whole
 * backgrounds from the LRU. Share the exact decision with the headless profiler. */
export function usesTintCache(c: DrawCommand): boolean {
  if (!c.region) return false;
  if (c.corners && !affine(c)) return true;
  return !tiny(c) && !white(c);
}

/** Sample 2×2 sprites at destination pixel centers, as in MemoryRenderer.
 * Round shared edges once so adjacent texels never overlap or leave seams. */
export function drawTiny(atlas: PixelImage, c: DrawCommand, ctx: Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>) {
  const r = c.region!;
  for (let v = 0; v < 2; v++) {
    const top = Math.ceil(c.y + v * c.height / 2 - .5);
    const bottom = Math.ceil(c.y + (v + 1) * c.height / 2 - .5);
    if (top === bottom) continue;
    for (let u = 0; u < 2; u++) {
      const left = Math.ceil(c.x + u * c.width / 2 - .5);
      const right = Math.ceil(c.x + (u + 1) * c.width / 2 - .5);
      if (left === right) continue;
      const i = ((r.y + v) * atlas.width + r.x + (c.flip ? 1 - u : u)) * 4;
      if (!atlas.data[i + 3]) continue;
      const red = Math.round(atlas.data[i]! * c.color[0] / 255);
      const green = Math.round(atlas.data[i + 1]! * c.color[1] / 255);
      const blue = Math.round(atlas.data[i + 2]! * c.color[2] / 255);
      ctx.fillStyle = `rgba(${red},${green},${blue},${atlas.data[i + 3]! / 255})`;
      ctx.fillRect(left, top, right - left, bottom - top);
    }
  }
}

/**
 * Prefer CPU backing for the whole fallback. Each frame repeatedly reads from
 * the atlas and many small tint surfaces. Mixing accelerated sources with a
 * software destination can stall touch input in Chromium under SwiftShader.
 */
function pixelContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D unavailable');
  return ctx;
}

/** Canvas fallback uses the same atlas and commands, with nearest-neighbor sampling. */
export class CanvasRenderer implements Renderer {
  readonly name = 'Canvas 2D';
  private ctx: CanvasRenderingContext2D;
  private sheet: HTMLCanvasElement;
  private tintBytes = 0;
  get auxiliaryBytes(): number { return this.tintBytes; }
  private tinted = new Map<string, HTMLCanvasElement>();
  constructor(private canvas: HTMLCanvasElement, private atlas: PixelImage, private tintBudget={maxEntries:512,maxBytes:8*1048576}) {
    this.ctx = pixelContext(canvas);
    this.sheet = document.createElement('canvas');
    this.sheet.width = atlas.width; this.sheet.height = atlas.height;
    // ImageData can wrap the decoded bytes directly. Shared buffers require a copy.
    const { buffer, byteOffset, byteLength } = atlas.data;
    const pixels = buffer instanceof ArrayBuffer
      ? new Uint8ClampedArray(buffer, byteOffset, byteLength)
      : new Uint8ClampedArray(atlas.data);
    pixelContext(this.sheet).putImageData(new ImageData(pixels, atlas.width, atlas.height), 0, 0);
  }
  private tint(region: Region, color: Color): HTMLCanvasElement {
    const key = `${region.x},${region.y},${region.width},${region.height}:${color.slice(0, 3)}`;
    const cached = this.tinted.get(key); if (cached) { this.tinted.delete(key); this.tinted.set(key, cached); return cached; }
    const sheet = document.createElement('canvas'); sheet.width = region.width; sheet.height = region.height;
    const pixels = new Uint8ClampedArray(region.width * region.height * 4);
    for (let y = 0; y < region.height; y++) for (let x = 0; x < region.width; x++) {
      const src = ((region.y + y) * this.atlas.width + region.x + x) * 4, dst = (y * region.width + x) * 4;
      for (let c = 0; c < 3; c++) pixels[dst + c] = Math.round(this.atlas.data[src + c]! * color[c]! / 255);
      pixels[dst + 3] = this.atlas.data[src + 3]!;
    }
    pixelContext(sheet).putImageData(new ImageData(pixels, region.width, region.height), 0, 0);
    const cost = region.width * region.height * 4 + 256;
    while (this.tinted.size && (this.tinted.size >= this.tintBudget.maxEntries || this.tintBytes + cost > this.tintBudget.maxBytes)) {
      const oldest = this.tinted.keys().next().value!, removed = this.tinted.get(oldest)!;
      this.tintBytes -= removed.width * removed.height * 4 + 256; this.tinted.delete(oldest);
      removed.width = removed.height = 0;
    }
    if (cost <= this.tintBudget.maxBytes) { this.tinted.set(key, sheet); this.tintBytes += cost; }
    return sheet;
  }
  render(frame: Frame): void {
    const ctx = this.ctx;
    if (this.canvas.width !== frame.width || this.canvas.height !== frame.height) {
      this.canvas.width = frame.width; this.canvas.height = frame.height;
    }
    ctx.clearRect(0, 0, frame.width, frame.height); ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = `rgba(${frame.clear.slice(0, 3).join(',')},${frame.clear[3] / 255})`;
    ctx.fillRect(0, 0, frame.width, frame.height);
    for (const c of frame.commands) {
      ctx.globalAlpha = c.color[3] / 255;
      if (c.corners && !c.region) {
        ctx.fillStyle = `rgb(${c.color.slice(0, 3).join(',')})`;
        ctx.beginPath(); ctx.moveTo(c.corners[0].x, c.corners[0].y);
        for (const index of [1, 3, 2]) ctx.lineTo(c.corners[index]!.x, c.corners[index]!.y);
        ctx.closePath(); ctx.fill();
      } else if (c.region && c.corners) {
        const points = c.corners, r = c.region;
        // Small cached sources avoid repeatedly transforming the full large atlas through clips.
        // Rooted vegetation quads are affine: one draw, no diagonal clipping seam.
        if (affine(c)) {
          ctx.save();ctx.transform(points[1].x-points[0].x,points[1].y-points[0].y,
            points[2].x-points[0].x,points[2].y-points[0].y,points[0].x,points[0].y);
          if(c.flip){ctx.translate(1,0);ctx.scale(-1,1);}
          if (white(c))
            ctx.drawImage(this.sheet,r.x,r.y,r.width,r.height,0,0,1,1);
          else ctx.drawImage(this.tint(r,c.color),0,0,r.width,r.height,0,0,1,1);
          ctx.restore();continue;
        }
        const source = this.tint(r, c.color);
        for (let triangle = 0; triangle < 2; triangle++) {
          const a = points[triangle ? 3 : 0], b = points[triangle ? 2 : 1], d = points[triangle ? 1 : 2];
          const uv=c.uvCorners??[{x:0,y:0},{x:1,y:0},{x:0,y:1},{x:1,y:1}];
          const p=uv[triangle?3:0]!,q=uv[triangle?2:1]!,s=uv[triangle?1:2]!;
          const ux=q.x-p.x,uy=q.y-p.y,vx=s.x-p.x,vy=s.y-p.y,det=ux*vy-uy*vx;
          if(Math.abs(det)<1e-10)continue;
          const ax=((b.x-a.x)*vy-(d.x-a.x)*uy)/det,ay=((b.y-a.y)*vy-(d.y-a.y)*uy)/det;
          const bx=((d.x-a.x)*ux-(b.x-a.x)*vx)/det,by=((d.y-a.y)*ux-(b.y-a.y)*vx)/det;
          ctx.save(); ctx.beginPath(); ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.lineTo(d.x,d.y);ctx.closePath();ctx.clip();
          ctx.transform(ax,ay,bx,by,a.x-ax*p.x-bx*p.y,a.y-ay*p.x-by*p.y);
          if (c.flip) { ctx.translate(1, 0); ctx.scale(-1, 1); }
          ctx.drawImage(source, 0, 0, r.width, r.height, 0, 0, 1, 1); ctx.restore();
        }
      } else if (tiny(c) && !white(c)) {
        drawTiny(this.atlas, c, ctx);
      } else if (c.region) {
        ctx.save(); ctx.translate(c.x + (c.flip ? c.width : 0), c.y); ctx.scale(c.flip ? -1 : 1, 1);
        const r = c.region;
        if (white(c))
          ctx.drawImage(this.sheet, r.x, r.y, r.width, r.height, 0, 0, c.width, c.height);
        else ctx.drawImage(this.tint(r, c.color), 0, 0, c.width, c.height);
        ctx.restore();
      } else {
        ctx.fillStyle = `rgb(${c.color.slice(0, 3).join(',')})`; ctx.fillRect(c.x, c.y, c.width, c.height);
      }
    }
    ctx.globalAlpha = 1;
  }
  dispose(): void { this.sheet.width = this.sheet.height = 0; this.tinted.clear(); this.tintBytes = 0; }
}
