import * as THREE from 'three';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';

/**
 * Scoped visual palette caching BufferGeometries and Materials per (ResourceManager, ResourceScope).
 * Guarantees zero resource leaks on scope unload and prevents redundant GPU allocations.
 */
export class ScopedVisualPalette {
  protected readonly geometries = new Map<string, THREE.BufferGeometry>();
  protected readonly materials = new Map<string, THREE.Material>();

  constructor(
    protected readonly resourceManager: ResourceManager,
    protected readonly scope: ResourceScope,
    protected readonly prefix: string = 'scoped'
  ) {}

  getOrCreateGeometry(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
    let geo = this.geometries.get(key);
    if (!geo) {
      geo = factory();
      this.resourceManager.registerGeometry(geo, this.scope, `${this.prefix}_geo:${this.scope}:${key}`);
      this.geometries.set(key, geo);
    }
    return geo;
  }

  getOrCreateMaterial<T extends THREE.Material>(key: string, factory: () => T): T {
    let mat = this.materials.get(key) as T | undefined;
    if (!mat) {
      mat = factory();
      this.resourceManager.registerMaterial(mat, this.scope, `${this.prefix}_mat:${this.scope}:${key}`);
      this.materials.set(key, mat);
    }
    return mat;
  }

  clear(): void {
    this.geometries.clear();
    this.materials.clear();
  }
}
