import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { HealthPickupManager } from '@/src/gameplay/interactables/HealthPickupManager';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import type {
  HealthPickupRenderState,
  IHealthPickupPresenter,
} from '@/src/gameplay/contracts/HealthPickupContracts';
import { HealthPickupPresenter } from '@/src/rendering/HealthPickupPresenter';

/** Records the batches the manager pushes, copying each entry so buffer reuse cannot hide a bug. */
class RecordingPresenter implements IHealthPickupPresenter {
  public batches: HealthPickupRenderState[][] = [];
  public last: HealthPickupRenderState[] = [];
  public disposed = false;

  public sync(pickups: readonly HealthPickupRenderState[]): void {
    this.last = pickups.map((pickup) => ({ ...pickup }));
    this.batches.push(this.last);
  }

  public dispose(): void {
    this.disposed = true;
  }
}

interface Stack {
  readonly resources: ResourceManager;
  readonly vfx: VFXPool;
  readonly audio: AudioManager;
  readonly scene: THREE.Scene;
}

function buildStack(): Stack {
  const resources = new ResourceManager();
  const scene = new THREE.Scene();
  return {
    resources,
    vfx: new VFXPool(scene, resources),
    audio: new AudioManager(resources, {}),
    scene,
  };
}

function findHeartGroups(scene: THREE.Scene): THREE.Group[] {
  return scene.children.filter((child): child is THREE.Group => child instanceof THREE.Group);
}

describe('HealthPickupManager -> presenter handoff', () => {
  it('sends a render entry with the pickup kind, position and resource scope when a pickup spawns', () => {
    const { resources, vfx, audio } = buildStack();
    const manager = new HealthPickupManager(vfx, audio);
    const presenter = new RecordingPresenter();
    manager.setPresenter(presenter);

    manager.spawnPickup({ x: 4, y: 1.5, z: -6 }, 'station', 'mission:1');

    expect(presenter.last).toHaveLength(1);
    const entry = presenter.last[0];
    expect(entry.kind).toBe('heart');
    expect(entry.x).toBe(4);
    expect(entry.y).toBe(1.5);
    expect(entry.z).toBe(-6);
    expect(entry.resourceScope).toBe('mission:1');

    resources.disposeAll();
  });

  it('drops the visual when a pickup is collected and restores it when a new one spawns', () => {
    const { resources, vfx, audio } = buildStack();
    const manager = new HealthPickupManager(vfx, audio);
    const presenter = new RecordingPresenter();
    manager.setPresenter(presenter);
    const player = new PlayerController(audio);

    manager.spawnPickup({ x: 0, y: 0, z: 0 }, 'station', 'mission:1');
    expect(presenter.last).toHaveLength(1);

    player.spawn(0, 1.7, 0, 0);
    player.health = 40;
    manager.update(0.016, player, false);
    expect(manager.getActiveCount()).toBe(0);
    expect(presenter.last).toHaveLength(0);

    manager.spawnPickup({ x: 2, y: 0, z: 2 }, 'drop', 'mission:1');
    expect(presenter.last).toHaveLength(1);
    expect(presenter.last[0].x).toBe(2);

    resources.disposeAll();
  });

  it('runs spawn/collect/respawn with no presenter attached', () => {
    const { resources, vfx, audio } = buildStack();
    const manager = new HealthPickupManager(vfx, audio);
    const player = new PlayerController(audio);

    expect(() => manager.spawnPickup({ x: 0, y: 0, z: 0 }, 'station', 'mission:1')).not.toThrow();
    player.spawn(0, 1.7, 0, 0);
    player.health = 40;
    expect(() => manager.update(0.016, player, false)).not.toThrow();
    expect(manager.getActiveCount()).toBe(0);
    expect(() => manager.spawnPickup({ x: 1, y: 0, z: 1 }, 'drop', 'mission:1')).not.toThrow();
    expect(manager.getActiveCount()).toBe(1);
    expect(() => manager.clear()).not.toThrow();

    resources.disposeAll();
  });

  it('keeps the bob phase and spin in simulation state, not in the presenter', () => {
    const { resources, vfx, audio } = buildStack();
    const manager = new HealthPickupManager(vfx, audio);
    const presenter = new RecordingPresenter();
    manager.setPresenter(presenter);
    const player = new PlayerController(audio);

    manager.spawnPickup({ x: 0, y: 0, z: 0 }, 'station', 'mission:1');
    const before = presenter.last[0];
    player.spawn(40, 1.7, 40, 0);
    manager.update(0.5, player, false);
    const after = presenter.last[0];

    expect(after.bobPhase).toBeCloseTo(before.bobPhase + 0.5 * 2.8, 6);
    expect(after.spin).toBeCloseTo(before.spin + 0.5 * 1.65, 6);

    resources.disposeAll();
  });
});

describe('HealthPickupPresenter', () => {
  it('builds the heart group and registers the legacy geometry/material keys', () => {
    const resources = new ResourceManager();
    const scene = new THREE.Scene();
    const presenter = new HealthPickupPresenter(scene, resources);

    presenter.sync([
      { id: 'heart_pickup_1', kind: 'heart', resourceScope: 'mission:1', x: 1, y: 2, z: 3, bobPhase: 0, spin: 0 },
    ]);

    const groups = findHeartGroups(scene);
    expect(groups).toHaveLength(1);
    const group = groups[0];
    expect(group.position.x).toBe(1);
    expect(group.position.y).toBe(2);
    expect(group.position.z).toBe(3);
    // heartCore + base ring
    expect(group.children).toHaveLength(2);
    const heartCore = group.children[0];
    expect(heartCore.children).toHaveLength(5);

    const snapshot = resources.getSnapshot();
    expect(snapshot.byCategory.geometry).toBe(5);
    expect(snapshot.byCategory.material).toBe(3);
    expect(snapshot.byCategory.object3d).toBe(1);
    expect(snapshot.missionCount).toBe(9);

    resources.disposeAll();
  });

  it('applies the bob and spin from the render state and removes visuals that leave the batch', () => {
    const resources = new ResourceManager();
    const scene = new THREE.Scene();
    const presenter = new HealthPickupPresenter(scene, resources);

    presenter.sync([
      {
        id: 'heart_pickup_1',
        kind: 'heart',
        resourceScope: 'mission:1',
        x: 0,
        y: 0,
        z: 0,
        bobPhase: Math.PI / 2,
        spin: 1.25,
      },
    ]);

    const heartCore = findHeartGroups(scene)[0].children[0];
    expect(heartCore.position.y).toBeCloseTo(0.82 + 0.11, 6);
    expect(heartCore.rotation.y).toBeCloseTo(1.25, 6);

    // Collecting the last pickup hands the presenter an empty batch: the group leaves the scene and
    // its scene-membership entry is released.
    presenter.sync([]);
    expect(findHeartGroups(scene)).toHaveLength(0);
    expect(resources.getSnapshot().byCategory.object3d).toBe(0);

    resources.disposeAll();
  });

  it('releases every registered resource on dispose', () => {
    const resources = new ResourceManager();
    const scene = new THREE.Scene();
    const presenter = new HealthPickupPresenter(scene, resources);

    presenter.sync([
      { id: 'heart_pickup_1', kind: 'heart', resourceScope: 'mission:1', x: 0, y: 0, z: 0, bobPhase: 0, spin: 0 },
      { id: 'heart_pickup_2', kind: 'heart', resourceScope: 'mission:1', x: 3, y: 0, z: 3, bobPhase: 1, spin: 2 },
    ]);
    expect(resources.getSnapshot().byCategory.object3d).toBe(2);

    presenter.dispose();

    const snapshot = resources.getSnapshot();
    expect(snapshot.byCategory.geometry).toBe(0);
    expect(snapshot.byCategory.material).toBe(0);
    expect(snapshot.byCategory.object3d).toBe(0);
    expect(findHeartGroups(scene)).toHaveLength(0);

    // Idempotent: a second dispose must not throw or underflow ref counts.
    expect(() => presenter.dispose()).not.toThrow();

    resources.disposeAll();
  });
});
