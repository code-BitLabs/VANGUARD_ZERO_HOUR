# Mission Terminal-State Authority Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every mission exactly one latched terminal outcome, dispatch defeat exactly once, and make the debrief read the director's verdict instead of a hard-coded victory.

**Architecture:** `MissionDirector` gains a `MissionOutcome` value that is latched once (victory on objective completion while alive, defeat via `recordDefeat()` when the downed window expires). `PlayerDownedCoordinator` dispatches defeat once. `EngineFrameOrchestrator` consumes `getOutcome()`, dispatches completion once per mission, and resets its flag on mission load. `SimulationWorld` stops re-queueing the terminal alert.

**Tech Stack:** TypeScript (strict, `tsc --noEmit`), vitest, zod, Three.js. Bun is the package manager.

**Spec:** `docs/superpowers/specs/2026-11-26-mission-outcome-authority.md`

## Global Constraints

- TypeScript strict mode; no `any`, no `as never`, no non-null assertions in production code.
- Do not change hot-path allocation or fixed-step ordering.
- Preserve all existing public signatures unless a task explicitly changes them.
- Run the full gate set before every commit: `bun run lint`, `bun run test:arch`, `bun run test`, `bun run build`, `bun run test:e2e`.
- One logical commit per task. Conventional Commits.
- Do not commit `.superpowers/` or `docs/` unless the user asks.

## Review Focus

These are the input classes most likely to break, and each is pinned by a test in the task that owns the code.

1. **Downed window expires, then another fixed step runs.** Defeat must dispatch exactly once, not once per step. (Task 1)
2. **Player is revived after defeat was latched.** The outcome must stay defeat; live health must never recompute it. (Task 2)
3. **All objectives complete on the same tick the player is downed.** No victory until the player is alive again. (Task 2)
4. **Two completion paths fire for one mission** (`onDefeated` and the frame orchestrator). Completion must run once. (Task 3)
5. **Mission restarts after a finished mission.** The new mission must start with no outcome and be able to finish again. (Tasks 2 and 3)

---

### Task 1: One-shot defeat dispatch

**Files:**
- Modify: `src/engine/lifecycle/PlayerDownedCoordinator.ts:46-52` (fields), `:118-124` (defeat block), `:127-137` (reset/forceState)
- Test: `src/tests/engine/playerDownedCoordinator.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `step()` continues to return `'alive' | 'downed' | 'defeated'`; `onDefeated()` is now invoked at most once per downed window.

- [ ] **Step 1: Add the failing tests**

Append inside the existing `describe('PlayerDownedCoordinator', ...)` block in `src/tests/engine/playerDownedCoordinator.test.ts`:

```ts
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
```

- [ ] **Step 2: Run the tests and confirm they fail**

Run: `bunx vitest run src/tests/engine/playerDownedCoordinator.test.ts`
Expected: FAIL — first test reports `onDefeated` called 2 times, second reports 3 times.

- [ ] **Step 3: Add the dispatch latch**

In `src/engine/lifecycle/PlayerDownedCoordinator.ts`, after `private timer = 0;` add:

```ts
  private defeatDispatched = false;
```

Replace the defeat block:

```ts
    if (this.timer <= 0) {
      this.deps.hudPublisher.publishDownedState(null, 0, true);
      this.deps.onDefeated();
      return 'defeated';
    }
```

with:

```ts
    if (this.timer <= 0) {
      this.deps.hudPublisher.publishDownedState(null, 0, true);
      if (!this.defeatDispatched) {
        this.defeatDispatched = true;
        this.deps.onDefeated();
      }
      return 'defeated';
    }
```

Replace `reset()` and `forceState()`:

```ts
  reset(): void {
    this.active = false;
    this.timer = 0;
    this.defeatDispatched = false;
  }

  forceState(active: boolean, timerSec = 0): void {
    this.active = active;
    this.timer = timerSec;
    if (!active || timerSec > 0) {
      this.defeatDispatched = false;
    }
  }
```

- [ ] **Step 4: Run the tests and confirm they pass**

Run: `bunx vitest run src/tests/engine/playerDownedCoordinator.test.ts`
Expected: PASS, all tests including the two new ones.

- [ ] **Step 5: Run the gates and commit**

```bash
bun run lint && bun run test:arch && bun run test && bun run build && bun run test:e2e
git add src/engine/lifecycle/PlayerDownedCoordinator.ts src/tests/engine/playerDownedCoordinator.test.ts
git commit -m "fix(lifecycle): dispatch mission defeat exactly once"
```

---

### Task 2: Latch the mission outcome

**Files:**
- Modify: `src/gameplay/missions/MissionDirector.ts` (type near line 62, field line 88, `reset` line 157, `restoreFromCheckpoint` line 213, `update` lines 719-735, `isMissionEnded` line 737)
- Create: `src/tests/simulation/missionOutcomeAuthority.test.ts`

**Interfaces:**
- Consumes: `MissionDirector.update(dt, playerHealth, playerArmor)` still returns `{ finished: boolean; victory: boolean }`.
- Produces:
  - `export interface MissionOutcome { readonly finished: true; readonly victory: boolean; }`
  - `public recordDefeat(): void`
  - `public getOutcome(): MissionOutcome | null`
  - `public isMissionEnded(): boolean` now means "an outcome is latched".

- [ ] **Step 1: Write the failing test file**

Create `src/tests/simulation/missionOutcomeAuthority.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { getMissionById } from '@/src/data/missions';
import { MissionAttemptContext } from '@/src/gameplay/missions/MissionCheckpoint';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';

function makeDirector(): MissionDirector {
  const attempt: MissionAttemptContext = {
    missionId: 1,
    difficulty: 'normal',
    cumulativeElapsedSec: 0,
    checkpointDeathsCount: 0,
  };
  return new MissionDirector(getMissionById(1), 'normal', attempt);
}

function completeAllObjectives(dir: MissionDirector): void {
  for (let i = 0; i < 10; i++) {
    dir.onEnemyKilled(false, 120);
  }
  dir.onDestructibleTargetDestroyed(300, 'radar_relay');
  dir.onDestructibleTargetDestroyed(300, 'radar_relay');
  dir.onAirUnitKilled(350, 'helicopter');
}

describe('MissionDirector terminal outcome', () => {
  it('does not end the mission when the player is downed', () => {
    const dir = makeDirector();

    const tick = dir.update(0.1, 0, 0);

    expect(tick.finished).toBe(false);
    expect(dir.isMissionEnded()).toBe(false);
    expect(dir.getOutcome()).toBeNull();
  });

  it('latches defeat and refuses to flip it after a revive', () => {
    const dir = makeDirector();

    dir.recordDefeat();
    expect(dir.getOutcome()).toEqual({ finished: true, victory: false });

    const revived = dir.update(0.1, 55, 25);

    expect(revived).toEqual({ finished: true, victory: false });
    expect(dir.isMissionEnded()).toBe(true);
  });

  it('does not report victory when objectives finish while the player is downed', () => {
    const dir = makeDirector();
    completeAllObjectives(dir);

    expect(dir.update(0.1, 0, 0).finished).toBe(false);

    const alive = dir.update(0.1, 55, 25);
    expect(alive).toEqual({ finished: true, victory: true });
  });

  it('latches victory once and emits the terminal alert exactly once', () => {
    const dir = makeDirector();
    completeAllObjectives(dir);
    const alert = vi.spyOn(dir, 'showAlert');

    expect(dir.update(0.1, 90, 80).victory).toBe(true);
    expect(dir.update(0.1, 90, 80).victory).toBe(true);
    expect(dir.update(0.1, 90, 80).victory).toBe(true);

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert).toHaveBeenCalledWith('MISSION COMPLETE', 5.0);
  });

  it('reset clears a latched outcome so a restart can end again', () => {
    const dir = makeDirector();
    dir.recordDefeat();

    dir.reset();

    expect(dir.isMissionEnded()).toBe(false);
    expect(dir.getOutcome()).toBeNull();
    expect(dir.update(0.1, 90, 80)).toEqual({ finished: false, victory: false });
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `bunx vitest run src/tests/simulation/missionOutcomeAuthority.test.ts`
Expected: FAIL — `dir.getOutcome is not a function`, and the downed/alert assertions fail.

- [ ] **Step 3: Add the outcome type and latch**

In `src/gameplay/missions/MissionDirector.ts`, add before `export class MissionDirector {`:

```ts
/** Terminal result of a mission. Latched once and never recomputed. */
export interface MissionOutcome {
  readonly finished: true;
  readonly victory: boolean;
}
```

Replace `private missionEnded = false;` with:

```ts
  private missionOutcome: MissionOutcome | null = null;
```

In `reset()`, replace `this.missionEnded = false;` with:

```ts
    this.missionOutcome = null;
```

In `restoreFromCheckpoint(...)`, replace `this.missionEnded = false;` with:

```ts
    this.missionOutcome = null;
```

- [ ] **Step 4: Replace the terminal logic in `update`**

Replace this block:

```ts
    if (this.missionEnded) return { finished: true, victory: playerHealth > 0 };

    if (playerHealth <= 0) {
      this.missionEnded = true;
      return { finished: true, victory: false };
    }

    const allDone = this.objectives
      .filter((o) => !o.isOptional)
      .every((o) => o.completed);
    if (allDone) {
      this.missionEnded = true;
      return { finished: true, victory: true };
    }

    return { finished: false, victory: false };
```

with:

```ts
    if (this.missionOutcome) return this.missionOutcome;

    // Player death is owned by the downed coordinator. While the bleed-out window is open the
    // mission is neither won nor lost, so a revive can still change the result.
    if (playerHealth <= 0) return { finished: false, victory: false };

    const allDone = this.objectives.every((o) => o.isOptional || o.completed);
    if (allDone) {
      this.missionOutcome = { finished: true, victory: true };
      this.showAlert('MISSION COMPLETE', 5.0);
      return this.missionOutcome;
    }

    return { finished: false, victory: false };
```

- [ ] **Step 5: Replace `isMissionEnded` and add the new methods**

Replace:

```ts
  isMissionEnded(): boolean {
    return this.missionEnded;
  }
```

with:

```ts
  isMissionEnded(): boolean {
    return this.missionOutcome !== null;
  }

  /** Latches defeat. The first terminal outcome wins; later calls are ignored. */
  public recordDefeat(): void {
    if (this.missionOutcome) return;
    this.missionOutcome = { finished: true, victory: false };
  }

  public getOutcome(): MissionOutcome | null {
    return this.missionOutcome;
  }
```

- [ ] **Step 6: Run the test and confirm it passes**

Run: `bunx vitest run src/tests/simulation/missionOutcomeAuthority.test.ts`
Expected: PASS, 5 tests.

- [ ] **Step 7: Run the gates and commit**

```bash
bun run lint && bun run test:arch && bun run test && bun run build && bun run test:e2e
git add src/gameplay/missions/MissionDirector.ts src/tests/simulation/missionOutcomeAuthority.test.ts
git commit -m "refactor(missions): latch one terminal outcome on the director"
```

---

### Task 3: Consume the outcome once in the frame orchestrator

**Files:**
- Modify: `src/engine/frame/EngineFrameOrchestrator.ts:120-132` (fields/reset), `:210-217` (completion block)
- Modify: `src/tests/engine/engineFrameOrchestrator.test.ts` (mock + returned object + new tests)

**Interfaces:**
- Consumes: `MissionDirector.getOutcome(): MissionOutcome | null`.
- Produces: completion is dispatched at most once between `reset()` calls.

- [ ] **Step 1: Add `getOutcome` to the test mock and expose it**

In `src/tests/engine/engineFrameOrchestrator.test.ts`, add to the `missionDirector` object literal:

```ts
    getOutcome: vi.fn(() => null),
```

Then change the return of `makeOrchestrator` from:

```ts
  return { orchestrator, f: f as Record<string, ReturnType<typeof vi.fn>>, deps, cueBuffer };
```

to:

```ts
  return {
    orchestrator,
    f: f as Record<string, ReturnType<typeof vi.fn>>,
    deps,
    cueBuffer,
    missionDirector,
  };
```

- [ ] **Step 2: Add the failing tests**

Append inside `describe('EngineFrameOrchestrator', ...)`:

```ts
  it('completes once with the latched victory outcome', () => {
    const { orchestrator, f, missionDirector } = makeOrchestrator();
    missionDirector.getOutcome.mockReturnValue({ finished: true, victory: true });

    orchestrator.fixedStep(1 / 60);
    orchestrator.fixedStep(1 / 60);

    expect(f.completeMission).toHaveBeenCalledTimes(1);
    expect(f.completeMission).toHaveBeenCalledWith(true);
  });

  it('completes with defeat when defeat was latched', () => {
    const { orchestrator, f, missionDirector } = makeOrchestrator();
    missionDirector.getOutcome.mockReturnValue({ finished: true, victory: false });

    orchestrator.fixedStep(1 / 60);

    expect(f.completeMission).toHaveBeenCalledWith(false);
  });

  it('allows a new mission to complete after reset', () => {
    const { orchestrator, f, missionDirector } = makeOrchestrator();
    missionDirector.getOutcome.mockReturnValue({ finished: true, victory: true });

    orchestrator.fixedStep(1 / 60);
    orchestrator.reset();
    orchestrator.fixedStep(1 / 60);

    expect(f.completeMission).toHaveBeenCalledTimes(2);
  });
```

- [ ] **Step 3: Run the tests and confirm they fail**

Run: `bunx vitest run src/tests/engine/engineFrameOrchestrator.test.ts`
Expected: FAIL — `getOutcome` is not used, so `completeMission` is never called.

- [ ] **Step 4: Add the dispatch flag and consume the outcome**

In `src/engine/frame/EngineFrameOrchestrator.ts`, add to the fields:

```ts
  private missionCompletionDispatched = false;
```

In `reset()`, add:

```ts
    this.missionCompletionDispatched = false;
```

Replace:

```ts
    if (downed === 'alive') {
      this.duckDialogueAudio(missionDirector);
      if (missionDirector.isMissionEnded()) {
        deps.completeMission(true);
        return;
      }
    }
```

with:

```ts
    if (downed === 'alive') {
      this.duckDialogueAudio(missionDirector);
      const outcome = missionDirector.getOutcome();
      if (outcome && !this.missionCompletionDispatched) {
        this.missionCompletionDispatched = true;
        deps.completeMission(outcome.victory);
        return;
      }
    }
```

- [ ] **Step 5: Run the tests and confirm they pass**

Run: `bunx vitest run src/tests/engine/engineFrameOrchestrator.test.ts`
Expected: PASS, all tests including the three new ones.

- [ ] **Step 6: Run the gates and commit**

```bash
bun run lint && bun run test:arch && bun run test && bun run build && bun run test:e2e
git add src/engine/frame/EngineFrameOrchestrator.ts src/tests/engine/engineFrameOrchestrator.test.ts
git commit -m "refactor(frame): consume the latched mission outcome once"
```

---

### Task 4: Latch defeat before completing, and reset per mission

**Files:**
- Create: `src/engine/lifecycle/missionOutcomeWiring.ts`
- Test: `src/tests/engine/missionOutcomeWiring.test.ts`
- Modify: `src/engine/GameEngine.ts:416` (`onDefeated`), `:715-720` (`finalizeMissionLoadStep`)

**Interfaces:**
- Produces: `dispatchMissionDefeat(missionDirector: MissionDefeatTarget | null, completeMission: (victory: boolean) => void): void`

- [ ] **Step 1: Write the failing test**

Create `src/tests/engine/missionOutcomeWiring.test.ts`:

```ts
import { describe, expect, it, vi } from 'vitest';
import { dispatchMissionDefeat } from '@/src/engine/lifecycle/missionOutcomeWiring';

describe('dispatchMissionDefeat', () => {
  it('latches defeat before completing', () => {
    const order: string[] = [];
    const director = { recordDefeat: () => order.push('record') };

    dispatchMissionDefeat(director, (victory) => order.push(`complete:${victory}`));

    expect(order).toEqual(['record', 'complete:false']);
  });

  it('still completes defeat when no director exists', () => {
    const complete = vi.fn();

    dispatchMissionDefeat(null, complete);

    expect(complete).toHaveBeenCalledWith(false);
  });
});
```

- [ ] **Step 2: Run the test and confirm it fails**

Run: `bunx vitest run src/tests/engine/missionOutcomeWiring.test.ts`
Expected: FAIL — cannot resolve `@/src/engine/lifecycle/missionOutcomeWiring`.

- [ ] **Step 3: Implement the ordering seam**

Create `src/engine/lifecycle/missionOutcomeWiring.ts`:

```ts
export interface MissionDefeatTarget {
  recordDefeat(): void;
}

/**
 * Defeat must be latched on the director before the debrief runs, so the debrief reads one
 * authoritative outcome. This ordering used to live in two unrelated call sites.
 */
export function dispatchMissionDefeat(
  missionDirector: MissionDefeatTarget | null,
  completeMission: (victory: boolean) => void
): void {
  missionDirector?.recordDefeat();
  completeMission(false);
}
```

- [ ] **Step 4: Wire it into GameEngine and reset frame state per mission**

In `src/engine/GameEngine.ts`, add the import near the other lifecycle imports:

```ts
import { dispatchMissionDefeat } from '@/src/engine/lifecycle/missionOutcomeWiring';
```

Replace:

```ts
      onDefeated: () => this.completeMission(false),
```

with:

```ts
      onDefeated: () =>
        dispatchMissionDefeat(this.missionDirector, (victory) => this.completeMission(victory)),
```

In `finalizeMissionLoadStep`, immediately after the `if (!restoredCheckpoint && ...)` block, add:

```ts
    // A new mission starts with no latched outcome and no dispatched completion.
    this.frameOrchestrator.reset();
```

- [ ] **Step 5: Run the test and the gates**

Run: `bunx vitest run src/tests/engine/missionOutcomeWiring.test.ts`
Expected: PASS, 2 tests.

```bash
bun run lint && bun run test:arch && bun run test && bun run build && bun run test:e2e
git add src/engine/lifecycle/missionOutcomeWiring.ts src/tests/engine/missionOutcomeWiring.test.ts src/engine/GameEngine.ts
git commit -m "fix(engine): latch defeat before the debrief and reset frame state per mission"
```

---

### Task 5: Remove the duplicate terminal alert

**Files:**
- Modify: `src/gameplay/simulation/SimulationWorld.ts:711-724`

**Interfaces:**
- Consumes: `MissionDirector.update` now emits `MISSION COMPLETE` once at latch.
- Produces: no behaviour change other than removing the per-tick cue.

- [ ] **Step 1: Delete the duplicate cue block**

In `src/gameplay/simulation/SimulationWorld.ts`, replace:

```ts
        const missionTick = this.missionDirector.update(safeDt, this.player.health, this.player.armor);
        if (this.missionDirector.subtitleText) {
          this.cueBuffer.pushUiSubtitle(this.missionDirector.subtitleText, 3.0);
        }
        if (this.missionDirector.alertText) {
          this.cueBuffer.pushUiAlert(this.missionDirector.alertText, 2.0);
        }
        if (missionTick.finished) {
          this.cueBuffer.pushUiAlert(
            missionTick.victory ? 'MISSION COMPLETE' : 'MISSION FAILED',
            5.0
          );
        }
```

with:

```ts
        this.missionDirector.update(safeDt, this.player.health, this.player.armor);
        if (this.missionDirector.subtitleText) {
          this.cueBuffer.pushUiSubtitle(this.missionDirector.subtitleText, 3.0);
        }
        if (this.missionDirector.alertText) {
          this.cueBuffer.pushUiAlert(this.missionDirector.alertText, 2.0);
        }
```

- [ ] **Step 2: Verify the string only exists in the owner**

Run:

```bash
grep -rn "MISSION COMPLETE" src --include=*.ts
```

Expected: exactly one match, in `src/gameplay/missions/MissionDirector.ts`.

- [ ] **Step 3: Run the gates and commit**

```bash
bun run lint && bun run test:arch && bun run test && bun run build && bun run test:e2e
git add src/gameplay/simulation/SimulationWorld.ts
git commit -m "refactor(sim): drop the duplicate terminal mission cue"
```

---

## Self-Review

**Spec coverage:** F1 → Task 1; F2 → Task 2; F3 → Tasks 3 and 4; F4 → Task 5. Semantics 1-5 → Task 2 tests; semantics 6 → Tasks 2 and 3 reset tests.

**Placeholder scan:** no TBDs, no "add error handling", every code step contains the exact replacement.

**Type consistency:** `MissionOutcome` is defined in Task 2 and consumed by Tasks 3 and 4; `recordDefeat()` is defined in Task 2 and consumed by Task 4; `getOutcome()` is defined in Task 2 and consumed by Task 3.

**Review Focus coverage:** all five failure modes have a named test in the task that owns the code.
