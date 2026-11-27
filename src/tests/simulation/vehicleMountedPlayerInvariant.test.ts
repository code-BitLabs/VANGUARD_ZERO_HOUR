import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { AudioManager } from '@/src/audio/AudioManager';
import { InputManager } from '@/src/engine/input/InputManager';
import { SettingsBundleSchema } from '@/src/schemas/settings.schema';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { CollisionWorld } from '@/src/physics/CollisionWorld';

/**
 * OCCUPANCY-01: `mountedPlayer` is a secondary index over the vehicle flagged `occupiedByPlayer`.
 * If a teardown path ever clears occupancy without ejecting, the index kept pointing at the previous
 * mission's player object, and the destruction path used it as an ejection target — i.e. a
 * cross-mission write to a player the world no longer owns.
 *
 * The invariant under test: once no vehicle claims occupancy, the index is cleared before any damage
 * path can read it, and the stale object is never touched.
 */
describe('VehicleManager mounted-player invariant', () => {
  let scene: THREE.Scene;
  let resources: ResourceManager;
  let audio: AudioManager;
  let vfx: VFXPool;
  let collision: CollisionWorld;
  let vehicles: VehicleManager;
  let player: PlayerController;
  let camera: THREE.PerspectiveCamera;
  let input: InputManager;

  beforeEach(() => {
    scene = new THREE.Scene();
    resources = new ResourceManager();
    audio = new AudioManager(resources, {});
    vfx = new VFXPool(scene, resources);
    collision = new CollisionWorld();
    vehicles = new VehicleManager(scene, resources, vfx, audio);
    player = new PlayerController(audio);
    player.spawn(0, 1.7, 0);
    camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 300);
    input = new InputManager(resources, SettingsBundleSchema.parse({}).input);

    vehicles.spawnVehicle('military_jeep', { x: 0, y: 0, z: 0 }, 0, false, false, collision, 'mission:1');
  });

  it('does not eject a stale player when occupancy was cleared without an eject', () => {
    const jeep = vehicles.getVehicles()[0];

    expect(vehicles.togglePlayerVehicle(player, collision)).toBe(true);
    expect(jeep.occupiedByPlayer).toBe(true);

    // Simulate a teardown path that clears the flag without going through the eject path.
    jeep.occupiedByPlayer = false;
    vehicles.update(0.016, input, player, camera, collision, [], () => {});

    // A later claim on the vehicle must not resurrect the stale index.
    jeep.occupiedByPlayer = true;
    const before = player.position.clone();
    vehicles.damageVehicle(jeep, 9999, undefined, undefined, collision);

    expect(player.position.distanceTo(before)).toBe(0);
  });

  it('still ejects the live occupant when the vehicle is destroyed normally', () => {
    const jeep = vehicles.getVehicles()[0];
    expect(vehicles.togglePlayerVehicle(player, collision)).toBe(true);

    const before = player.position.clone();
    vehicles.damageVehicle(jeep, 9999, undefined, undefined, collision);

    expect(jeep.occupiedByPlayer).toBe(false);
    expect(player.position.distanceTo(before)).toBeGreaterThan(0);
  });
});
