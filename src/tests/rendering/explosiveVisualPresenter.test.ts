import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager, type ResourceScope } from '@/src/core/ResourceManager';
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
import type {
  ExplosiveSurfaceNormal,
  IExplosiveVisualPresenter,
} from '@/src/gameplay/contracts/ExplosiveVisualContracts';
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
  vfx: VFXPool;
  audio: AudioManager;
  collision: CollisionWorld;
  camera: THREE.PerspectiveCamera;
  player: PlayerController;
  enemies: EnemyManager;
  vehicles: VehicleManager;
  airCombat: AirCombatManager;
  destruction: DestructionSystem;
  explosives: ExplosiveManager;
}

/** Records only what the presentation seams are judged on; every other presenter call is a no-op. */
class RecordingPresenter implements IExplosiveVisualPresenter {
  public readonly nukeBlasts: {
    x: number;
    y: number;
    z: number;
    falloutRadiusMeters: number;
    reducedMotion: boolean;
  }[] = [];
  public readonly chargeDetonations: { x: number; y: number; z: number }[] = [];

  public showPreview(_x: number, _y: number, _z: number, _normal: ExplosiveSurfaceNormal): void {}
  public hidePreview(): void {}
  public addPlantedC4(
    _id: string,
    _x: number,
    _y: number,
    _z: number,
    _normal: ExplosiveSurfaceNormal,
    _scope: ResourceScope | null
  ): void {}
  public syncPlantedC4Transform(_id: string, _x: number, _y: number, _z: number, _yaw: number): void {}
  public setPlantedC4LedVisible(_id: string, _visible: boolean): void {}
  public removePlantedC4(_id: string): void {}
  public addStrikeMarker(
    _id: string,
    _x: number,
    _y: number,
    _z: number,
    _scope: ResourceScope | null
  ): void {}
  public pulseStrikeMarker(_id: string, _remainingSec: number): void {}
  public removeStrikeMarker(_id: string): void {}
  public spawnStrategicNukeBlast(
    x: number,
    y: number,
    z: number,
    falloutRadiusMeters: number,
    reducedMotion: boolean
  ): void {
    this.nukeBlasts.push({ x, y, z, falloutRadiusMeters, reducedMotion });
  }
  public spawnChargeDetonation(x: number, y: number, z: number): void {
    this.chargeDetonations.push({ x, y, z });
  }
  public dispose(): void {}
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
  const projectiles = new ProjectileManager(vfx, audio, telemetry);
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
  const explosives = new ExplosiveManager(audio, projectiles, telemetry);
  if (withPresenter) {
    explosives.setVisualPresenter(new ExplosiveVisualPresenter(scene, resources, vfx, audio));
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
    vfx,
    audio,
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

/** The fallout hazard radius the TRIDENT-X leaves behind, in metres. */
const NUKE_FALLOUT_RADIUS_METERS = 75;

/** Resolves a strategic blast at the origin through the same path a delivered nuke takes. */
function detonateStrategicNuke(rig: Rig, reducedMotion: boolean): void {
  rig.explosives.resolveExplosion(
    {
      explosiveId: 'strategic_nuclear_weapon',
      category: 'strategic_nuclear',
      x: 0,
      y: 1,
      z: 0,
      innerRadius: 35,
      radius: 95,
      damage: 2400,
      falloffExponent: 1.1,
      vehicleDamageMultiplier: 3,
      destructionPower: 10,
      fromPlayer: false,
      sourceUnitId: 'strategic_command',
      sourceSquadId: 'player',
      sourceDomain: 'air',
    },
    rig.player,
    rig.collision,
    rig.enemies,
    rig.vehicles,
    rig.airCombat,
    rig.destruction,
    reducedMotion,
    makeCallbacks()
  );
}

describe('Strategic nuke detonation presentation seam', () => {
  let rig: Rig;

  beforeEach(() => {
    rig = makeRig(true);
  });

  it('asks the presenter for exactly one blast, with the epicentre and the fallout radius', () => {
    const recorder = new RecordingPresenter();
    rig.explosives.setVisualPresenter(recorder);

    detonateStrategicNuke(rig, true);

    expect(recorder.nukeBlasts).toHaveLength(1);
    expect(recorder.nukeBlasts[0]).toEqual({
      x: 0,
      y: 1,
      z: 0,
      falloutRadiusMeters: NUKE_FALLOUT_RADIUS_METERS,
      reducedMotion: true,
    });
    // The manager still owns the hazard zone itself; only the effect crossed the seam.
    expect(rig.explosives.getTelemetrySummary().falloutActive).toBe(true);
  });

  it('spawns the real nuke VFX and the detonation cue once through the real presenter', () => {
    const vfxSpy = vi.spyOn(rig.vfx, 'spawnStrategicNukeVfx');
    const playSpy = vi.spyOn(rig.audio, 'play2D');

    detonateStrategicNuke(rig, false);

    expect(vfxSpy).toHaveBeenCalledTimes(1);
    expect(vfxSpy).toHaveBeenCalledWith(0, 1, 0, false, NUKE_FALLOUT_RADIUS_METERS);
    const detonationCues = playSpy.mock.calls.filter(([soundId]) => soundId === 'nuke_detonation');
    expect(detonationCues).toHaveLength(1);
  });

  it('detonates with no presenter attached: no throw, and the blast damage still lands', () => {
    const headless = makeRig(false);
    const vitalsBefore = headless.player.health + headless.player.armor;

    expect(() => detonateStrategicNuke(headless, false)).not.toThrow();

    expect(headless.player.health + headless.player.armor).toBeLessThan(vitalsBefore);
    expect(headless.explosives.getTelemetrySummary().falloutActive).toBe(true);
  });
});

/** Placed-charge blast scale and cue parameters, asserted against the presenter's constants. */
const CHARGE_DETONATION_SCALE = 1.8;
const CHARGE_CUE_MAX_DISTANCE = 9;
const CHARGE_CUE_VOLUME = 0.95;

/** Plants one C4 through the real aimed-placement path. */
function plantCharge(rig: Rig): void {
  rig.explosives.setC4Priming(true);
  rig.explosives.updatePreview(rig.camera, rig.collision, false);
  expect(
    rig.explosives.handleC4Action(rig.camera, rig.collision, rig.vehicles, 'mission:1', true)
  ).toBe('placed');
}

/** World position of the planted charge's visual; only meaningful with a presenter attached. */
function plantedChargePosition(rig: Rig): THREE.Vector3 {
  return requireGroup(rig.scene, CHARGE_NAME).position.clone();
}

describe('Placed C4 detonation presentation seam', () => {
  it('asks the presenter for exactly one charge detonation, at the charge position', () => {
    const rig = makeRig(true);
    plantCharge(rig);
    const chargePos = plantedChargePosition(rig);

    const recorder = new RecordingPresenter();
    rig.explosives.setVisualPresenter(recorder);

    rig.explosives.detonateAllC4();
    tick(rig, 90);

    expect(recorder.chargeDetonations).toHaveLength(1);
    expect(recorder.chargeDetonations[0].x).toBeCloseTo(chargePos.x, 6);
    expect(recorder.chargeDetonations[0].y).toBeCloseTo(chargePos.y, 6);
    expect(recorder.chargeDetonations[0].z).toBeCloseTo(chargePos.z, 6);
    // Gameplay still owns the charge accounting and the detonation itself.
    expect(rig.explosives.getActiveC4Count()).toBe(0);
    expect(rig.explosives.getTelemetrySummary().c4Detonations).toBe(1);
  });

  it('plays the blast effect and the spatial cue once through the real presenter', () => {
    const rig = makeRig(true);
    plantCharge(rig);
    const chargePos = plantedChargePosition(rig);
    const vfxSpy = vi.spyOn(rig.vfx, 'spawnExplosion');
    const cueSpy = vi.spyOn(rig.audio, 'playSpatial');

    rig.explosives.detonateAllC4();
    tick(rig, 90);

    expect(vfxSpy).toHaveBeenCalledTimes(1);
    expect(vfxSpy).toHaveBeenCalledWith(
      chargePos.x,
      chargePos.y,
      chargePos.z,
      CHARGE_DETONATION_SCALE
    );
    const detonationCues = cueSpy.mock.calls.filter(([soundId]) => soundId === 'explosion');
    expect(detonationCues).toHaveLength(1);
    expect(detonationCues[0]).toEqual([
      'explosion',
      chargePos.x,
      chargePos.y,
      chargePos.z,
      CHARGE_CUE_MAX_DISTANCE,
      CHARGE_CUE_VOLUME,
    ]);
  });

  it('detonates with no presenter attached: no throw, and the charge damage still resolves', () => {
    const headless = makeRig(false);
    plantCharge(headless);
    const vfxSpy = vi.spyOn(headless.vfx, 'spawnExplosion');
    const vitalsBefore = headless.player.health + headless.player.armor;

    headless.explosives.detonateAllC4();
    expect(() => tick(headless, 90)).not.toThrow();

    expect(headless.player.health + headless.player.armor).toBeLessThan(vitalsBefore);
    expect(headless.explosives.getTelemetrySummary().c4Detonations).toBe(1);
    // Headless means no presentation at all: the manager no longer fires the effect itself.
    expect(vfxSpy).not.toHaveBeenCalled();
  });
});
