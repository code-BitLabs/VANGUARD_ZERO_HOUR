import { expect, test } from '@playwright/test';

const ENGINE_READY_TIMEOUT_MS = 60_000;
const MISSION_DEPLOY_TIMEOUT_MS = 60_000;

/**
 * The only test that exercises the assembled game.
 *
 * Every other test in this repo constructs its subsystem directly, which is how ten features shipped
 * dead behind a green suite. This one deploys a real mission in a real browser through the gated
 * `window.__VANGUARD_E2E__` bridge (see `src/engine/diagnostics/EngineTestBridge.ts`), steps
 * authoritative fixed ticks, and asserts that the phase-0 seams are live.
 */
test('assembled game ticks and the phase-0 seams are live', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.goto('/?e2e=1');

  // The engine is constructed lazily on the first navigation away from the title screen, and the
  // bridge registers from the engine constructor. This is the same entry point a player uses.
  await page.getByRole('button', { name: /Play Campaign/i }).click();
  await page.waitForFunction(() => Boolean(window.__VANGUARD_E2E__), undefined, {
    timeout: ENGINE_READY_TIMEOUT_MS,
  });

  await page.evaluate(() => window.__VANGUARD_E2E__?.startMission(1, 'normal', 'solo'));
  await page.waitForFunction(() => window.__VANGUARD_E2E__?.probe().screen === 'playing', undefined, {
    timeout: MISSION_DEPLOY_TIMEOUT_MS,
  });

  const { before, probe, hash } = await page.evaluate(() => {
    const bridge = window.__VANGUARD_E2E__;
    if (!bridge) throw new Error('engine test bridge missing');
    // `evaluate` is synchronous in the page, so no requestAnimationFrame callback can interleave:
    // the tick delta below can only come from `stepTicks` driving the orchestrator's fixed step.
    const beforeStep = bridge.probe();
    bridge.stepTicks(120);
    return { before: beforeStep, probe: bridge.probe(), hash: bridge.hash() };
  });

  expect(probe.screen).toBe('playing');
  expect(probe.tickIndex).toBeGreaterThan(0);
  expect(probe.tickIndex - before.tickIndex).toBe(120);
  expect(probe.elapsedSec).toBeGreaterThan(0);
  expect(probe.deploymentMode).toBe('solo');
  expect(probe.soloDirectorTickCount).toBeGreaterThan(0);
  expect(probe.soloDirectorTickCount).toBeGreaterThanOrEqual(before.soloDirectorTickCount + 120);
  expect(probe.playerAlive).toBe(true);
  expect(Number.isFinite(hash)).toBe(true);
  expect(errors).toEqual([]);
});

/**
 * The gate's other half. Playwright serves a production build, so `isEnvDevModeAllowed()` is false
 * and only the loopback branch could admit the bridge: this pins the requirement that the query flag
 * alone is not enough to expose a mutation-capable handle.
 */
test('does not expose the engine bridge without the e2e flag', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Play Campaign/i }).click();

  // The renderer canvas is appended by the engine constructor — the same constructor that registers
  // the bridge — so its presence means registration would already have happened.
  await page.waitForFunction(() => document.querySelector('canvas') !== null, undefined, {
    timeout: ENGINE_READY_TIMEOUT_MS,
  });

  expect(await page.evaluate(() => Boolean(window.__VANGUARD_E2E__))).toBe(false);
});
