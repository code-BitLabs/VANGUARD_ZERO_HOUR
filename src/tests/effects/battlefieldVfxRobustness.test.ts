import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BattlefieldVfxSystem } from '@/src/effects/BattlefieldVfxSystem';

function makeSystem() {
  const scene = new THREE.Scene();
  const vfx = new BattlefieldVfxSystem(scene, true);
  const emitted = (): number => {
    const root = scene.getObjectByName('VanguardInstancedVfx');
    if (!root) return 0;
    let total = 0;
    root.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        total += (obj as THREE.InstancedMesh).count;
      }
    });
    return total;
  };
  return { scene, vfx, emitted };
}

describe('BattlefieldVfxSystem.emitEffect robustness', () => {
  it('still emits a burst when intensity is non-finite', () => {
    const f = makeSystem();
    f.vfx.emitEffect(
      'muzzle_flash',
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, -1),
      Number.NaN
    );
    expect(f.emitted()).toBeGreaterThan(0);
  });

  it('clamps an extreme intensity to a bounded particle count', () => {
    const f = makeSystem();
    f.vfx.emitEffect(
      'muzzle_flash',
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, -1),
      1e6
    );
    const count = f.emitted();
    expect(Number.isFinite(count)).toBe(true);
    expect(count).toBeGreaterThan(0);
    expect(count).toBeLessThanOrEqual(32);
  });

  it('keeps a zero-length direction call finite', () => {
    const f = makeSystem();
    f.vfx.emitEffect('muzzle_flash', new THREE.Vector3(), new THREE.Vector3(0, 0, 0), 1);
    expect(Number.isFinite(f.emitted())).toBe(true);
  });
});
