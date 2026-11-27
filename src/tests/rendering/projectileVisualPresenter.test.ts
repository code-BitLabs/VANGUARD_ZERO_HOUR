import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import {
  PROJECTILE_POOL_CAPACITY,
  type ProjectileKind,
} from '@/src/gameplay/contracts/ProjectileContracts';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { ProjectileVisualPresenter } from '@/src/rendering/ProjectileVisualPresenter';

interface Stack {
  readonly resources: ResourceManager;
  readonly scene: THREE.Scene;
  readonly vfx: VFXPool;
  readonly audio: AudioManager;
  readonly collision: CollisionWorld;
  readonly presenter: ProjectileVisualPresenter;
}

/** Presenter-only stack: no VFXPool, so the resource counts are the presenter's alone. */
function buildBareStack(): { resources: ResourceManager; scene: THREE.Scene; presenter: ProjectileVisualPresenter } {
  const resources = new ResourceManager();
  const scene = new THREE.Scene();
  return { resources, scene, presenter: new ProjectileVisualPresenter(scene, resources) };
}

function buildStack(): Stack {
  const resources = new ResourceManager();
  const scene = new THREE.Scene();
  return {
    resources,
    scene,
    vfx: new VFXPool(scene, resources),
    audio: new AudioManager(resources, {}),
    collision: new CollisionWorld(),
    presenter: new ProjectileVisualPresenter(scene, resources),
  };
}

/** The root the old in-manager construction used; the key is part of the migration contract. */
function projectileRoot(scene: THREE.Scene): THREE.Group {
  const root = scene.getObjectByName('projectile_pool_root');
  if (!(root instanceof THREE.Group)) {
    throw new Error('projectile_pool_root is missing from the scene');
  }
  return root;
}

function drawnMeshes(scene: THREE.Scene): THREE.Mesh[] {
  return projectileRoot(scene).children.filter(
    (child): child is THREE.Mesh => child instanceof THREE.Mesh && child.visible
  );
}

const ORIGIN = new THREE.Vector3(0, 1, 0);
const FORWARD = new THREE.Vector3(0, 0, -1);

const ALL_KINDS: ProjectileKind[] = [
  'rocket',
  'guided_missile',
  'grenade_shell',
  'hand_grenade',
  'enemy_rocket',
  'enemy_grenade',
  'standard_aerial_bomb',
  'heavy_explosive_bomb',
  'precision_guided_bomb',
  'cluster_munition_bomb',
  'cluster_submunition',
  'strategic_nuclear_weapon',
];

function spawnKind(manager: ProjectileManager, kind: ProjectileKind): string {
  return manager.spawn({ kind, fromPlayer: true, origin: ORIGIN, direction: FORWARD });
}

describe('ProjectileVisualPresenter', () => {
  it('builds one shared geometry/material pair per visual archetype and keeps the legacy resource keys', () => {
    const { scene, resources, presenter } = buildBareStack();

    presenter.create('g1', 'hand_grenade');
    presenter.create('g2', 'enemy_grenade');
    const grenades = drawnMeshes(scene);
    expect(grenades).toHaveLength(2);
    // Both thrown grenades share one body and one skin.
    expect(grenades[0].geometry).toBe(grenades[1].geometry);
    expect(grenades[0].material).toBe(grenades[1].material);

    // A grenade shell is the same body launched from a launcher: same geometry, rocket skin.
    presenter.create('s1', 'grenade_shell');
    const shell = drawnMeshes(scene)[2];
    expect(shell.geometry).toBe(grenades[0].geometry);
    expect(shell.material).not.toBe(grenades[0].material);

    presenter.create('b1', 'standard_aerial_bomb');
    presenter.create('b2', 'cluster_munition_bomb');
    const bombs = drawnMeshes(scene).slice(3);
    expect(bombs[0].geometry).toBe(bombs[1].geometry);
    expect(bombs[0].material).not.toBe(shell.material);

    presenter.create('n1', 'strategic_nuclear_weapon');
    const nuke = drawnMeshes(scene)[5];
    expect(nuke.geometry).not.toBe(bombs[0].geometry);
    expect(nuke.material).not.toBe(bombs[0].material);

    // Same eight registrations the manager used to own, still in the shared scope.
    const snapshot = resources.getSnapshot();
    expect(snapshot.byCategory.geometry).toBe(4);
    expect(snapshot.byCategory.material).toBe(4);
    expect(snapshot.sharedCount).toBe(8);

    resources.disposeAll();
  });

  it('hides a released visual and rebinds the same mesh to the new kind when its slot rotates back in', () => {
    const { scene, resources, presenter } = buildStack();

    presenter.create('first', 'hand_grenade');
    const grenadeMesh = drawnMeshes(scene)[0];
    const grenadeGeometry = grenadeMesh.geometry;
    const grenadeMaterial = grenadeMesh.material;

    presenter.release('first');
    expect(grenadeMesh.visible).toBe(false);
    expect(presenter.getActiveVisualCount()).toBe(0);

    // Rotate the slot cursor all the way around so the next create lands on the grenade's slot again.
    for (let i = 0; i < PROJECTILE_POOL_CAPACITY - 1; i++) {
      presenter.create(`rotation_${i}`, 'rocket');
    }
    presenter.create('wrap', 'standard_aerial_bomb');

    // Same mesh object, different kind: nothing of the grenade may survive the reuse.
    expect(grenadeMesh.visible).toBe(true);
    expect(grenadeMesh.geometry).not.toBe(grenadeGeometry);
    expect(grenadeMesh.material).not.toBe(grenadeMaterial);

    presenter.release('wrap');
    expect(grenadeMesh.visible).toBe(false);

    resources.disposeAll();
  });

  it('applies the pose and visibility it is handed, and drops unknown ids', () => {
    const { scene, resources, presenter } = buildStack();

    presenter.create('p1', 'rocket');
    const mesh = drawnMeshes(scene)[0];
    mesh.position.set(1, 2, 3);
    presenter.updatePose('p1', 4, 5, 6, 0, 0, 0, 1, true);
    expect(mesh.position.toArray()).toEqual([4, 5, 6]);
    expect(mesh.quaternion.toArray()).toEqual([0, 0, 0, 1]);

    presenter.updatePose('p1', 7, 8, 9, 0, 0, 0, 1, false);
    expect(mesh.position.toArray()).toEqual([7, 8, 9]);
    expect(mesh.visible).toBe(false);

    // A released id is never resurrected by a late pose update.
    presenter.release('p1');
    expect(() => presenter.updatePose('p1', 0, 0, 0, 0, 0, 0, 1, true)).not.toThrow();
    expect(mesh.visible).toBe(false);

    resources.disposeAll();
  });

  it('releases every resource and leaves the scene on dispose, idempotently', () => {
    const { scene, resources, presenter } = buildBareStack();
    presenter.create('p1', 'rocket');
    expect(projectileRoot(scene).children).toHaveLength(PROJECTILE_POOL_CAPACITY);

    presenter.dispose();

    const snapshot = resources.getSnapshot();
    expect(snapshot.byCategory.geometry).toBe(0);
    expect(snapshot.byCategory.material).toBe(0);
    expect(snapshot.sharedCount).toBe(0);
    expect(scene.getObjectByName('projectile_pool_root')).toBeUndefined();

    expect(() => presenter.dispose()).not.toThrow();
    // Dispose closes the presenter: late calls must not add meshes back to a detached root.
    presenter.create('late', 'rocket');
    expect(scene.getObjectByName('projectile_pool_root')).toBeUndefined();

    resources.disposeAll();
  });
});

describe('ProjectileManager -> visual presenter handoff', () => {
  it('draws one mesh per live projectile and hides it again on release', () => {
    const { scene, resources, vfx, audio, presenter } = buildStack();
    const manager = new ProjectileManager(vfx, audio);
    manager.setPresenter(presenter);

    spawnKind(manager, 'rocket');
    spawnKind(manager, 'hand_grenade');
    expect(drawnMeshes(scene)).toHaveLength(2);
    expect(presenter.getActiveVisualCount()).toBe(manager.getActiveCount());

    manager.resetAll();
    expect(drawnMeshes(scene)).toHaveLength(0);
    expect(presenter.getActiveVisualCount()).toBe(0);

    resources.disposeAll();
  });

  it('cannot show the previous kind after the fixed pool is recycled', () => {
    const { scene, resources, vfx, audio, presenter } = buildStack();
    const manager = new ProjectileManager(vfx, audio);
    manager.setPresenter(presenter);

    spawnKind(manager, 'hand_grenade');
    const grenadeMesh = drawnMeshes(scene)[0];
    const grenadeGeometry = grenadeMesh.geometry;
    const grenadeMaterial = grenadeMesh.material;

    manager.resetAll();
    // Fill every slot with a different archetype so the grenade's slot is reused by a rocket.
    for (let i = 0; i < PROJECTILE_POOL_CAPACITY; i++) {
      spawnKind(manager, 'rocket');
    }

    const rockets = drawnMeshes(scene);
    expect(rockets).toHaveLength(PROJECTILE_POOL_CAPACITY);
    for (const mesh of rockets) {
      expect(mesh.geometry).not.toBe(grenadeGeometry);
      expect(mesh.material).not.toBe(grenadeMaterial);
    }

    resources.disposeAll();
  });

  it('follows the simulated position and aims the mesh along the velocity', () => {
    const { scene, resources, vfx, audio, collision, presenter } = buildStack();
    const manager = new ProjectileManager(vfx, audio);
    manager.setPresenter(presenter);

    spawnKind(manager, 'rocket');
    const mesh = drawnMeshes(scene)[0];
    expect(mesh.position.toArray()).toEqual([0, 1, 0]);

    manager.update(0.05, collision, () => {}, []);

    const row = manager.getPhysicsInspectorRows()[0];
    expect(mesh.position.x).toBeCloseTo(row.x, 1);
    expect(mesh.position.y).toBeCloseTo(row.y, 1);
    expect(mesh.position.z).toBeCloseTo(row.z, 1);
    // It flew along -Z, so the mesh moved away from the launch point.
    expect(mesh.position.z).toBeLessThan(-0.5);

    const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion);
    expect(forward.z).toBeLessThan(-0.99);
    expect(forward.x).toBeCloseTo(0, 3);

    resources.disposeAll();
  });

  it('flies and detonates with no presenter attached', () => {
    const { resources, vfx, audio, collision } = buildStack();
    const manager = new ProjectileManager(vfx, audio);
    const explosions: Array<{ x: number; y: number; z: number }> = [];

    spawnKind(manager, 'rocket');
    manager.update(0.05, collision, (ev) => explosions.push({ x: ev.x, y: ev.y, z: ev.z }), []);
    expect(manager.getActiveCount()).toBe(1);
    // It moved: a headless simulation still integrates ballistics.
    expect(manager.getPhysicsInspectorRows()[0].z).toBeLessThan(-0.5);

    // A proximity target three metres ahead detonates the rocket on the headless path.
    const target = { position: new THREE.Vector3(0, 1, -3), radius: 1.5 };
    for (let i = 0; i < 40 && explosions.length === 0; i++) {
      manager.update(0.05, collision, (ev) => explosions.push({ x: ev.x, y: ev.y, z: ev.z }), [
        target,
      ]);
    }
    expect(explosions).toHaveLength(1);
    expect(explosions[0].z).toBeLessThan(-1);
    expect(manager.getActiveCount()).toBe(0);

    resources.disposeAll();
  });

  it('keeps the visual pool bounded across repeated spawn/release cycles', () => {
    const { scene, resources, vfx, audio, presenter } = buildStack();
    const manager = new ProjectileManager(vfx, audio);
    manager.setPresenter(presenter);

    for (let i = 0; i < 500; i++) {
      spawnKind(manager, ALL_KINDS[i % ALL_KINDS.length]);
      if (i % 7 === 6) manager.resetAll();
      if (i % 50 === 0) {
        expect(presenter.getActiveVisualCount()).toBe(manager.getActiveCount());
      }
    }

    // 500 acquisitions against a fixed pool must not have grown any structure.
    expect(projectileRoot(scene).children).toHaveLength(PROJECTILE_POOL_CAPACITY);

    manager.resetAll();
    expect(drawnMeshes(scene)).toHaveLength(0);
    expect(presenter.getActiveVisualCount()).toBe(0);

    resources.disposeAll();
  });
});
