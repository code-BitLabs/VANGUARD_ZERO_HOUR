# Mission Terminal-State Authority — Design Spec

> Companion to `docs/superpowers/plans/2026-11-26-mission-outcome-authority.md`.
> Every claim below was verified against the working tree at `434d7cb`.

## Problem

A mission can only end in one of two ways: every non-optional objective completes (victory), or
the player stays downed until the bleed-out window closes (defeat). Today that decision is spread
across four places, with three different rules:

| Location | Rule | Problem |
|---|---|---|
| `MissionDirector.update` | `playerHealth <= 0` → defeat | Unreachable in production: its only caller, `SimulationWorld.advanceMissionAndEncounter`, runs it inside `if (this.player.alive)`. If a future caller ever updates while downed, it latches defeat before the downed window resolves. |
| `MissionDirector.update` | `missionEnded` → `{ finished: true, victory: playerHealth > 0 }` | Recomputes the result from **live** health instead of the recorded result. A revive after the latch reports victory. |
| `EngineFrameOrchestrator.fixedStep` | `isMissionEnded()` → `completeMission(true)` | Hard-codes victory. The director's `victory` field is discarded. Any future terminal state (extraction failure, time limit, objective failure) would be reported as a win. |
| `PlayerDownedCoordinator.step` | `timer <= 0` → `onDefeated()` | Fires on **every** subsequent step, because `active` stays true and `timer` stays 0. Only `loop.stop()` inside the debrief prevents a second dispatch. |

## Findings

### F1 — Defeat dispatch is not one-shot (confirmed, severity high, confidence high)

`PlayerDownedCoordinator.step` (`src/engine/lifecycle/PlayerDownedCoordinator.ts:118-124`):

```ts
if (this.timer <= 0) {
  this.deps.hudPublisher.publishDownedState(null, 0, true);
  this.deps.onDefeated();
  return 'defeated';
}
```

`active` is never cleared and `timer` stays `0`, so a second `step()` calls `onDefeated()` again.
`onDefeated` is wired to `GameEngine.completeMission(false)`, which writes the mission result,
campaign events, achievements and the debrief payload. A duplicate dispatch duplicates all of it.

Consequence: any extra fixed step after defeat — a queued frame, a replay driver, a future
`loop.stop()` that defers cancellation — double-commits progression.

### F2 — Mission outcome is derived, not latched (confirmed architectural defect, severity high if extended, confidence high)

`MissionDirector` stores only `missionEnded: boolean` and recomputes `victory` from the caller's
current health. The outcome of a finished mission must be immutable; it is a fact, not a function of
the next tick.

### F3 — The frame orchestrator ignores the director's verdict (confirmed architectural defect, severity medium, confidence high)

`EngineFrameOrchestrator.ts:213` calls `deps.completeMission(true)`. Victory is currently the only
reachable terminal state, so the bug is latent, but the coupling is real: the debrief does not read
the system that owns the outcome.

### F4 — Terminal alert is re-queued every tick (confirmed, severity low, confidence high)

`SimulationWorld.ts:718-723` pushes `MISSION COMPLETE` / `MISSION FAILED` into the cue buffer
whenever `missionTick.finished` is true, which is every tick after the latch. Only the immediate
`loop.stop()` hides the spam.

## Decision

Make the mission terminal state a **single latched value owned by `MissionDirector`**, and make
every consumer read it.

### Semantics (authoritative)

1. Reaching `0` health does **not** end the mission. The downed window owns death; a revive can
   still change the result.
2. The bleed-out window closing is the only defeat trigger. It dispatches once.
3. Completing every non-optional objective **while alive** latches victory.
4. The first terminal outcome wins and is never overwritten.
5. The debrief receives `outcome.victory` from the director, never a hard-coded `true`.
6. A mission restart clears the outcome and allows a new terminal state.

### Options considered

- **Keep the status quo and only add an idempotency guard in the debrief.** Rejected: it hides the
  second dispatch without fixing the "who owns the outcome" problem, and the director still reports
  a result derived from live state.
- **Move outcome ownership into a new `MissionOutcomeService`.** Rejected: the director already owns
  objectives, score and checkpoint state; a second service would split one invariant across two
  lifetimes for no measured benefit.
- **Latch the outcome in `SimulationWorld`.** Rejected: the simulation layer is presentation-adjacent
  orchestration; the mission rules already live in `MissionDirector` and are unit-testable there.
- **Chosen:** extend `MissionDirector` with `MissionOutcome`, `recordDefeat()` and `getOutcome()`;
  make defeat dispatch one-shot; consume the outcome in the frame orchestrator behind a per-mission
  dispatch flag.

### Rejected alternative: let `MissionDirector.update` keep the health branch

Keeping it would preserve an unreachable branch whose semantics contradict the design (latching
defeat before the downed window resolves). Dead branches with wrong rules are how future bugs are
manufactured; remove it.

## Affected files

- `src/gameplay/missions/MissionDirector.ts` — outcome type, latch, `recordDefeat`, `getOutcome`.
- `src/engine/lifecycle/PlayerDownedCoordinator.ts` — one-shot defeat dispatch.
- `src/engine/frame/EngineFrameOrchestrator.ts` — consume the outcome, dispatch once, reset per mission.
- `src/engine/GameEngine.ts` — latch defeat before completing; reset frame state on mission load.
- `src/engine/lifecycle/missionOutcomeWiring.ts` — new, testable defeat ordering seam.
- `src/gameplay/simulation/SimulationWorld.ts` — delete the duplicate terminal cue.
