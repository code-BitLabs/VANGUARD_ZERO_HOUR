import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AssetManager } from '@/src/core/AssetManager';
import { ResourceManager } from '@/src/core/ResourceManager';

const SCOPE = 'mission:asset-race';
const URL = '/textures/panel_ext.png';

describe('RES-01a shared material async texture resolution', () => {
  it('does not mutate a superseded material and disposes the losing texture', async () => {
    const resourceManager = new ResourceManager();
    const assets = new AssetManager(resourceManager);

    const losingTexture = new THREE.Texture();
    const losingDispose = vi.spyOn(losingTexture, 'dispose');
    const winningTexture = new THREE.Texture();

    let releaseFirstLoad = (): void => {
      throw new Error('first load was never armed');
    };
    const firstLoadGate = new Promise<void>((resolve) => {
      releaseFirstLoad = resolve;
    });

    const loadSpy = vi.spyOn(assets, 'loadTextureWithFallback');
    // First (stale) load stays in flight across the mission unload, and only registers its texture
    // when it finally resolves - exactly what the real loader does.
    loadSpy.mockImplementationOnce(async (_url, _pattern, _repeat, textureScope) => {
      await firstLoadGate;
      resourceManager.registerTexture(losingTexture, textureScope ?? 'shared', URL);
      return losingTexture;
    });
    loadSpy.mockImplementationOnce(async (_url, _pattern, _repeat, textureScope) => {
      resourceManager.registerTexture(winningTexture, textureScope ?? 'shared', URL);
      return winningTexture;
    });

    const stale = assets.getSharedMaterial(
      'panel',
      { pattern: 'concrete', externalAlbedoUrl: URL },
      SCOPE
    );
    const staleProceduralMap = stale.map;
    expect(staleProceduralMap).toBeDefined();

    // Mission unload disposes the material and evicts the cache entry while the texture load is
    // still pending; the same key is then created again for the next mission.
    resourceManager.unloadScope(SCOPE);
    const current = assets.getSharedMaterial(
      'panel',
      { pattern: 'concrete', externalAlbedoUrl: URL },
      SCOPE
    );
    expect(current).not.toBe(stale);
    await vi.waitFor(() => expect(current.map).toBe(winningTexture));

    // The stale load resolves after the cache entry was replaced.
    releaseFirstLoad();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(stale.map).toBe(staleProceduralMap);
    expect(losingDispose).toHaveBeenCalledTimes(1);
    expect(current.map).toBe(winningTexture);
  });
});
