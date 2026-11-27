import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';
import { VFXPool } from '@/src/effects/VFXPool';
import { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import { AirCombatManager } from '@/src/gameplay/vehicles/AirCombatManager';
import { ExplosiveCallbacks, ExplosiveManager } from '@/src/gameplay/combat/ExplosiveManager';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { FriendlySquadManager } from '@/src/gameplay/squad/FriendlySquadManager';
import { wireSquadVisuals } from '@/src/tests/harnesses/wireSquadVisuals';
import { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { AudioSettingsSchema } from '@/src/schemas/settings.schema';
import { DestructionSystem } from '@/src/world/DestructionSystem';

function callbacks(): ExplosiveCallbacks {
  return {
    onEnemyKilled: () => {},
    onAirKilled: () => {},
    onConvoyDestroyed: () => {},
    onDestructibleDestroyed: () => {},
    onAlert: () => {},
  };
}

const idleInput = {
  isActionHeld: () => false,
  wasActionPressed: () => false,
  hasPendingLookDelta: () => false,
  consumeLookDelta: () => ({ yawDelta: 0, pitchDelta: 0 }),
  getMoveAxes: () => ({ forward: 0, right: 0 }),
  getVehicleControls: () => ({ gas: 0, brakeReverse: 0, steer: 0, handbrake: false }),
  consumeWheelDelta: () => 0,
  consumeQueuedWeaponSlot: () => null,
};

describe('Squad and vehicle contracts', () => {
  let scene: THREE.Scene;
  let resources: ResourceManager;
  let vfx: VFXPool;
  let audio: AudioManager;
  let telemetry: CombatTelemetryRecorder;
  let coordinator: CombatEngagementCoordinator;
  let collision: CollisionWorld;
  let player: PlayerController;
  let projectiles: ProjectileManager;
  let vehicles: VehicleManager;
  let ballistics: BallisticSolver;
  let destruction: DestructionSystem;
  let explosives: ExplosiveManager;
  let enemies: EnemyManager;
  let airCombat: AirCombatManager;

  beforeEach(() => {
    scene = new THREE.Scene();
    resources = new ResourceManager();
    vfx = new VFXPool(scene, resources);
    audio = new AudioManager(resources, AudioSettingsSchema.parse({ muted: true }));
    telemetry = new CombatTelemetryRecorder();
    coordinator = new CombatEngagementCoordinator(telemetry);
    collision = new CollisionWorld();
    player = new PlayerController(audio);
    player.spawn(0, 0, 0, 0);
    projectiles = new ProjectileManager(vfx, audio, telemetry);
    ballistics = new BallisticSolver(vfx, telemetry);
    vehicles = new VehicleManager(
      scene,
      resources,
      vfx,
      audio,
      coordinator,
      ballistics,
      telemetry
    );
    enemies = new EnemyManager(
      scene,
      resources,
      vfx,
      audio,
      projectiles,
      coordinator,
      undefined,
      telemetry
    );
    airCombat = new AirCombatManager(
      scene,
      resources,
      vfx,
      audio,
      coordinator,
      undefined,
      telemetry
    );
    destruction = new DestructionSystem(collision.physicsWorld, vfx, audio);
    explosives = new ExplosiveManager(vfx, audio, projectiles, telemetry);
  });

  it('ticks hostile turret cooldown once per simulation step', () => {
    player.spawn(0, 0, -25, 0);
    vehicles.spawnVehicle(
      'enemy_technical',
      { x: 0, y: 0, z: 0 },
      0,
      true,
      false,
      collision,
      'mission:1'
    );
    const hostile = vehicles.getVehicles()[0];
    hostile.initialGraceTimerSec = 0;
    hostile.state = 'ENGAGING';
    hostile.turretFireCooldown = 1.0;

    vehicles.update(
      0.1,
      idleInput as never,
      player,
      new THREE.PerspectiveCamera(78, 16 / 9, 0.1, 300),
      collision,
      [],
      () => {},
      () => {},
      78,
      false
    );

    expect(hostile.turretFireCooldown).toBeCloseTo(0.9, 5);
  });

  it('removes vehicle colliders when the world is cleared', () => {
    vehicles.spawnVehicle(
      'military_jeep',
      { x: 0, y: 0, z: 0 },
      0,
      false,
      false,
      collision,
      'mission:1'
    );
    const jeep = vehicles.getVehicles()[0];
    expect(collision.getStaticCollider(jeep.collider.id)).toBeDefined();

    vehicles.clear();

    expect(vehicles.getVehicles()).toHaveLength(0);
    expect(collision.getStaticCollider(jeep.collider.id)).toBeUndefined();
  });

  it('clears the player vehicle shield when the occupied vehicle dies without an operator argument', () => {
    vehicles.spawnVehicle(
      'military_jeep',
      { x: 0, y: 0, z: 0 },
      0,
      false,
      false,
      collision,
      'mission:1'
    );
    const jeep = vehicles.getVehicles()[0];
    vehicles.togglePlayerVehicle(player, collision);
    expect(player.isOccupyingVehicle()).toBe(true);

    vehicles.damageVehicle(jeep, 10_000);
    expect(jeep.alive).toBe(false);
    expect(player.isOccupyingVehicle()).toBe(false);

    const before = player.health + player.armor;
    player.applyDamage(20, 0, 0, true);
    expect(player.health + player.armor).toBeLessThan(before);
  });

  it('damages an occupied vehicle only once per radial blast', () => {
    vehicles.spawnVehicle(
      'military_jeep',
      { x: 0, y: 0, z: 0 },
      0,
      false,
      false,
      collision,
      'mission:1'
    );
    const jeep = vehicles.getVehicles()[0];
    const hullBefore = jeep.health;

    explosives.resolveExplosion(
      {
        explosiveId: 'grenade_shell',
        category: 'grenade',
        x: 0,
        y: 1,
        z: 0,
        innerRadius: 2,
        radius: 8,
        damage: 50,
        falloffExponent: 1.2,
        vehicleDamageMultiplier: 1,
        destructionPower: 1,
        fromPlayer: false,
        sourceUnitId: 'enemy_1',
        sourceSquadId: 'sq_1',
        sourceDomain: 'ground',
      },
      player,
      collision,
      enemies,
      vehicles,
      airCombat,
      destruction,
      true,
      callbacks()
    );

    const lost = hullBefore - jeep.health;
    expect(lost).toBeGreaterThan(0);
    expect(lost).toBeLessThanOrEqual(50 * 1.05);
  });

  it('detaches the squad root from the scene when reset runs before dispose', () => {
    const squad = new FriendlySquadManager();
    wireSquadVisuals(squad);
    squad.initializeForMission({
      scene,
      resourceManager: resources,
      scope: 'mission:1',
      roster: createDefaultCoreRoster(),
      preferredSquadIds: ['vanguard_2', 'bulwark_3', 'lifeline_6'],
      spawnOrigin: { x: 0, y: 0, z: 0 },
      difficulty: 'normal',
    });
    expect(scene.getObjectByName('FriendlySquadRoot')).toBeDefined();

    squad.reset();
    squad.dispose(null);

    expect(scene.getObjectByName('FriendlySquadRoot')).toBeUndefined();
  });
});
