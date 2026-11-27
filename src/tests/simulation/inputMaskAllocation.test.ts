import { describe, expect, it, vi } from 'vitest';
import { InputActionRouter } from '@/src/gameplay/simulation/InputActionRouter';
import {
  ACTION_BITS,
  ACTION_BIT_ENTRIES,
  InputCommandLog,
} from '@/src/gameplay/simulation/InputCommandLog';
import type { InputQueryPort } from '@/src/gameplay/contracts/GameplayPorts';

/**
 * ALLOC-01: both per-tick mask builders called `Object.entries(ACTION_BITS)`, allocating a fresh array of
 * 31 pairs every fixed tick. The entries are now computed once at module load.
 *
 * These are structural assertions: the tick path must not consult `Object.entries`, and the frozen table must
 * cover exactly the declared actions so a newly added action cannot silently fall out of the mask.
 */

function stubInput(): InputQueryPort {
  return {
    isActionHeld: () => false,
    wasActionPressed: () => false,
    hasPendingLookDelta: () => false,
    consumeLookDelta: () => ({ yawDelta: 0, pitchDelta: 0 }),
    getMoveAxes: () => ({ forward: 0, right: 0 }),
    getVehicleControls: () => ({ gas: 0, brakeReverse: 0, steer: 0, handbrake: false }),
    consumeWheelDelta: () => 0,
    consumeQueuedWeaponSlot: () => null,
  };
}

describe('input mask construction (ALLOC-01)', () => {
  it('covers exactly the declared actions', () => {
    expect(ACTION_BIT_ENTRIES).toHaveLength(Object.keys(ACTION_BITS).length);
    const actions = new Set(ACTION_BIT_ENTRIES.map((entry) => entry[0]));
    for (const action of Object.keys(ACTION_BITS)) {
      expect(actions.has(action as (typeof ACTION_BIT_ENTRIES)[number][0])).toBe(true);
    }
  });

  it('is frozen end to end', () => {
    expect(Object.isFrozen(ACTION_BIT_ENTRIES)).toBe(true);
    for (const entry of ACTION_BIT_ENTRIES) {
      expect(Object.isFrozen(entry)).toBe(true);
    }
  });

  it('builds the input frame without calling Object.entries', () => {
    const entriesSpy = vi.spyOn(Object, 'entries');
    try {
      const frame = new InputActionRouter().sampleInputFrame(1, stubInput(), 1, 1 / 60, false);
      expect(frame.tick).toBe(1);
      expect(entriesSpy).not.toHaveBeenCalled();
    } finally {
      entriesSpy.mockRestore();
    }
  });

  it('records a command frame without calling Object.entries', () => {
    const entriesSpy = vi.spyOn(Object, 'entries');
    try {
      const log = new InputCommandLog();
      const frame = log.recordTick(1, stubInput(), 1, 1 / 60);
      expect(frame.tick).toBe(1);
      expect(entriesSpy).not.toHaveBeenCalled();
    } finally {
      entriesSpy.mockRestore();
    }
  });
});
