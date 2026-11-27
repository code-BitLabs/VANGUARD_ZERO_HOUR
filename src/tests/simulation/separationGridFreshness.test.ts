import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  EnemySeparationGrid,
  type EnemyLocomotionUnit,
} from '@/src/gameplay/ai/EnemyLocomotionSolver';

/**
 * Ownership gate for the separation grid.
 *
 * The grid stores `units` **indices**. R40 was a crash from dereferencing an index the array no
 * longer had after a mid-tick corpse swap-pop. That used to be prevented by a rebuild at the removal
 * call site, so the guarantee lived outside the grid. These tests pin the invariant to the owner:
 * whoever builds the grid, every neighbour lookup must first prove the indices still describe the
 * array it was handed.
 *
 * The array below is one cell wide (0.4 m apart, 0.94 m separation radius), so every unit's
 * neighbour chain really does contain the tail index that a `pop` invalidates.
 */

function makeUnit(id: string, x: number): EnemyLocomotionUnit {
  return {
    id,
    alive: true,
    position: new THREE.Vector3(x, 0, 0),
    velocity: new THREE.Vector3(),
    agentProfile: 'standard_infantry',
    isMoving: true,
    isRidingLift: false,
    grounded: true,
    avoidanceDirX: 0,
    avoidanceDirZ: 0,
    avoidanceLatchTimerSec: 0,
    actualHorizSpeed: 0,
    actualVertSpeed: 0,
    stuckTimerSec: 0,
    lastProgressX: x,
    lastProgressZ: 0,
    lastColliderHit: null,
    activeContacts: 0,
    maxPenetrationDepth: 0,
  };
}

function makeScratch(): { vx: number; vz: number } {
  return { vx: 0, vz: 0 };
}

describe('EnemySeparationGrid freshness invariant', () => {
  it('survives a shrink between rebuild and lookup without a call-site rebuild', () => {
    const units = [makeUnit('sep_a', 0), makeUnit('sep_b', 0.4), makeUnit('sep_c', 0.8)];
    const grid = new EnemySeparationGrid();
    grid.rebuild(units);

    // The mutation that used to crash: a tail pop leaves index 2 pointing past the end.
    units.pop();

    const actual = makeScratch();
    expect(() => grid.accumulateSeparation(units[0], units, actual)).not.toThrow();

    // "Correct" is defined as the result a grid built from the current array would produce.
    const reference = new EnemySeparationGrid();
    reference.rebuild(units);
    const expected = makeScratch();
    reference.accumulateSeparation(units[0], units, expected);

    expect(Number.isFinite(actual.vx)).toBe(true);
    expect(Number.isFinite(actual.vz)).toBe(true);
    expect(actual.vx).toBe(expected.vx);
    expect(actual.vz).toBe(expected.vz);
    // Guard against a vacuous pass: the surviving neighbour must actually push this unit.
    expect(actual.vx).toBeLessThan(0);
  });

  it('rebuilds when handed a different array of the same length', () => {
    // Two arrays of equal length in different regions of the world: a length-only check would call
    // this "fresh" and then find no neighbours in the queried cell, because every bucketed index
    // would still describe the original positions.
    const original = [makeUnit('sep_a', -20), makeUnit('sep_b', -19.6)];
    const swapped = [makeUnit('sep_x', 5), makeUnit('sep_y', 5.4)];
    const grid = new EnemySeparationGrid();
    grid.rebuild(original);

    const actual = makeScratch();
    grid.accumulateSeparation(swapped[0], swapped, actual);

    const reference = new EnemySeparationGrid();
    reference.rebuild(swapped);
    const expected = makeScratch();
    reference.accumulateSeparation(swapped[0], swapped, expected);

    expect(actual.vx).toBe(expected.vx);
    expect(actual.vz).toBe(expected.vz);
    // The pair on the right overlaps, so a stale grid (which would find nothing) is distinguishable.
    expect(actual.vx).toBeLessThan(0);
  });

  it('rebuilds once per mutation, not once per unit', () => {
    const units = [makeUnit('sep_a', 0), makeUnit('sep_b', 0.4), makeUnit('sep_c', 0.8)];
    const grid = new EnemySeparationGrid();
    grid.rebuild(units);
    units.pop();

    const rebuild = vi.spyOn(grid, 'rebuild');
    const scratch = makeScratch();
    grid.accumulateSeparation(units[0], units, scratch);
    grid.accumulateSeparation(units[1], units, scratch);

    expect(rebuild).toHaveBeenCalledTimes(1);
    rebuild.mockRestore();
  });

  it('does not rebuild when the array is unchanged', () => {
    const units = [makeUnit('sep_a', 0), makeUnit('sep_b', 0.4), makeUnit('sep_c', 0.8)];
    const grid = new EnemySeparationGrid();
    grid.rebuild(units);

    const rebuild = vi.spyOn(grid, 'rebuild');
    const scratch = makeScratch();
    for (let pass = 0; pass < 2; pass++) {
      for (const unit of units) {
        grid.accumulateSeparation(unit, units, scratch);
      }
    }

    expect(rebuild).not.toHaveBeenCalled();
    rebuild.mockRestore();
  });
});
