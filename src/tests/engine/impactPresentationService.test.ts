import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ImpactPresentationService } from '@/src/engine/composition/ImpactPresentationService';
import type { BuiltWorldData } from '@/src/world/MapBuilderAsync';

function makeService(overrides: Record<string, unknown> = {}) {
  const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
  wallMesh.visible = true;
  const groundMesh = new THREE.Mesh(new THREE.BoxGeometry(20, 0.2, 20));
  const spawnImpactDecal = vi.fn();
  const emitSurfaceImpact = vi.fn();
  const emitEffect = vi.fn();
  const spawnImpact = vi.fn();
  const notifyBulletImpactSound = vi.fn();
  const worldData = {
    colliderMeshes: new Map([['wall_1', wallMesh]]),
    groundMesh,
    roadMesh: null,
  } as unknown as BuiltWorldData;

  const service = new ImpactPresentationService({
    collisionWorld: {
      getGroundHeightAt: () => 0,
      sweptSegmentTest: () => false,
    } as never,
    chunkManager: { getChunksAround: () => undefined } as never,
    battlefieldVfx: { emitSurfaceImpact, emitEffect } as never,
    surfaceDecals: { spawnImpactDecal } as never,
    vfx: { spawnImpact } as never,
    enemies: { notifyBulletImpactSound } as never,
    getWorldData: () => worldData,
    ...overrides,
  });

  return {
    service,
    wallMesh,
    groundMesh,
    spawnImpactDecal,
    emitSurfaceImpact,
    emitEffect,
    spawnImpact,
    notifyBulletImpactSound,
  };
}

describe('ImpactPresentationService', () => {
  it('resolves collider meshes and spawns a decal plus acoustic alert', () => {
    const fakes = makeService();
    const point = new THREE.Vector3(0, 1, -3);
    fakes.service.emitWorldImpact(
      new THREE.Vector3(0, 1.6, 0),
      new THREE.Vector3(0, 0, -1),
      point,
      new THREE.Vector3(0, 0, 1),
      3,
      'wall_1'
    );

    expect(fakes.spawnImpactDecal).toHaveBeenCalledTimes(1);
    expect(fakes.spawnImpactDecal.mock.calls[0][0].targetMesh).toBe(fakes.wallMesh);
    expect(fakes.emitSurfaceImpact).toHaveBeenCalledWith('concrete', point, expect.anything());
    expect(fakes.notifyBulletImpactSound).toHaveBeenCalledWith(point, 9);
  });

  it('returns null when neither world data nor chunk roots resolve a mesh', () => {
    const fakes = makeService();
    const mesh = fakes.service.findDecalTargetMesh(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, -1),
      0.1,
      5,
      'unknown_collider',
      new THREE.Vector3(0, 1, -3)
    );
    expect(mesh).toBeNull();
  });

  it('places an explosion decal on the resolved ground mesh', () => {
    const fakes = makeService();
    fakes.service.emitExplosionVfx(0, 0, 0, 6);
    expect(fakes.emitEffect).toHaveBeenCalledWith(
      'explosion_debris',
      expect.anything(),
      expect.anything(),
      expect.any(Number)
    );
    expect(fakes.spawnImpactDecal).toHaveBeenCalledTimes(1);
    expect(fakes.spawnImpactDecal.mock.calls[0][0].isExplosion).toBe(true);
  });

  it('routes armored enemy impacts to metal VFX and flesh to blood', () => {
    const fakes = makeService();
    const point = new THREE.Vector3(1, 1, 1);
    fakes.service.emitEnemyImpact(point, 'armor_break');
    expect(fakes.emitSurfaceImpact).toHaveBeenCalledWith('metal', point, expect.anything());
    fakes.service.emitEnemyImpact(point, 'flesh');
    expect(fakes.spawnImpact).toHaveBeenCalledWith(1, 1, 1, 'blood');
  });
});
