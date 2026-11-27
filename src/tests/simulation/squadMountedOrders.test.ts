import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';
import { FriendlySquadManager } from '@/src/gameplay/squad/FriendlySquadManager';
import type { SquadIntentValidationContext } from '@/src/gameplay/squad/SquadIntentRouter';
import type {
  FriendlyOperatorRuntime,
  SquadVehicleSeatView,
} from '@/src/gameplay/squad/SquadTypes';
import { CollisionWorld } from '@/src/physics/CollisionWorld';

const DT = 1 / 60;
const FORWARD = new THREE.Vector3(0, 0, -1);

interface TestVehicle {
  readonly view: SquadVehicleSeatView;
  readonly occupants: string[];
}

/** Minimal seat model: capacity is enforced exactly like VehicleManager does. */
function makeVehicle(id: string, x: number, z: number, seats: number): TestVehicle {
  const occupants: string[] = [];
  const view: SquadVehicleSeatView = {
    id,
    alive: true,
    hostile: false,
    position: new THREE.Vector3(x, 0, z),
    yaw: 0,
    healthRatio: 1,
    maxPassengerSeats: seats,
    occupantIds: occupants,
    tryBoardSeat: (operatorId: string) => {
      if (occupants.includes(operatorId)) return true;
      if (occupants.length >= seats) return false;
      occupants.push(operatorId);
      return true;
    },
    releaseSeat: (operatorId: string) => {
      const index = occupants.indexOf(operatorId);
      if (index === -1) return null;
      occupants.splice(index, 1);
      return { x: view.position.x + 1.4, y: view.position.y, z: view.position.z };
    },
  };
  return { view, occupants };
}

function makeWorld(): CollisionWorld {
  const world = new CollisionWorld();
  world.addStaticBox({
    id: 'ground',
    minX: -80,
    maxX: 80,
    minY: -1,
    maxY: 0,
    minZ: -80,
    maxZ: 80,
    layer: 1,
  });
  return world;
}

function makeSquad(): FriendlySquadManager {
  const squad = new FriendlySquadManager();
  squad.initializeForMission({
    scene: null,
    resourceManager: null,
    scope: null,
    roster: createDefaultCoreRoster(),
    preferredSquadIds: ['vanguard_2', 'bulwark_3', 'lifeline_6'],
    spawnOrigin: { x: 0, y: 0, z: 0 },
    difficulty: 'normal',
  });
  return squad;
}

function requireOperator(squad: FriendlySquadManager, id: string): FriendlyOperatorRuntime {
  const op = squad.getOperators().find((candidate) => candidate.id === id);
  if (!op) throw new Error(`operator ${id} was not deployed`);
  return op;
}

function intentCtx(playerPos: THREE.Vector3, vehicle: SquadVehicleSeatView): SquadIntentValidationContext {
  return {
    playerPos: { x: playerPos.x, y: playerPos.y, z: playerPos.z },
    isEnemyAlive: () => false,
    getEnemyPos: () => null,
    isVehicleBoardable: (vehicleId: string) =>
      vehicleId === vehicle.id && vehicle.occupantIds.length < vehicle.maxPassengerSeats,
    isVehicleBoardingTargetValid: (vehicleId: string) => vehicleId === vehicle.id,
    getVehiclePos: (vehicleId: string) =>
      vehicleId === vehicle.id
        ? { x: vehicle.position.x, y: vehicle.position.y, z: vehicle.position.z }
        : null,
  };
}

function tickSquad(
  squad: FriendlySquadManager,
  world: CollisionWorld,
  vehicle: SquadVehicleSeatView,
  playerPos: THREE.Vector3,
  ticks: number
): { maxDisplacement: number; lastHud: ReturnType<FriendlySquadManager['update']>['hudSummary'] } {
  const ctx = intentCtx(playerPos, vehicle);
  let maxDisplacement = 0;
  let lastHud = squad.update({
    dt: DT,
    playerPos,
    playerForward: FORWARD,
    playerAlive: true,
    collision: world,
    enemies: [],
    vehicles: [vehicle],
    intentValidationCtx: ctx,
  }).hudSummary;
  for (let i = 0; i < ticks; i++) {
    const frame = squad.update({
      dt: DT,
      playerPos,
      playerForward: FORWARD,
      playerAlive: true,
      collision: world,
      enemies: [],
      vehicles: [vehicle],
      intentValidationCtx: ctx,
    });
    maxDisplacement = Math.max(maxDisplacement, frame.maxDisplacementThisTick);
    lastHud = frame.hudSummary;
  }
  return { maxDisplacement, lastHud };
}

describe('SQD-01d/e mounted squad orders', () => {
  it('dismounts a mounted operator on FOLLOW and keeps the dismount cooperative', () => {
    const world = makeWorld();
    const squad = makeSquad();
    const playerPos = new THREE.Vector3(0, 0, 0);
    const jeep = makeVehicle('veh_jeep', 9, 0, 2);

    const mounted = requireOperator(squad, 'vanguard_2');
    mounted.inVehicleId = jeep.view.id;
    mounted.state = 'IN_VEHICLE';
    mounted.position.set(jeep.view.position.x, jeep.view.position.y + 1.1, jeep.view.position.z);
    jeep.occupants.push(mounted.id);

    const ctx = intentCtx(playerPos, jeep.view);
    expect(squad.issueCommand(
      { order: 'FOLLOW', source: 'desktop_quick_key', issuedAtSec: 0 },
      ctx
    ).accepted).toBe(true);

    const { maxDisplacement } = tickSquad(squad, world, jeep.view, playerPos, 240);

    expect(mounted.inVehicleId).toBeNull();
    expect(mounted.state).not.toBe('IN_VEHICLE');
    expect(jeep.occupants).not.toContain(mounted.id);
    // Cooperative exit: the operator steps out beside the vehicle instead of snapping to formation.
    expect(maxDisplacement).toBeLessThan(2);
  });

  it('seats two of three operators in a two-seat vehicle and keeps the third following without degrading the order', () => {
    const world = makeWorld();
    const squad = makeSquad();
    const playerPos = new THREE.Vector3(0, 0, 0);
    const jeep = makeVehicle('veh_jeep', 10, 0, 2);

    const operators = squad.getOperators();
    expect(operators.length).toBe(3);
    for (let i = 0; i < operators.length; i++) {
      operators[i].position.set(10 + (i - 1) * 0.9, 0, 1.1);
      operators[i].lastDirective = null;
    }

    const ctx = intentCtx(playerPos, jeep.view);
    const issued = squad.issueCommand(
      {
        order: 'BOARD_VEHICLE',
        source: 'desktop_quick_key',
        issuedAtSec: 0,
        targetVehicleId: jeep.view.id,
      },
      ctx
    );
    expect(issued.accepted).toBe(true);

    const { lastHud } = tickSquad(squad, world, jeep.view, playerPos, 420);

    const seated = operators.filter((op) => op.inVehicleId === jeep.view.id);
    const leftBehind = operators.filter((op) => op.inVehicleId === null);

    expect(jeep.occupants).toHaveLength(2);
    expect(seated).toHaveLength(2);
    expect(leftBehind).toHaveLength(1);

    const follower = leftBehind[0];
    expect(follower.state).not.toBe('IN_VEHICLE');
    // Following the squad, not parked at the full vehicle.
    expect(follower.position.distanceTo(playerPos)).toBeLessThan(8);
    expect(follower.position.distanceTo(jeep.view.position)).toBeGreaterThan(
      follower.position.distanceTo(playerPos)
    );

    // The squad-wide order must survive a full vehicle, not silently become a regroup.
    expect(lastHud.activeOrderLabel).toBe('Board Vehicle');
  });
});
