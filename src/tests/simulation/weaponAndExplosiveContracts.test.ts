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
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { WeaponViewPresenter } from '@/src/rendering/viewmodels/WeaponViewPresenter';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { AudioSettingsSchema } from '@/src/schemas/settings.schema';
import { DestructionSystem, createDestructibleCollider } from '@/src/world/DestructionSystem';

function makeCallbacks(): ExplosiveCallbacks {
  return {
    onEnemyKilled: () => {},
    onAirKilled: () => {},
    onConvoyDestroyed: () => {},
    onDestructibleDestroyed: () => {},
    onAlert: () => {},
  };
}

describe('Weapon and explosive contracts', () => {
  let scene: THREE.Scene;
  let resources: ResourceManager;
  let vfx: VFXPool;
  let audio: AudioManager;
  let telemetry: CombatTelemetryRecorder;
  let coordinator: CombatEngagementCoordinator;
  let collision: CollisionWorld;
  let projectiles: ProjectileManager;
  let player: PlayerController;
  let enemies: EnemyManager;
  let vehicles: VehicleManager;
  let airCombat: AirCombatManager;
  let destruction: DestructionSystem;
  let explosives: ExplosiveManager;
  let camera: THREE.PerspectiveCamera;

  beforeEach(() => {
    scene = new THREE.Scene();
    resources = new ResourceManager();
    vfx = new VFXPool(scene, resources);
    audio = new AudioManager(resources, AudioSettingsSchema.parse({ muted: true }));
    telemetry = new CombatTelemetryRecorder();
    coordinator = new CombatEngagementCoordinator(telemetry);
    collision = new CollisionWorld();
    projectiles = new ProjectileManager(scene, resources, vfx, audio, telemetry);
    player = new PlayerController(audio);
    player.spawn(0, 0, 0, 0);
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
    vehicles = new VehicleManager(
      scene,
      resources,
      vfx,
      audio,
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
    explosives = new ExplosiveManager(scene, resources, vfx, audio, projectiles, telemetry);
    camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 300);
    camera.position.set(0, 1.6, 0);
    camera.lookAt(0, 1.6, -2);
    camera.updateMatrixWorld();
  });

  it('turns the muzzle flash off when the presenter is asked for zero intensity', () => {
    const presenter = new WeaponViewPresenter(new THREE.Scene());
    presenter.init(['assault_rifle']);

    presenter.triggerMuzzleFlash('assault_rifle', 1);
    expect(presenter.getRig('assault_rifle')?.muzzleFlash.visible).toBe(true);

    presenter.triggerMuzzleFlash('assault_rifle', 0);
    const rig = presenter.getRig('assault_rifle');
    expect(rig?.muzzleFlash.visible).toBe(false);
    expect(presenter['viewModelMuzzleLight'].intensity).toBe(0);
    presenter.dispose();
  });

  it('blocks direct fire while dead or vaulting and allows it from a ready operator', () => {
    const weapons = new WeaponSystem(undefined, audio, vfx, projectiles);
    weapons.resetLoadout('assault_rifle');
    const fire = () =>
      weapons.fireOnce(player, camera, collision, [], () => {});

    player.alive = false;
    expect(fire()).toBe(false);

    player.alive = true;
    player.isVaulting = true;
    expect(fire()).toBe(false);

    player.isVaulting = false;
    expect(fire()).toBe(true);
    expect(weapons.shotsFired).toBeGreaterThan(0);
  });

  it('lets a cascade blast damage an enemy already grazed by the root blast', () => {
    player.spawn(50, 0, 50, 0);
    destruction.register({
      id: 'cascade_barrel',
      kind: 'fuel_tank',
      isObjectiveTarget: false,
      position: new THREE.Vector3(0, 0, -3),
      health: 10,
      maxHealth: 10,
      state: 'INTACT',
      blastRadius: 9,
      blastDamage: 500,
      meshGroup: new THREE.Group(),
      collider: createDestructibleCollider('cascade_barrel', 0, 0, -3, 1, 1.6, 1),
    });
    enemies.spawnWave('infantry', 1, { x: 0, y: 0, z: 0 }, 0.01, collision, 'mission:test', 'sq_1');
    const enemy = enemies.getUnits()[0];
    const healthBefore = enemy.health;

    explosives.resolveExplosion(
      {
        explosiveId: 'grenade_shell',
        category: 'grenade',
        x: 0,
        y: 1,
        z: -8,
        innerRadius: 2,
        radius: 10,
        damage: 20,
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
      makeCallbacks()
    );

    expect(destruction.getById('cascade_barrel')?.state).toBe('DESTROYED');
    expect(enemy.alive).toBe(false);
    expect(healthBefore).toBeGreaterThan(0);
  });

  it('holds a remote C4 detonation until the charge finishes arming', () => {
    collision.addStaticBox({
      id: 'c4_wall',
      minX: -5,
      minY: 0,
      minZ: -3,
      maxX: 5,
      maxY: 6,
      maxZ: -2,
      layer: COLLISION_LAYER.WORLD,
    });
    explosives.resupplyC4(2);
    explosives.updatePreview(camera, collision, false);
    expect(explosives.handleC4Action(camera, collision, vehicles, 'mission:1', true)).toBe('placed');

    expect(explosives.detonateAllC4()).toBe(1);
    for (let i = 0; i < 6; i++) {
      explosives.update(1 / 60, player, camera, collision, enemies, vehicles, airCombat, destruction, false, false, makeCallbacks());
    }
    expect(explosives.getTelemetrySummary().c4Detonations).toBe(0);

    for (let i = 0; i < 30; i++) {
      explosives.update(1 / 60, player, camera, collision, enemies, vehicles, airCombat, destruction, false, false, makeCallbacks());
    }
    expect(explosives.getTelemetrySummary().c4Detonations).toBe(1);
  });

  it('applies fallout radiation to an occupied operator instead of the vehicle hull', () => {
    player.spawn(200, 0, 200, 0);
    explosives.resolveExplosion(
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
      player,
      collision,
      enemies,
      vehicles,
      airCombat,
      destruction,
      true,
      makeCallbacks()
    );
    expect(explosives.getTelemetrySummary().falloutActive).toBe(true);

    player.spawn(0, 0, 0, 0);
    vehicles.spawnVehicle('military_jeep', { x: 0, y: 0, z: 0 }, 0, false, false, collision, 'mission:1');
    vehicles.togglePlayerVehicle(player, collision);
    expect(player.isOccupyingVehicle()).toBe(true);
    const jeep = vehicles.getPlayerVehicle();
    const hullBefore = jeep?.health ?? 0;
    const vitalsBefore = player.health + player.armor;

    for (let i = 0; i < 45; i++) {
      explosives.update(1 / 60, player, camera, collision, enemies, vehicles, airCombat, destruction, true, true, makeCallbacks());
    }

    expect(player.health + player.armor).toBeLessThan(vitalsBefore);
    expect(jeep?.health ?? 0).toBe(hullBefore);
  });
});
