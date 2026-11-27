import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';
import { FriendlySquadManager } from '@/src/gameplay/squad/FriendlySquadManager';
import type { SquadIntentValidationContext } from '@/src/gameplay/squad/SquadIntentRouter';
import type { SquadVehicleSeatView } from '@/src/gameplay/squad/SquadTypes';
import { CollisionWorld } from '@/src/physics/CollisionWorld';

function intentCtx(playerPos: THREE.Vector3): SquadIntentValidationContext {
  return {
    playerPos: { x: playerPos.x, y: playerPos.y, z: playerPos.z },
    isEnemyAlive: () => false,
    getEnemyPos: () => null,
    isVehicleBoardable: () => false,
    isVehicleBoardingTargetValid: () => false,
    getVehiclePos: () => null,
  };
}

function makeSquad(): { world: CollisionWorld; squad: FriendlySquadManager } {
  const world = new CollisionWorld();
  world.addStaticBox({
    id: 'ground',
    minX: -60,
    maxX: 60,
    minY: -1,
    maxY: 0,
    minZ: -60,
    maxZ: 60,
    layer: 1,
  });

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
  return { world, squad };
}

function vehicle(id: string, alive: boolean): SquadVehicleSeatView {
  return {
    id,
    alive,
    hostile: false,
    position: new THREE.Vector3(0, 0, 0),
    yaw: 0,
    healthRatio: alive ? 1 : 0,
    maxPassengerSeats: 2,
    occupantIds: [],
    tryBoardSeat: () => true,
    releaseSeat: () => null,
  };
}

const PLAYER = new THREE.Vector3(0, 0, 0);
const FORWARD = new THREE.Vector3(0, 0, -1);

describe('FriendlySquadManager.update edge cases', () => {
  it('does not poison timers when dt is non-finite', () => {
    const { world, squad } = makeSquad();
    const op = squad.getOperators()[0];
    op.fireCooldownSec = 1;
    op.suppressionLevel = 1;

    squad.update({
      dt: Number.NaN,
      playerPos: PLAYER,
      playerForward: FORWARD,
      playerAlive: true,
      collision: world,
      enemies: [],
      vehicles: [],
      intentValidationCtx: intentCtx(PLAYER),
    });

    expect(Number.isFinite(op.fireCooldownSec)).toBe(true);
    expect(op.fireCooldownSec).toBeLessThan(1);
    expect(Number.isFinite(op.suppressionLevel)).toBe(true);
    expect(op.suppressionLevel).toBeLessThan(1);
    expect(Number.isFinite(op.position.x)).toBe(true);
  });

  it('clamps a huge dt to one tick window instead of decaying a whole second at once', () => {
    const { world, squad } = makeSquad();
    const op = squad.getOperators()[0];
    op.fireCooldownSec = 10;

    squad.update({
      dt: 5000,
      playerPos: PLAYER,
      playerForward: FORWARD,
      playerAlive: true,
      collision: world,
      enemies: [],
      vehicles: [],
      intentValidationCtx: intentCtx(PLAYER),
    });

    // Clamp ceiling is 0.05s, so the cooldown can only drop by that much.
    expect(op.fireCooldownSec).toBeGreaterThan(9.9);
    expect(op.fireCooldownSec).toBeLessThan(10);
  });

  it('stays safe with an empty roster', () => {
    const { world, squad } = makeSquad();
    squad.reset();

    for (let i = 0; i < 10; i++) {
      const frame = squad.update({
        dt: 1 / 60,
        playerPos: PLAYER,
        playerForward: FORWARD,
        playerAlive: true,
        collision: world,
        enemies: [],
        vehicles: [],
        intentValidationCtx: intentCtx(PLAYER),
      });
      expect(frame.navSolvesThisTick).toBe(0);
      expect(Number.isFinite(frame.maxDisplacementThisTick)).toBe(true);
    }
  });

  it('leaves operators untouched while they have no directive yet', () => {
    const { world, squad } = makeSquad();
    const before = squad.getOperators().map((op) => op.position.clone());

    squad.update({
      dt: 1 / 60,
      playerPos: PLAYER,
      playerForward: FORWARD,
      playerAlive: true,
      collision: world,
      enemies: [],
      vehicles: [],
      intentValidationCtx: intentCtx(PLAYER),
    });

    squad.getOperators().forEach((op, i) => {
      expect(op.position.distanceTo(before[i])).toBe(0);
      expect(op.state).not.toBe('MIA');
    });
  });

  it('dismounts an operator whose vehicle is destroyed', () => {
    const { world, squad } = makeSquad();
    const op = squad.getOperators()[0];
    op.inVehicleId = 'veh_dead';
    op.state = 'IN_VEHICLE';

    squad.update({
      dt: 1 / 60,
      playerPos: PLAYER,
      playerForward: FORWARD,
      playerAlive: true,
      collision: world,
      enemies: [],
      vehicles: [vehicle('veh_dead', false)],
      intentValidationCtx: intentCtx(PLAYER),
    });

    expect(op.inVehicleId).toBeNull();
    expect(op.state).toBe('EXECUTE_FORMATION');
    // Note: the egress enqueues nav, so the planner may legitimately re-issue a directive on the
    // same tick. Only clearing occupancy is the invariant we own here.
  });

  it('handles an EXIT_VEHICLE order when the seat release returns no position', () => {
    const { world, squad } = makeSquad();
    const op = squad.getOperators()[0];
    op.inVehicleId = 'veh_alive';
    op.state = 'IN_VEHICLE';

    const ctx = intentCtx(PLAYER);
    squad.issueCommand({ order: 'EXIT_VEHICLE', source: 'desktop_quick_key', issuedAtSec: 0 }, ctx);

    for (let i = 0; i < 12; i++) {
      squad.update({
        dt: 1 / 60,
        playerPos: PLAYER,
        playerForward: FORWARD,
        playerAlive: true,
        collision: world,
        enemies: [],
        vehicles: [vehicle('veh_alive', true)],
        intentValidationCtx: ctx,
      });
    }

    // releaseSeat returned null, so position must stay finite and occupancy must clear.
    expect(op.inVehicleId).toBeNull();
    expect(Number.isFinite(op.position.x)).toBe(true);
    expect(Number.isFinite(op.position.y)).toBe(true);
  });
});
