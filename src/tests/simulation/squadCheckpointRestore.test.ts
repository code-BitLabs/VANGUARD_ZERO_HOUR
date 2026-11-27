import { describe, expect, it } from 'vitest';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';
import { FriendlySquadManager } from '@/src/gameplay/squad/FriendlySquadManager';
import type { SquadOperatorCheckpoint } from '@/src/gameplay/squad/SquadTypes';

/**
 * Lane X3: squad damage is a consequence of the run, so a checkpoint restart redeploys the
 * fireteam with the state it had at the checkpoint — exactly like player vitals. These tests drive
 * the real manager (capture -> redeploy -> restore), not a stub.
 */

const PREFERRED_IDS = ['vanguard_2', 'bulwark_3', 'lifeline_6'];

function deploySquad(): FriendlySquadManager {
  const squad = new FriendlySquadManager();
  squad.initializeForMission({
    scene: null,
    resourceManager: null,
    scope: null,
    roster: createDefaultCoreRoster(),
    preferredSquadIds: PREFERRED_IDS,
    spawnOrigin: { x: 0, y: 0, z: 0 },
    difficulty: 'normal',
  });
  return squad;
}

describe('Squad checkpoint state', () => {
  it('restores damaged health and spent armour instead of redeploying at full strength', () => {
    const squad = deploySquad();
    const target = squad.getOperators()[0];
    // Damage taken before the checkpoint touched this operator only.
    target.health = 40;
    target.armor = 0;

    const captured = squad.captureCheckpointState();
    const targetRecord = captured.find((record) => record.id === target.id);
    expect(targetRecord?.health).toBe(40);
    expect(targetRecord?.armor).toBe(0);

    // Checkpoint restart: the mission is redeployed and the snapshot is applied.
    squad.initializeForMission({
      scene: null,
      resourceManager: null,
      scope: null,
      roster: createDefaultCoreRoster(),
      preferredSquadIds: PREFERRED_IDS,
      spawnOrigin: { x: 0, y: 0, z: 0 },
      difficulty: 'normal',
    });
    expect(squad.getOperators()[0].health).toBe(squad.getOperators()[0].maxHealth);

    squad.restoreCheckpointState(captured);

    const restored = squad.getOperators().find((op) => op.id === target.id);
    expect(restored?.health).toBe(40);
    expect(restored?.armor).toBe(0);
    expect(restored?.health).toBeLessThan(restored?.maxHealth ?? 0);
  });

  it('keeps a downed operator downed with the same bleed-out remainder and a healthy one healthy', () => {
    const squad = deploySquad();
    const [downed, healthy] = squad.getOperators();
    squad.applyDamageToOperator(downed.id, 10_000, 0, false, []);
    expect(downed.state).toBe('DOWNED');
    // Some bleed-out elapsed before the checkpoint was written.
    downed.bleedoutRemainingSec = 11.5;

    const captured = squad.captureCheckpointState();

    squad.initializeForMission({
      scene: null,
      resourceManager: null,
      scope: null,
      roster: createDefaultCoreRoster(),
      preferredSquadIds: PREFERRED_IDS,
      spawnOrigin: { x: 0, y: 0, z: 0 },
      difficulty: 'normal',
    });
    squad.restoreCheckpointState(captured);

    const restoredDowned = squad.getOperators().find((op) => op.id === downed.id);
    expect(restoredDowned?.state).toBe('DOWNED');
    expect(restoredDowned?.alive).toBe(false);
    expect(restoredDowned?.health).toBe(0);
    expect(restoredDowned?.bleedoutRemainingSec).toBeCloseTo(11.5, 5);

    const restoredHealthy = squad.getOperators().find((op) => op.id === healthy.id);
    expect(restoredHealthy?.state).toBe('EXECUTE_FORMATION');
    expect(restoredHealthy?.alive).toBe(true);
    expect(restoredHealthy?.health).toBe(restoredHealthy?.maxHealth);
  });

  it('ignores unknown ids and never ghosts an operator the snapshot did not have', () => {
    const squad = deploySquad();
    const [damaged] = squad.getOperators();
    damaged.health = 25;
    const captured = squad.captureCheckpointState();

    squad.initializeForMission({
      scene: null,
      resourceManager: null,
      scope: null,
      roster: createDefaultCoreRoster(),
      preferredSquadIds: PREFERRED_IDS,
      spawnOrigin: { x: 0, y: 0, z: 0 },
      difficulty: 'normal',
    });
    const rosterBefore = squad.getOperators().map((op) => op.id);
    const withGhost: SquadOperatorCheckpoint[] = [
      ...captured,
      {
        id: 'operator_no_longer_deployed',
        health: 1,
        armor: 0,
        state: 'DOWNED',
        bleedoutRemainingSec: 2,
        reviveChargesRemaining: 0,
        killsThisOp: 9,
        revivesThisOp: 0,
      },
    ];

    expect(() => squad.restoreCheckpointState(withGhost)).not.toThrow();

    expect(squad.getOperators().map((op) => op.id)).toEqual(rosterBefore);
    expect(squad.getOperators().some((op) => op.id === 'operator_no_longer_deployed')).toBe(false);
    // Operators the snapshot does not mention keep their freshly deployed state.
    const untouched = squad.getOperators().filter((op) => op.id !== damaged.id);
    for (const op of untouched) {
      expect(op.health).toBe(op.maxHealth);
      expect(op.armor).toBe(op.maxArmor);
    }
  });

  it('drops a mount/linked micro-state that a redeploy cannot re-establish', () => {
    const squad = deploySquad();
    const rider = squad.getOperators()[0];
    rider.state = 'IN_VEHICLE';
    rider.inVehicleId = 'apc_destroyed_before_checkpoint';

    const captured = squad.captureCheckpointState();

    squad.initializeForMission({
      scene: null,
      resourceManager: null,
      scope: null,
      roster: createDefaultCoreRoster(),
      preferredSquadIds: PREFERRED_IDS,
      spawnOrigin: { x: 0, y: 0, z: 0 },
      difficulty: 'normal',
    });
    squad.restoreCheckpointState(captured);

    const restored = squad.getOperators().find((op) => op.id === rider.id);
    // The seat does not exist after redeploy; restoring it would freeze the operator forever.
    expect(restored?.state).toBe('EXECUTE_FORMATION');
    expect(restored?.inVehicleId).toBeNull();
    expect(restored?.alive).toBe(true);
  });

  it('restores the same values across two redeploys in a row and restores counters', () => {
    const squad = deploySquad();
    const vet = squad.getOperators().find((op) => op.reviveChargesRemaining > 0);
    expect(vet).toBeDefined();
    if (!vet) return;
    vet.health = 33;
    vet.armor = 12;
    vet.killsThisOp = 4;
    vet.revivesThisOp = 2;
    vet.reviveChargesRemaining -= 1;
    const captured = squad.captureCheckpointState();

    const redeploy = () => {
      squad.initializeForMission({
        scene: null,
        resourceManager: null,
        scope: null,
        roster: createDefaultCoreRoster(),
        preferredSquadIds: PREFERRED_IDS,
        spawnOrigin: { x: 0, y: 0, z: 0 },
        difficulty: 'normal',
      });
      squad.restoreCheckpointState(captured);
    };

    redeploy();
    const firstPass = squad.getOperators().find((op) => op.id === vet.id);
    redeploy();
    const secondPass = squad.getOperators().find((op) => op.id === vet.id);

    expect(vet.reviveChargesRemaining).toBe(1);
    expect(firstPass?.health).toBe(33);
    expect(secondPass?.health).toBe(33);
    expect(firstPass?.armor).toBe(12);
    expect(secondPass?.armor).toBe(12);
    expect(secondPass?.killsThisOp).toBe(4);
    expect(secondPass?.revivesThisOp).toBe(2);
    expect(secondPass?.reviveChargesRemaining).toBe(1);
  });

  it('captures nothing and restores nothing when no fireteam is deployed (solo mode)', () => {
    const squad = deploySquad();
    squad.dispose(null);
    expect(squad.captureCheckpointState()).toEqual([]);
    expect(() => squad.restoreCheckpointState([])).not.toThrow();
    expect(squad.getOperators()).toHaveLength(0);
  });
});
