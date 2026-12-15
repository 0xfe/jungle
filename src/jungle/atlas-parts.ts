/** Share immutable part lookups across frames without pinning a retired atlas. */
import type { AtlasManifest, Sprite } from './scene';

/** Numeric offsets identify the few blank rectangles shared by all the clips. */
export function emptyFrame(atlas: AtlasManifest, region: { x: number; y: number }): boolean {
  return atlas.emptyRegions?.includes(region.y * atlas.width + region.x) ?? false;
}

/** A clip belongs to its atlas. The cache grows only with the set of viewed clips. */
const resolved = new WeakMap<string[], { atlas: AtlasManifest; sprites: Sprite[] }>();
export function clipSprites(atlas: AtlasManifest, name: string) {
  const parts = atlas.animalClips?.[name]?.parts;
  if (!parts) return;
  const cached = resolved.get(parts);
  if (cached?.atlas === atlas) return cached.sprites;
  const sprites = parts.map(key => {
    const part = atlas.sprites[key];
    if (!part) throw new Error('Unknown sprite part ' + key);
    return part;
  });
  resolved.set(parts, { atlas, sprites });
  return sprites;
}
