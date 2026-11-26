import { describe, expect, it } from 'vitest';
import {
  computeWaveProgression,
  type WaveProgressionInput,
} from '@/src/gameplay/missions/WaveProgression';
import { buildActiveActionDirective } from '@/src/gameplay/missions/MissionActionDirective';
import type { MissionDirectiveObjective } from '@/src/gameplay/missions/MissionActionDirective';

function waveInput(overrides: Partial<WaveProgressionInput> = {}): WaveProgressionInput {
  return {
    activeWave: { target: 10, current: 4 },
    aliveEnemyCount: 2,
    elapsedSec: 40,
    lastKillTimestampSec: 30,
    antiStallCooldownSec: 0,
    ...overrides,
  };
}

describe('computeWaveProgression', () => {
  it('reports no active wave without touching cooldown', () => {
    const result = computeWaveProgression(
      waveInput({ activeWave: null, antiStallCooldownSec: 3 }),
      true
    );
    expect(result.status.hasActiveWaveObjective).toBe(false);
    expect(result.status.shouldSpawnReinforcements).toBe(false);
    expect(result.antiStallCooldownSec).toBe(3);
  });

  it('tops up a deficit and arms the cooldown only when consuming', () => {
    const snapshot = computeWaveProgression(waveInput(), false);
    expect(snapshot.status.remainingRequiredKills).toBe(6);
    expect(snapshot.status.spawnCount).toBe(4);
    expect(snapshot.status.shouldSpawnReinforcements).toBe(true);
    expect(snapshot.antiStallCooldownSec).toBe(0);
    expect(snapshot.status.statusText).toContain('REINFORCEMENTS DEPLOYING (+4)');

    const consumed = computeWaveProgression(waveInput(), true);
    expect(consumed.antiStallCooldownSec).toBe(8);
  });

  it('reinforces stragglers after ten seconds without a kill', () => {
    const result = computeWaveProgression(
      waveInput({
        activeWave: { target: 10, current: 1 },
        aliveEnemyCount: 1,
        elapsedSec: 60,
        lastKillTimestampSec: 40,
      }),
      true
    );
    expect(result.status.shouldSpawnReinforcements).toBe(true);
    expect(result.status.spawnCount).toBe(5);
  });

  it('does not reinforce while the anti-stall cooldown is armed', () => {
    const result = computeWaveProgression(
      waveInput({ antiStallCooldownSec: 4, aliveEnemyCount: 1 }),
      true
    );
    expect(result.status.shouldSpawnReinforcements).toBe(false);
    expect(result.antiStallCooldownSec).toBe(4);
  });
});

function directiveObjective(
  overrides: Partial<MissionDirectiveObjective> = {}
): MissionDirectiveObjective {
  return {
    title: 'Secure cache',
    type: 'destroy_targets',
    target: 3,
    current: 1,
    stageIndex: 2,
    demolitionPolicy: 'any_destruction',
    ...overrides,
  };
}

describe('buildActiveActionDirective', () => {
  it('uses vehicle-specific copy for extraction objectives', () => {
    const text = buildActiveActionDirective({
      objective: directiveObjective({ type: 'vehicle_extract', title: 'LZ' }),
      totalStages: 3,
      inputDevice: 'keyboard',
      inVehicle: true,
      rpgEquipped: false,
    });
    expect(text).toBe('NEXT ACTION: [2/3] Hold [W] to drive into the green LZ beacon');
  });

  it('names the canonical C4 key for demolition objectives', () => {
    const text = buildActiveActionDirective({
      objective: directiveObjective({
        type: 'plant_charge',
        demolitionPolicy: 'charge_or_c4_only',
      }),
      totalStages: 3,
      inputDevice: 'keyboard',
      inVehicle: false,
      rpgEquipped: false,
    });
    expect(text).toContain('detonate [C] C4');
  });

  it('falls back to the generic infantry directive with remaining count', () => {
    const text = buildActiveActionDirective({
      objective: directiveObjective({ type: 'eliminate_wave', target: 5, current: 2 }),
      totalStages: 1,
      inputDevice: 'touch',
      inVehicle: false,
      rpgEquipped: false,
    });
    expect(text).toContain('STAGE 2/1');
    expect(text).toContain('eliminate 3 Secure cache');
  });
});
