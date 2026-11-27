/**
 * Retained-heap probe for the fixed-tick simulation stack.
 *
 * ## Why this exists
 *
 * Sampling `heapUsed` around a tick loop without forcing collection measures *when the collector
 * happened to run*, not what the simulation retained. That reported 527 / 528 / 420 bytes/tick — a
 * ~20 % run-to-run spread that could not gate anything (audit item R34).
 *
 * The probe forces a full synchronous collection on both sides of every sample, so the numbers below
 * are *retained* heap. The run is one warmup, then fixed windows of identical work:
 *
 *   window[0 .. SETTLE_WINDOWS)   discarded. One-off growth (JIT metadata, lazily built caches) is
 *                                 larger than the steady-state signal and takes ~8-10 windows to
 *                                 flatten; without this phase the number reports warmup.
 *   window[SETTLE_WINDOWS .. ]    sampled. `trimmedMeanBytes` over these is the gated figure.
 *
 * ## The workload, and why the squad is healed
 *
 * The original diagnostic claimed "8 hostiles" but 8 hostiles at 82 health take 8 damage every 30
 * ticks from the blast at the origin, so the squad was wiped at ~tick 500 — inside the first window.
 * Every window after that measured an almost empty world, which is why the old figure was suspiciously
 * stable and why it could not see an AI or combat allocation regression at all.
 *
 * Restoring a hostile's health when it drops below 30 % keeps the population at 8 for the whole run
 * without spawning: the blasts still land, and damage, armor, hit classification and death-adjacent
 * state still run. Respawning units instead would build a soldier rig per new hostile, putting a large
 * non-simulation allocation inside every window, and shelling the whole run to keep them alive would
 * change what the window exercises.
 *
 * ## Collectors
 *
 * Bun exposes a synchronous full GC (`Bun.gc(true)`). Node/V8 keeps `global.gc` private unless the
 * process started with `--expose-gc`, so the probe extracts it through `node:v8` + `node:vm`, which is
 * the only non-invasive way to get a real full GC inside the existing vitest suite. Both paths are
 * capability-guarded: with no collector the probe reports `gcMethod: 'none'` and callers must treat the
 * numbers as live (non-retained) heap, never as a gate.
 *
 * Bun/JSC and Node/V8 do not agree on the steady-state figure (JSC reports ~0, V8 reports the heap's own
 * accounting overhead), so the runtime is part of the result: compare like with like.
 */
import process from 'node:process';
import v8 from 'node:v8';
import vm from 'node:vm';

import { buildComposedWorld } from '@/src/tests/composition/SimulationCompositionHarness';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import type { ExplosionEvent } from '@/src/gameplay/combat/ProjectileManager';

export const FIXED_DT = 1 / 60;
/** Unchanged from the original diagnostic: keeps first-pass JIT bookkeeping out of the windows. */
export const WARMUP_TICKS = 600;
/** Unchanged from the original diagnostic: the tick count the reported number has always used. */
export const WINDOW_TICKS = 3000;
export const GRENADE_INTERVAL_TICKS = 30;
export const SQUAD_SIZE = 8;
export const GRENADE_DAMAGE = 8;
export const GRENADE_RADIUS = 6;
const SQUAD_SPAWN_RADIUS = 3;
/**
 * Health floor that keeps the squad alive. At or below this fraction of max health a hostile is
 * restored, so the measured population never collapses (see the header).
 */
const HEAL_FLOOR_FRACTION = 0.3;
/** Discarded windows. The measured series flattens after roughly eight. */
export const SETTLE_WINDOWS = 10;
/**
 * Sampled windows. `trimmedMeanBytes` over these is the gated figure. Fifteen rather than ten because
 * the ten-window estimate still ranged over 8.5-10.4 % across independent five-run sets; fifteen brings
 * the same measurement to 4.4 % for about a second of extra runtime.
 */
export const SAMPLE_WINDOWS = 15;

type FullGc = (force?: boolean) => void;

export type GcMethod = 'Bun.gc' | 'exposed-gc' | 'none';

export interface TickAllocationMeasurement {
  readonly runtime: string;
  readonly gcMethod: GcMethod;
  readonly warmupTicks: number;
  readonly windowTicks: number;
  readonly settleWindows: number;
  readonly ticksExecuted: number;
  /** Blasts routed through the damage chain; proves the combat path ran. */
  readonly blastsResolved: number;
  /** Health restorations applied to keep the squad from being wiped. */
  readonly sustainEvents: number;
  readonly hostilesAliveAtEnd: number;
  /** Retained bytes across every window, in order. Index 0 is the unsettled window. */
  readonly windowBytes: readonly number[];
  /** The windows the gate is computed from. */
  readonly sampledBytes: readonly number[];
  /**
   * Mean of the sampled windows after dropping the single lowest and single highest. Gated value:
   * the plain mean is skewed by one bad collection and the median of ten jumps between adjacent
   * bands, so neither is as stable run to run.
   */
  readonly trimmedMeanBytes: number;
  readonly meanBytes: number;
  readonly medianBytes: number;
  readonly minBytes: number;
  readonly maxBytes: number;
  /** Trimmed mean expressed per tick, for readability only: retention is not linear in tick count. */
  readonly bytesPerTick: number;
}

function isCallable(value: unknown): value is FullGc {
  return typeof value === 'function';
}

/**
 * A full, synchronous collection, or `null` when the runtime will not give us one. Never throws: this
 * also runs as a diagnostic script on runtimes without an exposed collector.
 */
function resolveFullGc(): { gc: FullGc; method: Exclude<GcMethod, 'none'> } | null {
  const bunGlobal: unknown = Reflect.get(globalThis, 'Bun');
  if (typeof bunGlobal === 'object' && bunGlobal !== null) {
    const bunGc: unknown = Reflect.get(bunGlobal, 'gc');
    if (isCallable(bunGc)) {
      return { gc: (force) => bunGc.call(bunGlobal, force), method: 'Bun.gc' };
    }
  }

  const globalGc: unknown = Reflect.get(globalThis, 'gc');
  if (isCallable(globalGc)) {
    return { gc: (force) => globalGc.call(globalThis, force), method: 'exposed-gc' };
  }

  try {
    v8.setFlagsFromString('--expose-gc');
    const extracted: unknown = vm.runInNewContext('gc');
    if (isCallable(extracted)) {
      return { gc: (force) => extracted.call(null, force), method: 'exposed-gc' };
    }
  } catch {
    // No collector on this runtime; callers degrade to live-heap numbers.
  }
  return null;
}

export function heapUsedBytes(): number {
  return process.memoryUsage().heapUsed;
}

function diagnosticGrenade(x: number, y: number, z: number): ExplosionEvent {
  return {
    explosiveId: 'grenade_shell',
    category: 'grenade',
    x,
    y,
    z,
    innerRadius: 1.5,
    radius: GRENADE_RADIUS,
    damage: GRENADE_DAMAGE,
    falloffExponent: 1.3,
    vehicleDamageMultiplier: 1.2,
    destructionPower: 1.3,
    fromPlayer: true,
    sourceUnitId: 'player',
    sourceSquadId: 'player',
    sourceDomain: 'ground',
  };
}

function describeRuntime(): string {
  const bunVersion: unknown = Reflect.get(process.versions, 'bun');
  if (typeof bunVersion === 'string') return `bun ${bunVersion}`;
  return `node ${process.versions.node}`;
}

export function meanOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < values.length; i++) total += values[i] ?? 0;
  return total / values.length;
}

export function medianOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] ?? 0;
  const lower = sorted[middle - 1] ?? 0;
  const upper = sorted[middle] ?? 0;
  return (lower + upper) / 2;
}

/** Mean after dropping the single lowest and single highest value; needs at least three samples. */
export function trimmedMeanOf(values: readonly number[]): number {
  if (values.length < 3) return meanOf(values);
  const sorted = [...values].sort((a, b) => a - b);
  return meanOf(sorted.slice(1, sorted.length - 1));
}

function aliveHostiles(world: SimulationWorld): number {
  let alive = 0;
  const units = world.enemies.getUnits();
  for (let i = 0; i < units.length; i++) if (units[i].alive) alive += 1;
  return alive;
}

/** Restores hostiles that fell to the health floor. Returns how many were restored. */
function sustainSquad(world: SimulationWorld): number {
  let restored = 0;
  const units = world.enemies.getUnits();
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (unit.alive && unit.health <= unit.maxHealth * HEAL_FLOOR_FRACTION) {
      unit.health = unit.maxHealth;
      restored += 1;
    }
  }
  return restored;
}

/**
 * Runs the fixed workload and reports retained heap per window. The world is built, warmed and
 * disposed inside this call, so repeated invocations cannot share state.
 */
export function measureTickAllocation(): TickAllocationMeasurement {
  const collector = resolveFullGc();
  const collect = (): void => {
    collector?.gc(true);
  };

  const composed = buildComposedWorld({ deploymentMode: 'solo' });
  try {
    const world = composed.world;
    world.enemies.spawnWave(
      'infantry',
      SQUAD_SIZE,
      { x: 0, y: 0, z: 0 },
      SQUAD_SPAWN_RADIUS,
      world.collisionWorld,
      'mission:diagnostic',
      'sq_diagnostic'
    );

    let tickIndex = 0;
    let blastsResolved = 0;
    let sustainEvents = 0;
    /** One fixed tick; every GRENADE_INTERVAL_TICKS also routes a blast through the damage chain. */
    const runTick = (): void => {
      if (tickIndex % GRENADE_INTERVAL_TICKS === 0) {
        world.combatDamage.handleExplosionEvent(diagnosticGrenade(0, 0, 0));
        blastsResolved += 1;
      }
      world.stepFixedTick(FIXED_DT);
      tickIndex += 1;
      sustainEvents += sustainSquad(world);
    };

    for (let i = 0; i < WARMUP_TICKS; i++) runTick();

    const windowBytes: number[] = [];
    for (let window = 0; window < SETTLE_WINDOWS + SAMPLE_WINDOWS; window++) {
      collect();
      const beforeBytes = heapUsedBytes();
      for (let i = 0; i < WINDOW_TICKS; i++) runTick();
      collect();
      windowBytes.push(heapUsedBytes() - beforeBytes);
    }

    const sampledBytes = windowBytes.slice(SETTLE_WINDOWS);
    const trimmedMeanBytes = trimmedMeanOf(sampledBytes);

    return {
      runtime: describeRuntime(),
      gcMethod: collector?.method ?? 'none',
      warmupTicks: WARMUP_TICKS,
      windowTicks: WINDOW_TICKS,
      settleWindows: SETTLE_WINDOWS,
      ticksExecuted: tickIndex,
      blastsResolved,
      sustainEvents,
      hostilesAliveAtEnd: aliveHostiles(world),
      windowBytes,
      sampledBytes,
      trimmedMeanBytes,
      meanBytes: meanOf(sampledBytes),
      medianBytes: medianOf(sampledBytes),
      minBytes: Math.min(...sampledBytes),
      maxBytes: Math.max(...sampledBytes),
      bytesPerTick: trimmedMeanBytes / WINDOW_TICKS,
    };
  } finally {
    composed.dispose();
  }
}

export function formatKiB(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KiB`;
}
