import * as THREE from 'three';
import type { CargoLiftDefinition, CargoLiftFloorStop } from '@/src/world/contracts/CargoLiftTypes';
import type { SpatialAABB } from '@/src/physics/SpatialHash';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import type { BuiltWorldData } from '@/src/world/contracts/WorldBuildOutput';

/**
 * Minimal hand-authored world data for composition probes.
 *
 * Deliberately not produced by the map builders: the probes assert that the wiring between the
 * simulation world and its owners survives, so the data must be identifiable by reference.
 */
function makeGateCollider(id: string, centerX: number, elevationY: number): SpatialAABB {
  return {
    id,
    minX: centerX - 2,
    minY: elevationY,
    minZ: -2,
    maxX: centerX + 2,
    maxY: elevationY + 2.4,
    maxZ: 2,
    layer: COLLISION_LAYER.WORLD,
    tag: 'parapet',
  };
}

function makeFloorStop(
  liftId: string,
  floorIndex: number,
  elevationY: number
): CargoLiftFloorStop {
  return {
    floorIndex,
    floorId: `${liftId}_floor_${floorIndex}`,
    label: `Floor ${floorIndex}`,
    elevationY,
    surfaceId: floorIndex,
    boardingWaitPos: { x: -3, y: elevationY, z: 0 },
    exitPos: { x: 3, y: elevationY, z: 0 },
    clearanceHeight: 2.5,
    gateColliderId: `${liftId}_gate_${floorIndex}`,
  };
}

function makeCargoLift(id: string, centerX: number): CargoLiftDefinition {
  const floorStops = [makeFloorStop(id, 0, 0), makeFloorStop(id, 1, 6)];
  return {
    id,
    name: `Probe Lift ${id}`,
    centerX,
    centerZ: 0,
    halfWidth: 1.95,
    halfDepth: 1.95,
    deckThickness: 0.32,
    speedMetersPerSec: 4.8,
    maxOccupants: 3,
    maxAiOccupants: 2,
    stops: floorStops,
    initialFloorIndex: 0,
    platformCollider: {
      id: `${id}_platform`,
      minX: centerX - 1.95,
      minY: 0,
      minZ: -1.95,
      maxX: centerX + 1.95,
      maxY: 0.32,
      maxZ: 1.95,
      layer: COLLISION_LAYER.WORLD,
      tag: 'cargo_lift_platform',
    },
    gateColliders: new Map([
      [0, makeGateCollider(`${id}_gate_0`, centerX, 0)],
      [1, makeGateCollider(`${id}_gate_1`, centerX, 6)],
    ]),
    portalIds: [],
  };
}

export const probeWorldData: BuiltWorldData = {
  coverNodes: [new THREE.Vector3(2, 0, 2), new THREE.Vector3(-4, 0, 6)],
  roadWaypoints: [new THREE.Vector3(0, 0, 10), new THREE.Vector3(0, 0, 20)],
  supplyCrates: [],
  animatedProps: [],
  extractionBeacon: null,
  elevatedSurfaces: [],
  navPortals: [],
  cargoLifts: [makeCargoLift('probe_lift_a', 8), makeCargoLift('probe_lift_b', 16)],
};
