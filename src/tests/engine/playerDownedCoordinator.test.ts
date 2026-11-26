import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { PlayerDownedCoordinator } from '@/src/engine/lifecycle/PlayerDownedCoordinator';

function makeDeps(overrides: Record<string, unknown> = {}) {
  const publishDownedState = vi.fn();
  const recordPlayerDeath = vi.fn();
  const recordDeathLocation = vi.fn();
  const clearAllInputs = vi.fn();
  const releasePointerLock = vi.fn();
  const onDefeated = vi.fn();
  const deps = {
    player: { alive: false, position: new THREE.Vector3(2, 0, -3) },
    camera: { position: new THREE.Vector3(2, 1.6, -3), rotation: { z: 0 } } as never,
    hudPublisher: { publishDownedState } as never,
    telemetry: {
      recordPlayerDeath,
      getFatalDamageAttribution: () => ({ attackerArchetype: 'rifleman', weaponLabel: 'AK' }),
      getLastFiveDamageEvents: () => [],
    } as never,
    playtestTracker: { recordDeathLocation } as never,
    soloDirector: { canUseTraumaSelfRecovery: () => false } as never,
    input: { clearAllInputs } as never,
    releasePointerLock,
    getMissionDirector: () => ({ elapsedSec: 12 }),
    getDeploymentMode: () => 'fireteam' as const,
    getModifierEffects: () => ({ disableCheckpoints: false }),
    getCheckpointSnapshot: () => ({ missionId: 1 }),
    onDefeated,
    ...overrides,
  };
  return {
    deps,
    publishDownedState,
    recordPlayerDeath,
    recordDeathLocation,
    clearAllInputs,
    releasePointerLock,
    onDefeated,
  };
}

describe('PlayerDownedCoordinator', () => {
  it('starts the downed window once, ticks it, then reports defeat', () => {
    const fakes = makeDeps();
    const coordinator = new PlayerDownedCoordinator(fakes.deps as never);

    expect(coordinator.step(0.1)).toBe('downed');
    expect(coordinator.timerSec).toBeCloseTo(2.4, 5);
    expect(fakes.recordPlayerDeath).toHaveBeenCalledTimes(1);
    expect(fakes.clearAllInputs).toHaveBeenCalledTimes(1);
    expect(fakes.releasePointerLock).toHaveBeenCalledTimes(1);

    expect(coordinator.step(2.4)).toBe('defeated');
    expect(fakes.onDefeated).toHaveBeenCalledTimes(1);
  });

  it('uses the solo trauma window only in solo mode with charges', () => {
    const fakes = makeDeps({
      getDeploymentMode: () => 'solo' as const,
      soloDirector: { canUseTraumaSelfRecovery: () => true } as never,
    });
    const coordinator = new PlayerDownedCoordinator(fakes.deps as never);
    coordinator.step(0.1);
    expect(coordinator.timerSec).toBeCloseTo(4.8, 5);
  });

  it('returns alive without side effects for a living player', () => {
    const fakes = makeDeps({ player: { alive: true, position: new THREE.Vector3() } });
    const coordinator = new PlayerDownedCoordinator(fakes.deps as never);
    expect(coordinator.step(0.1)).toBe('alive');
    expect(fakes.onDefeated).not.toHaveBeenCalled();
    expect(fakes.publishDownedState).not.toHaveBeenCalled();
  });

  it('publishes checkpoint availability from live modifier and snapshot state', () => {
    const fakes = makeDeps({ getModifierEffects: () => ({ disableCheckpoints: true }) });
    const coordinator = new PlayerDownedCoordinator(fakes.deps as never);
    coordinator.step(0.1);
    const state = fakes.publishDownedState.mock.calls[0][0];
    expect(state.canRestartCheckpoint).toBe(false);
  });

  it('resets to a non-downed state after a mission unload', () => {
    const fakes = makeDeps();
    const coordinator = new PlayerDownedCoordinator(fakes.deps as never);
    coordinator.step(0.1);
    coordinator.reset();
    expect(coordinator.isDowned).toBe(false);
    expect(coordinator.timerSec).toBe(0);
  });

  it('dispatches defeat exactly once even if step runs again after the window expires', () => {
    const fakes = makeDeps();
    const coordinator = new PlayerDownedCoordinator(fakes.deps as never);

    coordinator.step(0.1);
    expect(coordinator.step(2.4)).toBe('defeated');
    expect(coordinator.step(0.1)).toBe('defeated');
    expect(fakes.onDefeated).toHaveBeenCalledTimes(1);
  });

  it('re-arms defeat dispatch for a new downed window', () => {
    const fakes = makeDeps();
    const coordinator = new PlayerDownedCoordinator(fakes.deps as never);

    coordinator.step(0.1);
    coordinator.step(2.4);
    coordinator.reset();

    coordinator.step(0.1);
    coordinator.step(2.4);
    expect(fakes.onDefeated).toHaveBeenCalledTimes(2);
  });
});
