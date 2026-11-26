import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { InputManager } from '@/src/engine/input/InputManager';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { AirCombatManager } from '@/src/gameplay/vehicles/AirCombatManager';
import { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { SettingsBundleSchema } from '@/src/schemas/settings.schema';

type LockCandidate = { id: string; alive: boolean; position: THREE.Vector3; label: string };

describe('Player vehicle turret trigger and guided-missile lock identity', () => {
  it('fires the player-driven roof turret after its spawn cooldown elapses', () => {
    const rm = new ResourceManager();
    const scene = new THREE.Scene();
    const audio = new AudioManager(rm, SettingsBundleSchema.parse({}).audio);
    const vfx = new VFXPool(scene, rm);
    const vm = new VehicleManager(scene, rm, vfx, audio);
    const collision = new CollisionWorld();
    const input = new InputManager(rm, SettingsBundleSchema.parse({}).input);
    const player = new PlayerController(audio);
    player.spawn(0, 1.7, 0);
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 300);

    vm.spawnVehicle('military_jeep', { x: 0, y: 0, z: 0 }, 0, false, false, collision, 'mission:1');
    const jeep = vm.getVehicles()[0];
    jeep.occupiedByPlayer = true;

    // The turret is armed with a spawn cooldown and this test never clears it by hand.
    expect(jeep.turretFireCooldown).toBeGreaterThan(1);
    const startAmmo = jeep.turretAmmo;

    const turretHitSpy = vi.fn();
    input.setVirtualActionState('fire', true);
    for (let i = 0; i < 180; i++) {
      vm.update(1 / 60, input, player, camera, collision, [], turretHitSpy);
    }
    input.setVirtualActionState('fire', false);

    expect(turretHitSpy.mock.calls.length).toBeGreaterThan(0);
    expect(jeep.turretAmmo).toBeLessThan(startAmmo);

    rm.disposeAll();
  });

  it('keeps an in-flight guided missile bound to its original air unit when that unit dies', () => {
    const rm = new ResourceManager();
    const scene = new THREE.Scene();
    const audio = new AudioManager(rm, SettingsBundleSchema.parse({}).audio);
    const vfx = new VFXPool(scene, rm);
    const collision = new CollisionWorld();
    const projectiles = new ProjectileManager(scene, rm, vfx, audio);
    const airCombat = new AirCombatManager(scene, rm, vfx, audio);

    airCombat.spawnUnit('helicopter', 18, 60, 0, 'mission:1');
    airCombat.spawnUnit('helicopter', 18, 60, 0, 'mission:1');
    const [unitA, unitB] = airCombat.getUnits();
    // Separate the two hulls laterally so a retarget produces a visible steering change.
    unitA.position.set(-40, 18, -60);
    unitB.position.set(40, 18, -60);

    const firstFrame: LockCandidate[] = [];
    airCombat.fillLockCandidates(firstFrame);
    expect(firstFrame.map((c) => c.id)).toEqual([unitA.id, unitB.id]);
    const lockedSlot = firstFrame[0];

    projectiles.spawn({
      kind: 'guided_missile',
      fromPlayer: true,
      origin: new THREE.Vector3(0, 18, 0),
      direction: new THREE.Vector3(0, 0, -1),
      homingTarget: lockedSlot,
    });

    airCombat.damageUnit(unitA, 100000);

    const nextFrame: LockCandidate[] = [];
    airCombat.fillLockCandidates(nextFrame);
    expect(nextFrame).toHaveLength(1);
    expect(nextFrame[0].id).toBe(unitB.id);
    expect(nextFrame[0]).not.toBe(lockedSlot);
    expect(lockedSlot.id).toBe(unitA.id);
    expect(lockedSlot.alive).toBe(false);

    for (let i = 0; i < 30; i++) {
      projectiles.update(1 / 60, collision, () => {}, []);
    }
    const sample = projectiles.getFlightTelemetrySamples()[0];
    expect(sample).toBeDefined();
    // Straight flight: the missile must not swing toward the surviving unit at +X.
    expect(Math.abs(sample.dirX)).toBeLessThan(0.05);

    rm.disposeAll();
  });

  it('keys hostile vehicle lock slots by unit id so a destroyed convoy vehicle never hands its slot over', () => {
    const rm = new ResourceManager();
    const scene = new THREE.Scene();
    const audio = new AudioManager(rm, SettingsBundleSchema.parse({}).audio);
    const vfx = new VFXPool(scene, rm);
    const vm = new VehicleManager(scene, rm, vfx, audio);
    const collision = new CollisionWorld();

    vm.spawnVehicle('enemy_technical', { x: -20, y: 0, z: -40 }, 0, true, false, collision, 'mission:1');
    vm.spawnVehicle('enemy_technical', { x: 20, y: 0, z: -40 }, 0, true, false, collision, 'mission:1');
    const [vehA, vehB] = vm.getVehicles();

    const firstFrame: LockCandidate[] = [];
    vm.fillLockCandidates(firstFrame);
    expect(firstFrame.map((c) => c.id)).toEqual([vehA.id, vehB.id]);
    const lockedSlot = firstFrame[0];

    vm.damageVehicle(vehA, 100000);

    const nextFrame: LockCandidate[] = [];
    vm.fillLockCandidates(nextFrame);
    expect(nextFrame).toHaveLength(1);
    expect(nextFrame[0].id).toBe(vehB.id);
    expect(nextFrame[0]).not.toBe(lockedSlot);
    expect(lockedSlot.id).toBe(vehA.id);
    expect(lockedSlot.alive).toBe(false);

    rm.disposeAll();
  });
});
