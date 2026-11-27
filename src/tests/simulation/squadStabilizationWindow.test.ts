import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';
import { FriendlySquadManager } from '@/src/gameplay/squad/FriendlySquadManager';
import type { SquadIntentValidationContext } from '@/src/gameplay/squad/SquadIntentRouter';
import type { FriendlyOperatorRuntime } from '@/src/gameplay/squad/SquadTypes';
import { CollisionWorld } from '@/src/physics/CollisionWorld';

const DT = 0.05;
const PLAYER_POS = new THREE.Vector3(40, 0, 40);
const FORWARD = new THREE.Vector3(0, 0, -1);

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
    minX: -80,
    maxX: 80,
    minY: -1,
    maxY: 0,
    minZ: -80,
    maxZ: 80,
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

function requireOperator(squad: FriendlySquadManager, id: string): FriendlyOperatorRuntime {
  const op = squad.getOperators().find((candidate) => candidate.id === id);
  if (!op) throw new Error(`operator ${id} was not deployed`);
  return op;
}

function tick(
  squad: FriendlySquadManager,
  world: CollisionWorld,
  ticks: number,
  ctx: SquadIntentValidationContext
): void {
  for (let i = 0; i < ticks; i++) {
    squad.update({
      dt: DT,
      playerPos: PLAYER_POS,
      playerForward: FORWARD,
      playerAlive: true,
      collision: world,
      enemies: [],
      vehicles: [],
      intentValidationCtx: ctx,
    });
  }
}

describe('SQD-01c emergency stabilization window', () => {
  it('bleeds a downed operator out after the window when only a non-medic is stabilizing', () => {
    const { world, squad } = makeSquad();
    const assault = requireOperator(squad, 'vanguard_2');
    const casualty = requireOperator(squad, 'bulwark_3');
    const medic = requireOperator(squad, 'lifeline_6');

    // No medic charges available, so the nearest healthy companion stabilizes instead.
    medic.reviveChargesRemaining = 0;
    medic.position.set(30, 0, 30);
    medic.lastDirective = null;

    assault.position.set(0, 0, 0);
    casualty.position.set(0, 0, 1);
    squad.applyDamageToOperator(casualty.id, 500, 1.0, false, []);
    casualty.bleedoutRemainingSec = 2;

    const ctx = intentCtx(PLAYER_POS);

    tick(squad, world, 100, ctx); // 5 s — still inside the 10 s stabilization window
    expect(casualty.state).toBe('DOWNED');
    // Bleed-out paused by the window: it may only lose the couple of ticks before triage starts.
    expect(casualty.bleedoutRemainingSec).toBeGreaterThan(1.5);

    tick(squad, world, 200, ctx); // 15 s total — window plus the remaining 2 s of bleed-out
    expect(casualty.state).toBe('MIA');
    expect(casualty.alive).toBe(false);
  });

  it('still lets a medic complete a revive inside the channel time', () => {
    const { world, squad } = makeSquad();
    const assault = requireOperator(squad, 'vanguard_2');
    const casualty = requireOperator(squad, 'bulwark_3');
    const medic = requireOperator(squad, 'lifeline_6');

    assault.position.set(-20, 0, -20);
    casualty.position.set(0, 0, 0);
    medic.position.set(0, 0, 1.2);
    medic.lastDirective = null;

    squad.applyDamageToOperator(casualty.id, 500, 1.0, false, []);
    casualty.bleedoutRemainingSec = 4;
    const chargesBefore = medic.reviveChargesRemaining;

    tick(squad, world, 90, intentCtx(PLAYER_POS)); // 4.5 s > 3.2 s medic channel

    expect(casualty.state).not.toBe('DOWNED');
    expect(casualty.state).not.toBe('MIA');
    expect(casualty.alive).toBe(true);
    expect(casualty.health).toBeGreaterThan(0);
    expect(medic.reviveChargesRemaining).toBeLessThan(chargesBefore);
  });
});
