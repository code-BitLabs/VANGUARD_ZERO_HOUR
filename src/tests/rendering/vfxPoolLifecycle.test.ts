import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';

interface PooledGpuResources {
  geometries: Set<THREE.BufferGeometry>;
  materials: Set<THREE.Material>;
  lights: THREE.Light[];
  instancedMeshes: THREE.InstancedMesh[];
}

function collectPooledResources(root: THREE.Object3D): PooledGpuResources {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const lights: THREE.Light[] = [];
  const instancedMeshes: THREE.InstancedMesh[] = [];

  root.traverse((obj) => {
    const light = obj as THREE.Light;
    if (light.isLight) lights.push(light);
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      if (mesh.geometry) geometries.add(mesh.geometry);
      const material = mesh.material;
      if (Array.isArray(material)) {
        for (const entry of material) materials.add(entry);
      } else if (material) {
        materials.add(material);
      }
    }
    const instanced = obj as THREE.InstancedMesh;
    if (instanced.isInstancedMesh) instancedMeshes.push(instanced);
  });

  return { geometries, materials, lights, instancedMeshes };
}

function expectCalledExactlyOnce(spies: Array<{ mock: { calls: unknown[] } }>): void {
  for (const spy of spies) {
    expect(spy.mock.calls).toHaveLength(1);
  }
}

describe('VFXPool disposal lifecycle', () => {
  it('removes every pooled object from the scene and disposes each owned GPU resource exactly once', () => {
    const scene = new THREE.Scene();
    const vfx = new VFXPool(scene, new ResourceManager());
    expect(scene.children).toHaveLength(1);

    const root = scene.children[0] as THREE.Group;
    vfx.spawnExplosion(0, 1, 0, 2);
    vfx.spawnTracer(0, 1.4, 0, 0, 1.4, 20);
    vfx.spawnStrategicNukeVfx(3, 0, 3);
    vfx.spawnImpact(0, 0.5, 0, 'metal');
    vfx.spawnExhaustSmoke(0, 0, 0);
    vfx.update(0.05);
    expect(vfx.getActiveCount()).toBeGreaterThan(0);

    const pooled = collectPooledResources(root);
    expect(pooled.geometries.size).toBeGreaterThan(0);
    expect(pooled.materials.size).toBeGreaterThan(0);
    expect(pooled.lights).toHaveLength(1);
    expect(pooled.instancedMeshes.length).toBe(6);

    const geometrySpies = Array.from(pooled.geometries, (geometry) => vi.spyOn(geometry, 'dispose'));
    const materialSpies = Array.from(pooled.materials, (material) => vi.spyOn(material, 'dispose'));
    const lightSpies = pooled.lights.map((light) => vi.spyOn(light, 'dispose'));
    const instancedSpies = pooled.instancedMeshes.map((mesh) => vi.spyOn(mesh, 'dispose'));

    vfx.dispose();

    expect(vfx.isDisposed()).toBe(true);
    expect(scene.children).toHaveLength(0);
    expect(vfx.getActiveCount()).toBe(0);
    expectCalledExactlyOnce(geometrySpies);
    expectCalledExactlyOnce(materialSpies);
    expectCalledExactlyOnce(lightSpies);
    expectCalledExactlyOnce(instancedSpies);

    vfx.dispose();

    expect(scene.children).toHaveLength(0);
    expectCalledExactlyOnce(geometrySpies);
    expectCalledExactlyOnce(materialSpies);
    expectCalledExactlyOnce(lightSpies);
    expectCalledExactlyOnce(instancedSpies);
  });

  it('ignores spawn and update calls after disposal instead of touching freed GPU state', () => {
    const scene = new THREE.Scene();
    const vfx = new VFXPool(scene, new ResourceManager());
    vfx.dispose();

    expect(() => {
      vfx.spawnExplosion(0, 0, 0);
      vfx.spawnTracer(0, 0, 0, 0, 0, 10);
      vfx.spawnImpact(0, 0, 0, 'concrete');
      vfx.spawnMuzzleLight(0, 0, 0);
      vfx.spawnStrategicNukeVfx(0, 0, 0);
      vfx.markTexturesNeedUpdate();
      vfx.update(0.016);
    }).not.toThrow();

    expect(scene.children).toHaveLength(0);
    expect(vfx.getActiveCount()).toBe(0);
  });
});
