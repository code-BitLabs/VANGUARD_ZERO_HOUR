import { describe, expect, it, vi } from 'vitest';
import { ALL_PROCEDURAL_PATTERNS, AssetManager, PbrTextureBundle } from '@/src/core/AssetManager';
import { ResourceManager } from '@/src/core/ResourceManager';

const PATTERNS = ALL_PROCEDURAL_PATTERNS;
const REPEATS: ReadonlyArray<[number, number]> = [
  [2, 2],
  [3, 3],
  [4, 4],
];

function repeatForIndex(index: number): [number, number] {
  const repeat = REPEATS[Math.floor(index / PATTERNS.length)] ?? REPEATS[REPEATS.length - 1];
  return [repeat[0], repeat[1]];
}

function patternForIndex(index: number): (typeof PATTERNS)[number] {
  return PATTERNS[index % PATTERNS.length];
}

function fillResidentCache(assets: AssetManager): PbrTextureBundle[] {
  const created: PbrTextureBundle[] = [];
  for (let index = 0; index < AssetManager.MAX_RESIDENT_PBR_BUNDLES; index++) {
    created.push(assets.getPbrTextureBundle(patternForIndex(index), repeatForIndex(index)));
    expect(assets.getResidentProfileCount()).toBe(index + 1);
  }
  return created;
}

describe('AssetManager resident PBR bundle LRU', () => {
  it('stays at the resident cap and disposes the evicted bundle textures', () => {
    const assets = new AssetManager(new ResourceManager());
    assets.setTextureQuality('low');
    const created = fillResidentCache(assets);
    const evicted = created[0];

    const albedoSpy = vi.spyOn(evicted.albedoMap, 'dispose');
    const normalSpy = vi.spyOn(evicted.normalMap, 'dispose');
    const roughnessSpy = vi.spyOn(evicted.roughnessMap, 'dispose');

    assets.getPbrTextureBundle(patternForIndex(16), repeatForIndex(16));

    expect(assets.getResidentProfileCount()).toBe(AssetManager.MAX_RESIDENT_PBR_BUNDLES);
    expect(albedoSpy).toHaveBeenCalledTimes(1);
    expect(normalSpy).toHaveBeenCalledTimes(1);
    expect(roughnessSpy).toHaveBeenCalledTimes(1);
    expect(assets.getResidentProfileCount()).toBeLessThanOrEqual(
      AssetManager.MAX_RESIDENT_PBR_BUNDLES
    );
  });

  it('refreshes recency on exact repeat matches so the true LRU entry is evicted', () => {
    const assets = new AssetManager(new ResourceManager());
    assets.setTextureQuality('low');
    const created = fillResidentCache(assets);
    const refreshed = created[0];
    const secondOldest = created[1];

    const refreshedSpy = vi.spyOn(refreshed.roughnessMap, 'dispose');
    const secondOldestSpy = vi.spyOn(secondOldest.roughnessMap, 'dispose');

    const again = assets.getPbrTextureBundle(patternForIndex(0), repeatForIndex(0));
    expect(again).toBe(refreshed);
    expect(again.albedoMap.repeat.x).toBe(repeatForIndex(0)[0]);

    assets.getPbrTextureBundle(patternForIndex(16), repeatForIndex(16));

    expect(assets.getResidentProfileCount()).toBe(AssetManager.MAX_RESIDENT_PBR_BUNDLES);
    expect(secondOldestSpy).toHaveBeenCalledTimes(1);
    expect(refreshedSpy).not.toHaveBeenCalled();
  });

  it('keys bundles by exact repeat while sharing one synthesized GPU source', () => {
    const assets = new AssetManager(new ResourceManager());
    assets.setTextureQuality('low');

    const tiled = assets.getPbrTextureBundle('concrete', [2, 2]);
    const tiledAgain = assets.getPbrTextureBundle('concrete', [2, 2]);
    const widerTile = assets.getPbrTextureBundle('concrete', [5, 5]);
    const identity = assets.getPbrTextureBundle('concrete', [1, 1]);

    expect(tiledAgain).toBe(tiled);
    expect(tiled.albedoMap.repeat.x).toBe(2);
    expect(tiled.albedoMap.repeat.y).toBe(2);

    expect(widerTile).not.toBe(tiled);
    expect(widerTile.albedoMap).not.toBe(tiled.albedoMap);
    expect(widerTile.albedoMap.source).toBe(tiled.albedoMap.source);
    expect(widerTile.albedoMap.repeat.x).toBe(5);

    expect(identity.albedoMap.repeat.x).toBe(1);
    expect(assets.getSynthesizedPixelProfileCount()).toBe(1);
    expect(assets.getResidentProfileCount()).toBe(3);
  });
});
