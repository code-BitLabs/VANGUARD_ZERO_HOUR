import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ResourceManager } from '@/src/core/ResourceManager';
import { PerceptionLaserPresenter } from '@/src/rendering/PerceptionLaserPresenter';
import type { PerceptionLaserSight } from '@/src/gameplay/contracts/PerceptionLaserContracts';

const SIGHT: PerceptionLaserSight = {
  startX: 1,
  startY: 2,
  startZ: 3,
  endX: 7,
  endY: 8,
  endZ: 9,
};

function findLaserLine(scene: THREE.Scene): THREE.Line | undefined {
  return scene.children.find((child): child is THREE.Line => child instanceof THREE.Line);
}

describe('PerceptionLaserPresenter', () => {
  it('allocates one hidden line in the world scene and registers it under the legacy keys', () => {
    const resources = new ResourceManager();
    const scene = new THREE.Scene();

    const presenter = new PerceptionLaserPresenter(scene, resources);
    presenter.update(null);

    const line = findLaserLine(scene);
    expect(line).toBeDefined();
    expect(line?.visible).toBe(false);
    expect(line?.frustumCulled).toBe(false);
    expect(line?.geometry.getAttribute('position').array).toHaveLength(6);

    // Pre-refactor registration keys: geometry and material are explicit ids, the scene-membership
    // entry is auto-numbered, and all three live in the shared scope.
    const snapshot = resources.getSnapshot();
    expect(snapshot.byCategory.geometry).toBe(1);
    expect(snapshot.byCategory.material).toBe(1);
    expect(snapshot.byCategory.object3d).toBe(1);
    expect(snapshot.sharedCount).toBe(3);

    resources.release('sniper_laser_geo');
    expect(resources.getSnapshot().byCategory.geometry).toBe(0);
    resources.release('sniper_laser_mat');
    expect(resources.getSnapshot().byCategory.material).toBe(0);

    resources.disposeAll();
    expect(findLaserLine(scene)).toBeUndefined();
  });

  it('positions the beam on the given endpoints and hides it again when the sight is null', () => {
    const resources = new ResourceManager();
    const scene = new THREE.Scene();
    const presenter = new PerceptionLaserPresenter(scene, resources);
    const line = findLaserLine(scene);
    if (!line) throw new Error('laser line missing from scene');

    presenter.update(SIGHT);
    const positions = line.geometry.getAttribute('position');
    expect(line.visible).toBe(true);
    expect([0, 1, 2, 3, 4, 5].map((i) => positions.getComponent(0, i))).toEqual([
      SIGHT.startX,
      SIGHT.startY,
      SIGHT.startZ,
      SIGHT.endX,
      SIGHT.endY,
      SIGHT.endZ,
    ]);

    presenter.update(null);
    expect(line.visible).toBe(false);

    resources.disposeAll();
  });
});
