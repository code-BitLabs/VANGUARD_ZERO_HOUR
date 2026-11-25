import * as THREE from 'three';

const CSM_DEFINE_KEYS = ['USE_CSM', 'CSM_CASCADES', 'CSM_FADE'] as const;

let strippedMaterialCounter = 0;

/**
 * Strips Three.js CSM shader defines and onBeforeCompile hooks from a material
 * (for example after `.clone()` or before CSM teardown/rebuild) and assigns a
 * fresh `customProgramCacheKey` so `WebGLRenderer.getProgram()` is guaranteed
 * to allocate a fresh program + `uniformsList` instead of uploading against
 * deleted CSM uniform slots.
 */
export function stripCsmMaterialPatches(
  material: THREE.Material,
  cacheTag?: string
): boolean {
  const matRecord = material as THREE.Material & {
    defines?: Record<string, unknown>;
    userData?: Record<string, unknown>;
  };
  const hadCsmDefines = Boolean(
    matRecord.defines &&
      (matRecord.defines.USE_CSM !== undefined ||
        matRecord.defines.CSM_CASCADES !== undefined ||
        matRecord.defines.CSM_FADE !== undefined)
  );
  const wasCsmPatched = hadCsmDefines || Boolean(matRecord.userData?.__vanguardCsmPatched);
  if (!wasCsmPatched) {
    return false;
  }

  if (matRecord.defines) {
    for (const key of CSM_DEFINE_KEYS) {
      delete matRecord.defines[key];
    }
  }
  if (matRecord.userData) {
    delete matRecord.userData.__vanguardCsmPatched;
  }

  // Restore Three.js default no-op hook rather than deleting the property
  material.onBeforeCompile = () => {};
  const nextKey = cacheTag ?? `nocsm_${++strippedMaterialCounter}`;
  material.customProgramCacheKey = () => nextKey;
  material.needsUpdate = true;
  return true;
}

let sharedCharredMaterial: THREE.MeshStandardMaterial | null = null;

/**
 * Provides a canonical shared charred material (darkened rough metal/hull)
 * reused across DestructionSystem, VehicleManager, and world props.
 */
export function getOrCreateSharedCharredMaterial(): THREE.MeshStandardMaterial {
  if (!sharedCharredMaterial) {
    sharedCharredMaterial = new THREE.MeshStandardMaterial({
      color: 0x181818,
      roughness: 0.95,
      metalness: 0.1,
    });
    sharedCharredMaterial.name = 'shared_charred_wreck';
  }
  return sharedCharredMaterial;
}

export function disposeSharedCharredMaterial(): void {
  if (sharedCharredMaterial) {
    sharedCharredMaterial.dispose();
    sharedCharredMaterial = null;
  }
}

/**
 * Creates a disposable 1x1x1 test probe mesh for GPU pipeline prewarming.
 */
export function createMaterialPrewarmProbe(mat: THREE.Material): THREE.Mesh {
  const geom = new THREE.BoxGeometry(0.1, 0.1, 0.1);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = `prewarm_probe_${mat.name || 'unnamed'}`;
  mesh.frustumCulled = false;
  mesh.position.set(0, -9999, 0);
  return mesh;
}
