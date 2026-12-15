/** Camera and encounter preferences live outside the seeded simulation. */
import { CONFIG } from '../config';
import { clamp, type Vec2 } from '../iso/math';
import type { InfiniteWorld } from './infinite';
import { openingView } from './opening';

/** One deliberate visit can temporarily reveal one site. Leaving closes the invitation. */
export class QuietVisit {
  private site?: Vec2 & { id: string };

  get invited(): string | undefined { return this.site?.id; }

  /** Copy the ground anchor without retaining a live agent across chunk eviction. */
  invite({ id, x, y }: Vec2 & { id: string }): void { this.site = { id, x, y }; }

  /** Home and a new world also end a direct visit. */
  leave(): void { this.site = undefined; }

  follow(x: number, y: number): void {
    if (this.site && Math.hypot(x - this.site.x, y - this.site.y) > CONFIG.camera.visitRadius) this.leave();
  }
}

/** A partial URL preserves the missing axis of the old seed landmark.
 * Full URLs avoid both the opening search and the river lookup. */
export function homeView(world: InfiniteWorld, stream: boolean, params?: URLSearchParams): Vec2 {
  function axis(key: string): number | undefined {
    const value = params?.get(key)?.trim();
    return value && Number.isFinite(Number(value)) ? clamp(Number(value), -1e8, 1e8) : undefined;
  }
  const x = axis('x'), y = axis('y');
  if (x !== undefined && y !== undefined) return { x, y };
  const base = stream ? world.riverLandmark()
    : x === undefined && y === undefined ? openingView(world) : world.origin;
  return { x: x ?? base.x, y: y ?? base.y };
}
