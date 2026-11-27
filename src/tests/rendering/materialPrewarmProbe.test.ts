import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { getOrCreateSharedCharredMaterial } from '@/src/core/materials/materialUtils';
import { VFXPool } from '@/src/effects/VFXPool';
import { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { MaterialPrewarmProbe } from '@/src/rendering/MaterialPrewarmProbe';
import { AudioSettingsSchema } from '@/src/schemas/settings.schema';

function probesUsing(scene: THREE.Scene, material: THREE.Material): THREE.Mesh[] {
  return scene.children.filter(
    (child): child is THREE.Mesh => child instanceof THREE.Mesh && child.material === material
  );
}

describe('MaterialPrewarmProbe', () => {
  it('adds exactly one off-screen probe for the given material and removes it on dispose', () => {
    const scene = new THREE.Scene();
    const material = new THREE.MeshStandardMaterial({ color: 0x111111 });
    const probe = new MaterialPrewarmProbe(scene);

    probe.ensure(material);
    probe.ensure(material);
    expect(probesUsing(scene, material).length).toBe(1);

    const [mesh] = probesUsing(scene, material);
    // Off-frustum so the probe never draws, and never re-evaluated once recorded.
    expect(mesh.position.y).toBe(-1000);
    expect(mesh.frustumCulled).toBe(false);
    expect(mesh.matrixAutoUpdate).toBe(false);

    probe.dispose();
    expect(probesUsing(scene, material).length).toBe(0);
    // Idempotent: a second dispose must not throw.
    expect(() => probe.dispose()).not.toThrow();
  });

  it('keeps VehicleManager.prewarm() idempotent and released by clear()', () => {
    const scene = new THREE.Scene();
    const resources = new ResourceManager();
    const audio = new AudioManager(resources, AudioSettingsSchema.parse({ muted: true }));
    const vfx = new VFXPool(scene, resources);
    const vehicles = new VehicleManager(scene, resources, vfx, audio);
    // The composition root owns the probe; this mirrors the production wiring.
    vehicles.setPrewarmProbe(new MaterialPrewarmProbe(scene));

    const first = vehicles.prewarm();
    const second = vehicles.prewarm();

    expect(first).toBe(getOrCreateSharedCharredMaterial());
    expect(second).toBe(first);
    expect(probesUsing(scene, first).length).toBe(1);

    vehicles.clear();
    expect(probesUsing(scene, first).length).toBe(0);
  });
});
