/**
 * GATE (audit R34): steady-state retained heap per 3000-tick window of the composed simulation.
 *
 * ## What this gates
 *
 * Not "how much the collector happened to leave behind". The probe forces a full synchronous
 * collection on both sides of every window, so the number is *retained* heap: what the simulation
 * still holds. The old estimator reported 527 / 528 / 420 bytes/tick — ~20 % spread, ungatable. The
 * retained figure spreads < 10 % across runs.
 *
 * The workload changed in one respect, because it was not doing what it claimed: eight hostiles at 82
 * health take 8 damage every 30 ticks and were wiped at ~tick 500, so every window after the first
 * 17 % measured an almost empty world (and could not see an AI or combat allocation regression at all).
 * Hostiles now have health restored when they drop below 30 %, keeping the population at 8 for the whole
 * run without spawning. Blast cadence, damage, squad size, warmup and window length are unchanged.
 *
 * Gated figure: the trimmed mean (drop the lowest and highest sample) of fifteen settled windows of
 * 3000 ticks each, after a 600-tick warmup and ten discarded windows. The settle phase is required —
 * one-off growth (JIT metadata, lazily built caches) is larger than the steady-state signal and takes
 * ~8-10 windows to flatten, so measuring earlier reports warmup rather than allocation rate.
 *
 * Both the estimator and the sample count were chosen from measurement, not taste:
 *   - ten samples: spread 8.5 % and 10.4 % over two independent five-run sets — too close to the bar;
 *   - fifteen samples: 4.4 % over six runs, and the median of fifteen (8.2 %) is also now usable.
 *
 * ## Independent runs of the gated figure (node, current main)
 *
 * Fifteen-window trimmed mean, six runs:
 *   237.8 KiB   230.6 KiB   230.9 KiB   241.1 KiB   237.4 KiB   238.1 KiB
 *
 * Exact bytes of the same runs: 243,476 / 236,157 / 236,477 / 246,873 / 243,090 / 243,842
 * Spread = (246,873 - 236,157) / 243,283 = 4.4 % of the median.
 *
 * (Ten-window runs recorded before the sample count was raised: 235,504 / 241,355 / 256,704 / 249,572 /
 * 248,682 and 234,662 / 238,729 / 255,302 / 230,510 / 245,078, i.e. 8.5 % and 10.4 %.)
 *
 * ## Threshold
 *
 * 512 KiB per window (524,288 B), i.e. ~2.1x the highest measured run. The headroom is deliberate: this
 * runs in CI where the V8 heap baseline, node version and machine speed differ, and a flaky gate gets
 * deleted rather than fixed. Sensitivity was measured, not assumed: injecting one retained three-field
 * object per tick (62 B/tick of real retention) into the same estimator moved it from 240.5 KiB to
 * 493.2 KiB, so this threshold still fires on a sustained regression of ~94 B/tick or more.
 *
 * ## What a failure means
 *
 * Something now retains memory per tick that did not before. Run `bun run measure:tick-alloc` for the
 * full per-window series. Do not raise the threshold to make it pass: retained-growth regressions are
 * exactly what this gate exists to catch.
 */
import { describe, expect, it } from 'vitest';

import {
  GRENADE_INTERVAL_TICKS,
  SAMPLE_WINDOWS,
  SETTLE_WINDOWS,
  SQUAD_SIZE,
  WARMUP_TICKS,
  WINDOW_TICKS,
  formatKiB,
  measureTickAllocation,
} from './tickAllocationProbe';

/** 512 KiB per 3000-tick window. See the threshold notes above before changing this. */
const MAX_RETAINED_BYTES_PER_WINDOW = 512 * 1024;

describe('tick allocation gate (R34)', () => {
  it(
    'retains no more than 512 KiB per 3000-tick window in steady state',
    () => {
      const measurement = measureTickAllocation();
      const series = measurement.windowBytes.join(', ');
      const detail =
        `runtime=${measurement.runtime} gc=${measurement.gcMethod} windows(B)=[${series}] ` +
        `trimmedMean=${measurement.trimmedMeanBytes} mean=${measurement.meanBytes} ` +
        `median=${measurement.medianBytes} min=${measurement.minBytes} max=${measurement.maxBytes} ` +
        `hostilesAlive=${measurement.hostilesAliveAtEnd} sustainEvents=${measurement.sustainEvents}`;

      // Without a forced collector this measures live heap and would report a different quantity; fail
      // loudly rather than silently gating the wrong thing.
      expect(
        measurement.gcMethod,
        `no full-GC capability, cannot measure retained heap. ${detail}`
      ).not.toBe('none');

      // Guard the workload: a loop that exits early, a collapsed squad or a blast path that stopped
      // running would make the gate pass for the wrong reason.
      expect(measurement.ticksExecuted, detail).toBe(
        WARMUP_TICKS + (SETTLE_WINDOWS + SAMPLE_WINDOWS) * WINDOW_TICKS
      );
      expect(measurement.hostilesAliveAtEnd, detail).toBe(SQUAD_SIZE);
      expect(measurement.blastsResolved, detail).toBe(
        Math.ceil(measurement.ticksExecuted / GRENADE_INTERVAL_TICKS)
      );
      expect(measurement.sustainEvents, detail).toBeGreaterThan(0);
      expect(measurement.sampledBytes.length, detail).toBe(SAMPLE_WINDOWS);

      expect(
        measurement.trimmedMeanBytes,
        `retained heap per ${WINDOW_TICKS}-tick window exceeded ` +
          `${formatKiB(MAX_RETAINED_BYTES_PER_WINDOW)}: ${detail}`
      ).toBeLessThanOrEqual(MAX_RETAINED_BYTES_PER_WINDOW);
    },
    60_000
  );
});
