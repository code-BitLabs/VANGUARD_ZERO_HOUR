# VANGUARD: ZERO HOUR — Agent Operating Guide

> **Project:** Browser 3D Tactical Squad FPS (React 19 + Three.js 0.187.0 + Zustand 5 + TypeScript 7.0.2 + Vite 8.3.8).
> **Normative Documents:** Canonical engineering constitution lives in `~/.gemini/config/AGENTS.md` and engineering standards in `~/.gemini/engineering/ENGINEERING_STANDARD.md`. This file contains project-specific architecture rules and build instructions.

---

## 1. Canonical Verification Pipeline

Every batch or PR must pass all 5 verification gates with zero errors before completion:

```bash
bun run lint         # TypeScript strict typecheck (tsc --noEmit, strict: true, noUnusedLocals: true)
bun run test:arch    # Architectural fitness tests (Rules A, A2, B, C, E, F, G, H)
bun run test         # Vitest unit, contract, regression and integration suites
bun run build        # Production Vite/Rolldown build
bun run test:e2e     # Playwright responsive & gameplay E2E verification
```

---

## 2. Layer Hierarchy & Architectural Invariants

Dependencies must flow strictly downward. Bypassing layers or introducing cycles is blocked by Rule A, A2, and B in `src/tests/architecture/architectureFitness.test.ts`:

```
Layer 0: Leaf           -> src/schemas/*, src/types/*, src/config/*
Layer 1: Foundations    -> src/core/*, src/storage/*, src/audio/*, src/effects/*
Layer 2: Environment    -> src/navigation/*, src/physics/*, src/world/*
Layer 3: Simulation     -> src/gameplay/* (MUST NOT import engine, rendering, or stores)
Layer 4: Rendering      -> src/rendering/* (Consumes simulation snapshots)
Layer 5: Composition    -> src/engine/* (GameEngine composition root, tick loop, adapters)
Layer 6: Reactive State -> src/stores/* (Zustand client stores)
Layer 7: UI Layer       -> src/ui/* (React 19 presentation)
```

### Architectural Non-Negotiables:
1. **Rule A (Strict Layering):** `gameplay/` must never import `engine/`, `rendering/`, or `stores/`. Decouple via ports in `src/gameplay/contracts/`.
2. **Rule A2 (UI Boundary):** UI components must only interact with simulation via Zustand stores or typed engine ports. Zero direct `src/ui/ -> src/gameplay/*` leaks.
3. **Rule B (Zero Cycles):** Cycle-free dependency graph across all production modules (`cycles === 0`).
4. **Rule F (Simulation Determinism):** No `Math.random()` or non-deterministic time calls in `src/gameplay/`, `src/physics/`, or `src/navigation/`. Use `SimulationRng` and `SimulationClock`.
5. **Rule H (Zero Orphans):** All source files under `src/` must be transitively reachable from entrypoints or registered workers/schemas.

---

## 3. Simulation & Runtime Invariants

- **Fixed-Step Clock:** Simulation updates at 60 Hz (`fixedDt = 1 / 60`). Frame rendering interpolates between snapshots.
- **Zero Allocations in Hot Paths:** Frame tick methods (`update()`, `fixedStep()`) must recycle scratch vectors, quaternions, and raycasters. No temporary object creation inside per-frame or per-bullet loops.
- **No Simulation in UI / No UI in Simulation:** React renders at 18 Hz or on-demand via Zustand selectors. Never invoke game loop updates from React components or Zustand store actions.
- **Safe Persistence:** Saves must pass Zod schema validation in `src/schemas/save.schema.ts`. Unknown legacy fields must be safely migrated via `src/storage/saveMigrationPipeline.ts` without data loss or crashes.

---

## 4. Engineering & Execution Discipline

1. **Investigate Before Editing:** Verify call graphs and state ownership before modifying architecture.
2. **No AI Slop or Hollow Shims:** Do not leave unused pass-through classes, dead adapters, or half-implemented patterns.
3. **Single Authoritative Source of Truth:** Do not duplicate simulation state across parallel managers.
4. **Preserve Gameplay Feel & Visual Fidelity:** All optimizations and refactorings must preserve weapon handling, AI aggression, mobile touch ergonomics, and rendering fidelity.
