import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CargoLiftDefinition,
  CargoLiftFloorStop,
  CargoLiftManager,
  CargoLiftOccupantProxy,
} from '@/src/gameplay/interactables/CargoLiftManager';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER, SpatialAABB } from '@/src/physics/SpatialHash';

const DT = 1 / 60;
const CENTER_X = 0;
const CENTER_Z = -20;
const HALF_WIDTH = 2;
const HALF_DEPTH = 2;

/** Two-stop shaft (0m, 7m). The call pad sits outside the deck, like the mission lifts. */
function createTwoStopLift(initialFloorIndex: number): CargoLiftDefinition {
  const elevations = [0, 7];
  const platformCollider: SpatialAABB = {
    id: 'queue_test_platform',
    minX: CENTER_X - HALF_WIDTH,
    minY: elevations[0] - 0.45,
    minZ: CENTER_Z - HALF_DEPTH,
    maxX: CENTER_X + HALF_WIDTH,
    maxY: elevations[0],
    maxZ: CENTER_Z + HALF_DEPTH,
    layer: COLLISION_LAYER.WORLD,
    tag: 'cargo_lift_platform',
  };

  const gateColliders = new Map<number, SpatialAABB>();
  const stops: CargoLiftFloorStop[] = elevations.map((elevationY, i) => {
    const gate: SpatialAABB = {
      id: `queue_test_gate_${i}`,
      minX: CENTER_X - HALF_WIDTH,
      minY: elevationY,
      minZ: CENTER_Z + HALF_DEPTH - 0.12,
      maxX: CENTER_X + HALF_WIDTH,
      maxY: elevationY + 1.4,
      maxZ: CENTER_Z + HALF_DEPTH + 0.12,
      layer: i === initialFloorIndex ? COLLISION_LAYER.TRIGGER : COLLISION_LAYER.WORLD,
      tag: 'cargo_lift_gate',
    };
    gateColliders.set(i, gate);
    return {
      floorIndex: i,
      floorId: `L${i + 1}`,
      label: `LEVEL ${i + 1}`,
      elevationY,
      surfaceId: i,
      boardingWaitPos: { x: CENTER_X, y: elevationY, z: CENTER_Z + HALF_DEPTH + 1.3 },
      exitPos: { x: CENTER_X, y: elevationY, z: CENTER_Z + HALF_DEPTH + 1.3 },
      clearanceHeight: 3.1,
      gateColliderId: gate.id,
    };
  });

  return {
    id: 'queue_test_lift',
    name: 'QUEUE TEST LIFT',
    centerX: CENTER_X,
    centerZ: CENTER_Z,
    halfWidth: HALF_WIDTH,
    halfDepth: HALF_DEPTH,
    deckThickness: 0.45,
    speedMetersPerSec: 4.5,
    maxOccupants: 3,
    maxAiOccupants: 2,
    stops,
    initialFloorIndex,
    platformCollider,
    gateColliders,
    shaftCeilingY: elevations[elevations.length - 1] + 3.4,
  };
}

function createHarness(initialFloorIndex: number) {
  const collisionWorld = new CollisionWorld();
  const def = createTwoStopLift(initialFloorIndex);
  const manager = new CargoLiftManager(collisionWorld);
  manager.registerLift(def);

  const occupants: CargoLiftOccupantProxy[] = [];
  const info = () => manager.getLiftRuntimeInfo(def.id)!;

  const step = (ticks = 1) => {
    for (let i = 0; i < ticks; i++) manager.updateFixed(DT, occupants);
  };
  /** Ticks until `predicate` holds; returns false when the budget is exhausted. */
  const stepUntil = (predicate: () => boolean, maxTicks = 900) => {
    for (let i = 0; i < maxTicks; i++) {
      manager.updateFixed(DT, occupants);
      if (predicate()) return true;
    }
    return false;
  };
  const stepUntilState = (state: string, maxTicks = 900) =>
    stepUntil(() => info().state === state, maxTicks);

  return { def, manager, occupants, info, step, stepUntil, stepUntilState };
}

/**
 * Regression cover for LIFT-01. `doors_opening` used to prune every ticket whose
 * *from* floor was the arrival floor, which is exactly a player `[E]` call ticket:
 * the request was deleted before any boarding phase could consume it, so the caller
 * was never offered a boarding window and the carriage departed empty.
 *
 * The queue has no public accessor, so the ticket's survival is asserted through the
 * observable state machine: a surviving pickup ticket holds the carriage in `boarding`
 * at the caller's floor and then carries them to the ticket destination, while a
 * completed journey ticket is gone (no shuttle back to the abandoned origin).
 */
describe('cargo lift request queue pruning', () => {
  it('keeps a player call ticket until the requester boards', () => {
    const h = createHarness(1); // carriage parked one floor above the caller
    const callPad = h.def.stops[0].boardingWaitPos;
    const player: CargoLiftOccupantProxy = {
      id: 'player',
      isPlayer: true,
      pos: new THREE.Vector3(callPad.x, callPad.y, callPad.z),
      vel: new THREE.Vector3(),
      height: 1.75,
    };
    h.occupants.push(player);

    expect(h.manager.tryPlayerInteract(player.pos)).toBe(true);
    expect(h.info().state).toBe('requested');

    // Carriage travels down and the doors begin to open at the caller's floor.
    expect(h.stepUntilState('doors_opening')).toBe(true);
    expect(h.info().currentFloorIndex).toBe(0);
    expect(h.info().playerInside).toBe(false);

    // The doors finish opening while the caller is still walking in: the pickup ticket
    // must hold the carriage in `boarding` at floor 0, aimed at the onward destination.
    // Defect: the ticket was pruned here, the queue emptied and the carriage went `idle`.
    h.step(25);
    expect(h.info().state).toBe('boarding');
    expect(h.info().currentFloorIndex).toBe(0);
    expect(h.info().targetFloorIndex).toBe(1);

    // Player walks onto the deck; the boarding ticket departs with them aboard.
    player.pos.set(h.def.centerX, h.def.stops[0].elevationY, h.def.centerZ);
    expect(h.stepUntil(() => h.info().state === 'traveling')).toBe(true);
    expect(h.info().targetFloorIndex).toBe(1);
    expect(h.info().travelDirection).toBe('up');
    expect(h.info().playerInside).toBe(true);

    h.step(90);
    expect(player.pos.y).toBeGreaterThan(1); // actually carried, not left behind

    // Destination reached: the journey ticket is complete and pruned, so the carriage
    // parks at floor 1 instead of shuttling back to the origin it just left.
    expect(h.stepUntilState('doors_opening')).toBe(true);
    expect(h.info().currentFloorIndex).toBe(1);
    h.step(120); // doors_opening + unloading grace
    expect(h.info().currentFloorIndex).toBe(1);
    expect(h.info().targetFloorIndex).toBe(1);
    expect(h.info().state).toBe('idle');
  });

  it('queues a single call ticket when the player presses [E] three times at the same call pad', () => {
    const h = createHarness(1); // carriage parked one floor above the caller
    const callPad = h.def.stops[0].boardingWaitPos;
    const playerPos = new THREE.Vector3(callPad.x, callPad.y, callPad.z);

    expect(h.manager.tryPlayerInteract(playerPos)).toBe(true);
    expect(h.manager.tryPlayerInteract(playerPos)).toBe(true);
    expect(h.manager.tryPlayerInteract(playerPos)).toBe(true);

    expect(h.manager.getPendingRequestCount(h.def.id)).toBe(1);
    expect(h.info().state).toBe('requested');
    expect(h.info().currentFloorIndex).toBe(1);
  });

  it('still prunes tickets whose destination is the current floor', () => {
    const h = createHarness(0);
    const ai: CargoLiftOccupantProxy = {
      id: 'ai_1',
      isPlayer: false,
      pos: new THREE.Vector3(h.def.centerX, h.def.stops[0].elevationY, h.def.centerZ),
      vel: new THREE.Vector3(),
      height: 1.75,
    };
    h.occupants.push(ai);

    expect(h.manager.requestLiftForAI(h.def.id, ai.id, 0, 1)).toBe(true);
    expect(h.info().state).toBe('boarding');
    expect(h.info().targetFloorIndex).toBe(1);

    expect(h.stepUntil(() => h.info().state === 'traveling')).toBe(true);
    expect(h.stepUntilState('doors_opening')).toBe(true);
    expect(h.info().currentFloorIndex).toBe(1);

    // Completed journey: no pending ticket means no return trip to floor 0.
    h.step(120);
    expect(h.info().currentFloorIndex).toBe(1);
    expect(h.info().targetFloorIndex).toBe(1);
    expect(h.info().state).not.toBe('traveling');
  });
});
