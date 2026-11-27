import { describe, expect, it } from 'vitest';
import { ACTION_BITS } from '@/src/gameplay/simulation/InputCommandLog';
import type { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';
import type { PlayerInputFrame } from '@/src/gameplay/contracts/SimulationContracts';

/**
 * Determinism gate for the authoritative simulation.
 *
 * `SimulationWorld.computeStateHash()` was only reachable from the E2E probe, so nothing in the unit
 * suite pinned the property the whole replay/checkpoint design depends on: the same seed, config and
 * input sequence must produce the same state, tick for tick. Two independently constructed worlds are
 * compared, which is what catches hidden module-level state, unseeded randomness, or wall-clock reads.
 *
 * The `one differing input` case is the anti-vacuity guard: a hash that ignored gameplay state would
 * still pass a run-vs-run comparison.
 */
const FIXED_DT = 1 / 60;
const TICKS = 240;
const SEED = 20261127;
/**
 * Recorded from this scripted run.
 *
 * Previous value (before AI-RNG hash coverage): 2_951_946_762.
 * The change to 3_193_520_456 is hash *coverage*, not gameplay: `computeStateHash()` now also
 * observes the AI/ballistic generator and the world-derived weapon, enemy and air child streams.
 * No seed, draw count, AI decision or gameplay rule changed.
 */
const GOLDEN_FIXED_TICK_HASH = 3_193_520_456;
/** The single tick whose input is altered in the divergence case (normally holding forward). */
const DIVERGING_TICK = 15;

function makeWorld(): SimulationWorld {
  const world = createTestWorld({
    fixedDt: FIXED_DT,
    seed: SEED,
    difficulty: 'normal',
    deploymentMode: 'solo',
  });
  // Give the run authoritative AI to step: without hostiles the hash only covers the player and the
  // weapon, and the awareness FSM / locomotion determinism would go untested.
  world.enemies.spawnWave(
    'infantry',
    2,
    { x: 0, y: 0, z: -14 },
    3,
    world.collisionWorld,
    'mission:test',
    'sq_determinism'
  );
  return world;
}

/**
 * Deterministic scripted input: walk forward, strafe, look around, and fire in short bursts.
 * `divergingTick` changes exactly one field of exactly one frame.
 */
function scriptedFrame(tick: number, divergingTick: number): PlayerInputFrame {
  const phase = tick % 60;
  const forward = phase < 20 ? 1 : phase < 40 ? 0 : -1;
  return {
    tick,
    forward: tick === divergingTick ? 0 : forward,
    right: phase < 30 ? (phase % 2 === 0 ? 1 : -1) : 0,
    lookYawDelta: phase % 7 === 0 ? 0.05 : 0,
    lookPitchDelta: phase % 13 === 0 ? -0.02 : 0,
    actionsHeldMask: phase < 6 ? ACTION_BITS.fire : 0,
    actionsPressedMask: phase === 0 ? ACTION_BITS.fire : 0,
  };
}

function runScripted(divergingTick: number): SimulationWorld {
  const world = makeWorld();
  for (let tick = 1; tick <= TICKS; tick++) {
    world.stepFixedTick(FIXED_DT, scriptedFrame(tick, divergingTick));
  }
  return world;
}

/**
 * Frame-pacing run: the same simulated duration delivered at `fps` frames per second through the
 * production accumulator shape (GameLoop.executeFrame). Returns the world after the frame budget.
 */
function runPaced(fps: number, durationSec: number): SimulationWorld {
  const world = makeWorld();
  const frameDt = 1 / fps;
  const frames = Math.round(fps * durationSec);
  let accumulator = 0;
  let tick = 1;
  for (let frame = 0; frame < frames; frame++) {
    accumulator += frameDt;
    while (accumulator >= world.clock.fixedDt) {
      world.stepFixedTick(world.clock.fixedDt, scriptedFrame(tick, -1));
      accumulator -= world.clock.fixedDt;
      tick++;
    }
  }
  return world;
}

describe('Authoritative simulation determinism', () => {
  it('produces the same state hash for two identical scripted runs', () => {
    const runA = runScripted(-1);
    const runB = runScripted(-1);

    expect(runA.clock.tickIndex).toBe(TICKS);
    expect(runB.clock.tickIndex).toBe(TICKS);
    expect(runA.computeStateHash()).toBe(runB.computeStateHash());
  });

  it('matches the recorded golden hash for the scripted run', () => {
    expect(runScripted(-1).computeStateHash()).toBe(GOLDEN_FIXED_TICK_HASH);
  });

  it('changes the hash when a single input frame differs', () => {
    const baseline = runScripted(-1);
    const diverged = runScripted(DIVERGING_TICK);

    expect(diverged.clock.tickIndex).toBe(baseline.clock.tickIndex);
    expect(diverged.computeStateHash()).not.toBe(baseline.computeStateHash());
  });

  it('observes a draw from the AI generator even when no hashed gameplay field changes', () => {
    // The AI/sensory/ballistic draws use `BallisticSolver.rng`, a generator separate from the world
    // RNG. One extra draw there can change a shot without moving any value this hash already covers,
    // which is exactly how lane W3 moved and added a draw while the golden pin stayed green.
    const world = makeWorld();
    const before = world.computeStateHash();
    world.ballistics.rng.next();
    expect(world.computeStateHash()).not.toBe(before);
  });

  it('observes a draw from every independent simulation stream', () => {
    // These streams are constant-seeded (1337 / 777 / 42) and independent of the parent state, so
    // hashing the world RNG alone does not cover weapon recoil, enemy decisions, or air-combat
    // jitter. Constant seeding means they are deterministic across runs but do not vary with the
    // world seed — a separate pre-existing property, not something this hash can fix.
    const world = makeWorld();
    const streams: SimulationRng[] = [world.weapons.rng, world.enemies.rng, world.airCombat.rng];
    for (const stream of streams) {
      const before = world.computeStateHash();
      stream.next();
      expect(world.computeStateHash()).not.toBe(before);
    }
  });

  it('does not return the untouched starting hash after simulating', () => {
    // Guards the gate itself: if computeStateHash ignored the simulated state, every comparison above
    // would pass while proving nothing.
    const simulated = runScripted(-1);
    expect(simulated.computeStateHash()).not.toBe(makeWorld().computeStateHash());
  });

  it('reaches the same hash for the same simulated duration at 30 and 120 fps', () => {
    const at30 = runPaced(30, 4);
    const at120 = runPaced(120, 4);

    // Identical fixed-tick count is the precondition: pacing may only differ in frames per tick.
    expect(at30.clock.tickIndex).toBe(at120.clock.tickIndex);
    expect(at30.computeStateHash()).toBe(at120.computeStateHash());
  });
});
