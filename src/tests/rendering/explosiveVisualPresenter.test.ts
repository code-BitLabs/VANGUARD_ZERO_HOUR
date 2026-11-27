import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { AirCombatManager } from '@/src/gameplay/vehicles/AirCombatManager';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import { ExplosiveCallbacks, ExplosiveManager } from '@/src/gameplay/combat/ExplosiveManager';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { ExplosiveVisualPresenter } from '@/src/rendering/ExplosiveVisualPresenter';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { AudioSettingsSchema } from '@/src/schemas/settings.schema';
import { DestructionSystem } from '@/src/world/DestructionSystem';

const PREVIEW_NAME = 'explosive_c4_preview';
const CHARGE_NAME = 'explosive_c4_charge';

function makeCallbacks(): ExplosiveCallbacks {
  return {
    onEnemyKilled: () => {},
    onAirKilled: () => {},
    onConvoyDestroyed: () => {},
    onDestructibleDestroyed: () => {},
    onAlert: () => {},
  };
}

function requireMesh(scene: THREE.Scene, name: string): THREE.Mesh {
  const found = scene.getObjectByName(name);
  if (!(found instanceof THREE.Mesh)) throw new Error(`expected mesh "${name}" in scene`);
  return found;
}

function requireGroup(scene: THREE.Scene, name: string): THREE.Group {
  const found = scene.getObjectByName(name);
  if (!(found instanceof THREE.Group)) throw new Error(`expected group "${name}" in scene`);
  return found;
}

interface Rig {
  scene: THREE.Scene;
  resources: ResourceManager;
  collision: CollisionWorld;
  camera: THREE.PerspectiveCamera;
  player: PlayerController;
  enemies: EnemyManager;
  vehicles: VehicleManager;
  airCombat: AirCombatManager;
  destruction: DestructionSystem;
  explosives: ExplosiveManager;
}

/** Minimal but real stack: the detonation path touches every one of these collaborators. */
function makeRig(withPresenter: boolean): Rig {
  const scene = new THREE.Scene();
  const resources = new ResourceManager();
  const audio = new AudioManager(resources, AudioSettingsSchema.parse({ muted: true }));
  const vfx = new VFXPool(scene, resources);
  const telemetry = new CombatTelemetryRecorder();
  const coordinator = new CombatEngagementCoordinator(telemetry);
  const collision = new CollisionWorld();
  const projectiles = new ProjectileManager(scene, resources, vfx, audio, telemetry);
  const player = new PlayerController(audio);
  player.spawn(0, 1.7, 0, 0);
  const enemies = new EnemyManager(
    scene,
    resources,
    vfx,
    audio,
    projectiles,
    coordinator,
    undefined,
    telemetry
  );
  const vehicles = new VehicleManager(scene, resources, vfx, audio, coordinator, undefined, telemetry);
  const airCombat = new AirCombatManager(scene, resources, vfx, audio, coordinator, undefined, telemetry);
  const destruction = new DestructionSystem(collision.physicsWorld, vfx, audio);
  const explosives = new ExplosiveManager(vfx, audio, projectiles, telemetry);
  if (withPresenter) {
    explosives.setVisualPresenter(new ExplosiveVisualPresenter(scene, resources));
  }

  collision.addStaticBox({
    id: 'c4_test_wall',
    minX: -6,
    minY: 0,
    minZ: -3,
    maxX: 6,
    maxY: 5,
    maxZ: -2,
    layer: COLLISION_LAYER.WORLD,
  });

  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 300);
  camera.position.set(0, 1.7, 0);
  camera.lookAt(0, 1.7, -2);
  camera.updateMatrixWorld();

  return {
    scene,
    resources,
    collision,
    camera,
    player,
    enemies,
    vehicles,
    airCombat,
    destruction,
    explosives,
  };
}

function tick(rig: Rig, steps: number): void {
  for (let i = 0; i < steps; i++) {
    rig.explosives.update(
      1 / 60,
      rig.player,
      rig.camera,
      rig.collision,
      rig.enemies,
      rig.vehicles,
      rig.airCombat,
      rig.destruction,
      false,
      false,
      makeCallbacks()
    );
  }
}

describe('ExplosiveVisualPresenter seam', () => {
  let rig: Rig;

  beforeEach(() => {
    rig = makeRig(true);
  });

  it('shows the wireframe preview on the aimed surface and hides it when the aim has no hit', () => {
    const { scene, collision, camera, explosives } = rig;
    const preview = requireMesh(scene, PREVIEW_NAME);
    expect(preview.visible).toBe(false);

    explosives.setC4Priming(true);
    explosives.updatePreview(camera, collision, false);

    expect(explosives.isPreviewVisible()).toBe(true);
    expect(preview.visible).toBe(true);
    // Hit point (-1.92 after the 0.08 surface offset) + orientation from the +Z face normal.
    expect(preview.position.z).toBeCloseTo(-1.92, 3);
    const localUp = new THREE.Vector3(0, 1, 0).applyQuaternion(preview.quaternion);
    expect(localUp.z).toBeCloseTo(1, 5);

    // Aim at empty sky: no hit, no preview.
    camera.position.set(0, 40, 40);
    camera.lookAt(0, 60, 60);
    camera.updateMatrixWorld();
    explosives.updatePreview(camera, collision, false);
    expect(explosives.isPreviewVisible()).toBe(false);
    expect(preview.visible).toBe(false);
  });

  it('adds a planted C4 visual on placement and removes it on detonation', () => {
    const { scene, collision, camera, vehicles, explosives } = rig;
    explosives.setC4Priming(true);
    explosives.updatePreview(camera, collision, false);

    expect(explosives.handleC4Action(camera, collision, vehicles, 'mission:1', true)).toBe('placed');
    expect(explosives.getActiveC4Count()).toBe(1);

    const charge = requireGroup(scene, CHARGE_NAME);
    expect(charge.position.z).toBeCloseTo(-1.92, 3);
    expect(charge.children.length).toBe(2);

    explosives.detonateAllC4();
    tick(rig, 90);

    expect(explosives.getActiveC4Count()).toBe(0);
    // The 0.35s arming delay has elapsed, so the blast resolved and the charge left the scene.
    expect(explosives.getTelemetrySummary().c4Detonations).toBe(1);
    expect(scene.getObjectByName(CHARGE_NAME)).toBeUndefined();
  });

  it('plants and detonates C4 with no presenter attached (headless path)', () => {
    const headless = makeRig(false);
    headless.explosives.setC4Priming(true);
    expect(() => headless.explosives.updatePreview(headless.camera, headless.collision, false)).not.toThrow();
    expect(headless.explosives.isPreviewVisible()).toBe(true);

    expect(
      headless.explosives.handleC4Action(
        headless.camera,
        headless.collision,
        headless.vehicles,
        'mission:1',
        true
      )
    ).toBe('placed');
    expect(headless.explosives.getActiveC4Count()).toBe(1);

    headless.explosives.detonateAllC4();
    expect(() => tick(headless, 90)).not.toThrow();
    expect(headless.explosives.getActiveC4Count()).toBe(0);
    expect(headless.explosives.getTelemetrySummary().c4Detonations).toBe(1);
  });
});
