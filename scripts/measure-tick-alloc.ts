/**
 * Retained-heap per-tick diagnostic for the composed simulation world.
 *
 * The measurement lives in `src/tests/perf/tickAllocationProbe.ts` so this script and
 * `src/tests/perf/tickAllocation.test.ts` cannot drift apart: both run the identical workload with the
 * identical forced-collection estimator. This file only prints.
 *
 * Usage:
 *   bun run measure:tick-alloc
 *   bun scripts/measure-tick-alloc.ts
 *
 * Reading the output:
 *   - `sampled trimmed mean` is the gated figure: mean of the settled windows with the lowest and
 *     highest sample dropped.
 *   - `window[0]` is what this script used to report on its own (a single window straight after the
 *     warmup). It is dominated by one-off growth, so it is shown for continuity, not for gating.
 *   - Retained bytes per window are the signal. `bytes/tick` is printed for readability only: the
 *     figure is not linear in tick count, because a window carries a fixed cost of its own.
 *
 * The gate threshold in the test is calibrated for the vitest (node/V8) path, which is where it runs.
 * This script also works on Bun, which offers its own `Bun.gc`, and the runtime is printed: JSC reports
 * near-zero steady-state retention where V8 reports its own heap accounting overhead, so compare like
 * with like and never mix the two.
 */
import {
  GRENADE_INTERVAL_TICKS,
  SAMPLE_WINDOWS,
  SETTLE_WINDOWS,
  SQUAD_SIZE,
  WARMUP_TICKS,
  WINDOW_TICKS,
  formatKiB,
  measureTickAllocation,
} from '@/src/tests/perf/tickAllocationProbe';

const measurement = measureTickAllocation();

console.log('tick allocation diagnostic (retained heap, forced full GC)');
console.log(`  runtime:          ${measurement.runtime} (full GC: ${measurement.gcMethod})`);
console.log(`  world:            composed stack, ${SQUAD_SIZE} hostiles kept alive, blast every ${GRENADE_INTERVAL_TICKS} ticks`);
console.log(`  warmup:           ${WARMUP_TICKS} ticks`);
console.log(`  windows:          ${SETTLE_WINDOWS} discarded to settle, then ${SAMPLE_WINDOWS} sampled x ${WINDOW_TICKS} ticks`);
console.log(`  ticks executed:   ${measurement.ticksExecuted}`);
console.log(`  blasts / heals:   ${measurement.blastsResolved} / ${measurement.sustainEvents}`);
console.log(`  hostiles alive:   ${measurement.hostilesAliveAtEnd}/${SQUAD_SIZE}`);

const series = measurement.windowBytes
  .map((bytes, index) => `    window[${index.toString().padStart(2, ' ')}]: ${formatKiB(bytes)}`)
  .join('\n');
console.log('  retained per window:\n' + series);

console.log(`  sampled trimmed mean: ${formatKiB(measurement.trimmedMeanBytes)} (${measurement.bytesPerTick.toFixed(1)} B/tick)`);
console.log(
  `  sampled mean/median:  ${formatKiB(measurement.meanBytes)} / ${formatKiB(measurement.medianBytes)}`
);
console.log(`  sampled min/max:      ${formatKiB(measurement.minBytes)} / ${formatKiB(measurement.maxBytes)}`);
console.log(`  legacy window[0]:     ${formatKiB(measurement.windowBytes[0] ?? 0)} (unsettled, not gated)`);

if (measurement.gcMethod === 'none') {
  console.log('  WARNING: no full-GC capability on this runtime; these are live-heap numbers, not retained.');
}
console.log('  gate: src/tests/perf/tickAllocation.test.ts (512 KiB per settled window, vitest/node path).');
