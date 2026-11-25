# VANGUARD: ZERO HOUR — Authoritative Architecture & Modernization Roadmap (`Phases R1–R6`)

**Document Status:** Authoritative Pre-Release Redesign (`2026-11-25`, grounded in `HEAD: 6c039ca` — supersedes prior `Phases 0–8` drafts).  
**Full Reassessment & Audit Package:** [`vanguard_roadmap_redesign_plan.md`](file:///home/tanzim/.gemini/antigravity/brain/8b3b3dc1-ddce-485b-ab7f-d874199d229a/vanguard_roadmap_redesign_plan.md) *(contains all 11 redesign deliverables, exact edge-case failure matrix `EC-01..EC-20`, and answers to the 14 architecture questions)*.  
**Historical Snapshot Reference:** [`CODEBASE_ARCHITECTURE_AUDIT.md`](./CODEBASE_ARCHITECTURE_AUDIT.md) *(pre-Phase 1–2 baseline; treat file paths and Phase 0–2 gap claims as historical unless verified against the working tree)*.

---

## 1. Verified Baseline & Engineering Mandate

- **Verified Working Tree (`HEAD: 6c039ca` + untracked `MissionSessionController.ts`):** `286` `.ts`/`.tsx` files (`117,862` LOC).
  - **Passed Phases 1–2 Gains:** Domain consolidation (`src/campaign/`, `src/rendering/`, `src/physics/`, `src/ui/features/*`), `0` static cycles (`Rule B`), leaf `src/schemas/` (`0` `data/` imports), `SaveManager` atomic checksummed envelope, `SettingsDraftBuffer` category merge.
  - **Live Failures & Split-Brain State:** `tsc --noEmit` currently **fails** (`TS2305` on untracked `MissionSessionController.ts`); `SimulationWorld` (`578` LOC) and `PresentationCueBuffer` remain isolated in tests while `GameEngine.ts` (`3,514` LOC, `48` imports, all `6` Zustand stores) still runs its inline loop and `GameLoop.scheduleAI(rawDt)` still ticks outside fixed substeps; `e2e/responsive-and-gameplay.spec.ts` asserts deleted Campaign UI selectors; verified live bugs/leaks remain active across `GameEngine:2609`, `MusicSynthWorkerClient.dispose()`, `AssetManager`, `ExplosiveManager`, `FirstPersonAnimationGraph:251`, `EnemyManager.navPathInbox`, `WeaponSystem`, `safeStorage`, `settingsStore`, and `saveMigrationPipeline`.
- **Non-Negotiable Execution Rules:**
  1. **Same-Commit Cutover:** Every replacement (`SimulationWorld` wiring, `WorldScenePresenter`, `WorldBuildOutput`, HUD splits) must delete and retire the superseded code path in the exact same commit. No parallel dead-end islands.
  2. **Cohesion Over Arbitrary LOC Ceilings:** Split files only when distinct responsibilities, lifecycles, or bundle boundaries justify it (`ENGINEERING_STANDARD.md` §5.1).
  3. **Measured Performance & Edge-Case Safety:** No optimization claim without before/after Chrome traces/`renderer.info` measurements; protect all async abort, context-loss, capture-loss, and partial-corruption boundaries.

---

## 2. Target Architecture (`Modular Monolith` + Headless Kernel + Presenters)

```mermaid
flowchart TB
    subgraph L8["Layer 8: Feature-Sliced React 19 UI (src/ui/*)"]
        UI["title | campaign | armory | settings | hud (region-split) | touch (DOM-ref drag) | overlays | debug"]
        HostCtx["EngineHostContext -> Full GameCommandPort"]
    end

    subgraph L7["Layer 7: Thin Zustand 5 Stores (src/stores/*)"]
        Stores["uiStore | settingsStore | audioSettingsStore | gameSessionStore (pure DTOs) | missionSelectionStore | progressionStore"]
    end

    subgraph L6["Layer 6: Host Shell & Presenters (src/engine/* + src/rendering/*)"]
        Engine["GameEngine (Composition Root & Loop Host)"]
        Loop["GameLoop (Pure Fixed-Step 60Hz Scheduler incl. AI; Stops Render on Context Loss)"]
        Session["MissionSession (Unified Async Load, Checkpoint, IResettable[] Registry)"]
        Presenters["WorldScenePresenter | AudioPresenter | HudSnapshotPublisher (Read-Only) | DebugTelemetryPublisher"]
    end

    subgraph L5["Layer 5: Headless Fixed-Step Kernel (src/gameplay/* — Zero THREE.Scene/Audio/VFXPool/Stores)"]
        SimWorld["SimulationWorld (1/60s Authoritative Pipeline + Derived SimulationRng + InputActionRouter)"]
        Cues["PresentationCueBuffer (Bounded Ring VFX + Coalesced Audio + UiFeed)"]
        Actors["PlayerMotor FSM | WeaponSim + FSM | EnemyAi FSM | StepRangedCombatantCycle | Missions | Vehicles | Squad"]
    end

    subgraph L04["Layers 0–4: Foundations, Content, Persistence, Physics, Workers & World"]
        World["src/world/ (MapAssemblyPipeline -> WorldBuildOutput PODs + ScopedVisualPalette 'pool:rigs')"]
        Infra["src/physics/ (Sealed CollisionWorld, rayMath + 2D DDA) | src/workers/ (Bounded WorkerBridge) | src/audio/ | src/effects/"]
        Domain["src/campaign/ (Pure Meta Services) | src/storage/ (SaveManager + Migrations + SettingsDraftBuffer)"]
        Base["src/data/ (Open Branded Type Objects & Registries) | src/core/ | src/schemas/ (100% Pure Zod)"]
    end

    UI -->|"Narrow Selectors (useShallow)"| Stores
    UI -->|"All Engine Commands"| HostCtx
    HostCtx --> Engine
    Stores --> Domain
    Engine --> Session
    Engine --> Loop
    Loop -->|"1/60s stepFixedTick"| SimWorld
    Engine -->|"1x/frame pull state + drain"| Presenters
    Presenters --> Cues
    Presenters --> Infra
    Presenters -->|"Throttled/Nullable DTOs"| Stores
    SimWorld --> Actors
    SimWorld --> Cues
    Actors --> Infra
    Actors --> Base
    Session -->|"Hydrates WorldBuildOutput"| World
    World --> Base
    World --> Infra
```

### Target Dependency & Pattern Rules
- **Closed Layer DAG (`architectureFitness.test.ts`):** `schemas` $\to$ `core`/`navigation` $\to$ `data` $\to$ `campaign`/`storage`/`physics`/`workers`/`audio`/`effects` $\to$ `world` $\to$ `gameplay` $\to$ `rendering`/`engine` $\to$ `stores` $\to$ `ui`. Scans dynamic `import()` and `new Worker(...)` alongside static `import`/`export`. Zero `ui -> gameplay/audio/rendering/physics/engine` imports; `STORES_TO_GAMEPLAY_ALLOWLIST` and non-adapter `ENGINE_TO_STORES_ALLOWLIST` burned to `0`.
- **Hybrid OOP + Selective DOD:** Retain `TypedArray` SoA pools in `navigationCore`, `SpatialHash`, `SurfaceDecalManager`, `VFXPool`, `EnemySeparationGrid`, `PerformanceGovernor`/`Monitor`; keep cohesive simulation objects + monomorphic fields for `<40` dynamic enemies, rendered via `WorldScenePresenter` rig sync (`pool:rigs`). Reject full ECS, double-dispatch `Visitor`, `Decorator` over weapon hyperbolics, and speculative plugin VMs.
- **Pragmatic Pattern Fit:** Tagged-union FSMs (`PlayerMotor`, `WeaponActionFsm`, `EnemyAiFsm`, `KeybindCaptureState`), compositional `stepRangedCombatantCycle`, open capability registries (`WeaponArchetypeRegistry`, `EnemyArchetypeRegistry`, `MissionPackRegistry`), bounded `ExplosionDamageMediator`, `IWeaponViewPresenter` bridge, and imperative DOM refs for `60–120 Hz` touch input.

---

## 3. Redesigned Modernization Sequence (`Phases R1–R6`)

*(Ordered strictly by build/test integrity, runtime ownership dependencies, and regression risk.)*

```mermaid
flowchart LR
    R1["Phase R1: Emergency Stabilization, Strict TS, Test & Doc Baseline"] --> R2["Phase R2: Runtime Loop, Input & Authoritative SimulationWorld Convergence"]
    R2 --> R3["Phase R3: Presentation Separation & GPU/Audio Resource Lifecycle"]
    R3 --> R4["Phase R4: Gameplay FSMs, AI Unification & Open Content Registries"]
    R4 --> R5["Phase R5: WorldBuildOutput Boundary, Sealed Physics & Profiled DOD Pass"]
    R5 --> R6["Phase R6: React 19 UI Isolation, Bundles, A11y & Release Gate"]
```

---

### Phase R1 — Emergency Stabilization, Dead Stub Removal, Strict TS & Baseline Gates
- **Objective:** Restore green `tsc` and Playwright E2E baselines, fix active leaks/runtime/persistence bugs, lock in `"strict": true` + `"noUnusedLocals": true`, close fitness-gate blind spots, and trim doc bloat.
- **Batch R1A (Dead WIP Cleanup & Critical Bugfixes):**
  - Remove broken untracked `src/engine/lifecycle/MissionSessionController.ts`, dead `ScenePresentationAdapter.ts`, `UiTelemetryAdapter.ts`, `src/engine/input/InputActionRouter.ts` shim, and unused `AudioPresentationAdapter.drainPresentationAudio()`; strip dead adapter fields from `GameEngine.ts`.
  - Fix verified runtime & persistence bugs (`EC-01`..`EC-07`, `EC-16`..`EC-18` in [`vanguard_roadmap_redesign_plan.md`](file:///home/tanzim/.gemini/antigravity/brain/8b3b3dc1-ddce-485b-ab7f-d874199d229a/vanguard_roadmap_redesign_plan.md)):
    - `GameEngine.ts:2609` per-frame `buildSupplyCrate()` GPU/resource leak after pod exhaustion.
    - `MusicSynthWorkerClient.dispose()` synchronous 32s PCM synthesis freeze + channel length checks.
    - `AssetManager.getPbrTextureBundle()` true O(1) LRU move-to-back & cap eviction (fixing wrong UV repeats & unbounded map growth).
    - `ExplosiveManager` recursive cascade deduplication (eliminating double-hit on ejected vehicle occupants) + fallout damage on vehicles/squad.
    - `FirstPersonAnimationGraph:251` normal reload completion false-interrupt & unreachable `'LANDING'` state.
    - `WeaponSystem` carried-slot mouse wheel cycling, `!inVehicle && player.alive` guards on `Digit1..9`, `dist > 1e-4` lock-on `NaN` guard, and `hasAnyHeavyOrdnanceAmmo()` carried-kit filtering.
    - `EnemyManager.navPathInbox` clear on `clear()` + async worker `navEpoch` guard.
    - Gate `window.__VANGUARD_PERF_PROBE__` behind `isEnvDevModeAllowed()`; fix `safeStorage` write-fallback coherence, `settingsStore.resetDefaults()` audio sync, and `saveMigrationPipeline`/`missionSelectionStore` `__proto__` + per-item quarantine.
- **Batch R1B (Early TS Strictness, Fitness Hardening, E2E & Docs Diet):**
  - Enable `"strict": true` (`tsconfig.json`), clean `66` dead symbols, and enable `"noUnusedLocals": true`.
  - Fix `HudSnapshotPublisher.ts:20` static `MapBuilder` import; update `e2e/responsive-and-gameplay.spec.ts` to current 4-step `CampaignScreen` selectors; harden `architectureFitness.test.ts` (dynamic imports/workers, `world`/`storage`/`workers`/`ui`/`root` rules, `ui -> gameplay` ratchet list, `Rule F` across `physics`/`navigation`, zero-orphan check).
  - Compact root `AGENTS.md` (`<= 120` lines VANGUARD-specific) and replace stale `CHECKPOINT.md` / legacy references with concise `docs/architecture.md`.
- **Verification:** `bun run lint` (`0` errors under `strict` + `noUnusedLocals`), failing-then-passing regression tests for all fixed bugs, green `bun run test`, `test:arch`, `test:e2e`, `vite build`.

---

### Phase R2 — Runtime Loop, Input Pipeline & Authoritative `SimulationWorld` Convergence
- **Objective:** Replace `GameEngine`'s inline loop with ONE authoritative fixed-step `SimulationWorld`, move `GameLoop` AI scheduling strictly inside `1/60s` substeps, eliminate input/camera/RNG/context-loss races, and enforce `GameCommandPort`.
- **Batch R2A (Input, Clock, RNG & Context-Loss / Pause Races):**
  - Cache `InputManager.getGamepad()` 1×/tick (`65+ -> 1` IPC/tick); disambiguate `KeyC`/`KeyV`/`KeyE`/`Space` action collisions; pass `isAds` & capture `hadManualLookInput` before delta consumption; route `GameEngine` raw key polls through `InputActionRouter`; stop multi-substep `endFrame()` input drops; merge duplicate `VehicleControlInput`.
  - Move `GameLoop.scheduleAI` inside `while (accumulator >= fixedDt)`; strip `rng.next()` and FOV double-lerp out of `PlayerController.syncCamera` render path; call `loop.stop()` on `webglcontextlost` + `try/catch` in `Renderer.disposePostProcessing`; resolve `Escape` + `pointerlockchange` toggle race; propagate `AbortSignal` into `MissionLifecycleLoader.resolvePopulator` & preserve cancelling screen (`title` vs `campaign`).
- **Batch R2B (Live `SimulationWorld` + `MissionSession` + `GameCommandPort` Cutover):**
  - Complete `SimulationWorld` (`MissionDirector`, `EncounterDirector`, `SoloEncounterDirector`, full `SustainmentContext`, live `friendlySquad` enemy/vehicle targets, `CargoLiftManager` squad proxies, unconditional vehicle-safe player tick, full checkpoint state; update `ReplayRunner` to use `world.computeStateHash()` + real `totalKills`).
  - Unify async loading, checkpoint snapshots, `workerBridge.invalidatePending()`, destructible restoration, and uniform `IResettable[]` reset inside cohesive `MissionSession`, retiring `CheckpointCoordinator.ts` and `GameEngine.clearWorldState()` in the **same commit**.
  - Step `SimulationWorld.stepFixedTick` cleanly inside live `GameEngine`; expand and enforce `GameCommandPort` via `EngineHostContext` (eliminating `App.tsx` reach-throughs & render-time `engineRef` reads); move telemetry DTO interfaces out of `gameplay/` (`STORES_TO_GAMEPLAY_ALLOWLIST = 0`).
- **Verification:** Live `GameEngine` lifecycle/abort/context-loss integration suite; headless Node `simulationDeterminismAndParity.test.ts` proving identical `computeStateHash()` across `30` vs `60` vs `120 Hz` (with vehicles, grenades, squad, objectives, checkpoints).

---

### Phase R3 — Strict Presentation Separation & GPU / Audio Resource Lifecycle
- **Objective:** Remove all `THREE.Scene`, procedural mesh/light builders, `AudioManager`, and `VFXPool` dependencies from `src/gameplay/`, route bursts through priority-bounded `PresentationCueBuffer` + presenters, and fix GPU/Audio/VFX leaks.
- **Batch R3A (`PresentationCueBuffer`, Scene/Audio Presenters & Read-Only HUD):**
  - Upgrade `PresentationCueBuffer` to fixed oldest-overwrite VFX ring (+ drop telemetry), `(soundId, 4m bucket)` audio coalescing, and UI reference clearing.
  - Extract `WorldScenePresenter` + `IWeaponViewPresenter` (`WeaponViewModels`, `OperatorArmRig`, sniper laser, explosive/pickup/crate meshes, `CargoLift` visual sync) and `AudioPresenter`; extract bounded `ExplosionDamageMediator` from `ExplosiveManager`.
  - Make `HudSnapshotPublisher` strictly read-only with nullable `activeVehicle`/`activeBoss`, `<= 10 Hz` downed throttling, `1×/frame` coalesced hit feedback; close `ENGINE_TO_STORES_ALLOWLIST` outside adapters.
- **Batch R3B (GPU, VFX & Audio Resource Hardening):**
  - Scope `EnemyRigPool` / `ScopedVisualPalette` in `'pool:rigs'` (surviving in-place checkpoint resets); adopt `ScopedVisualPalette` in `AirRigBuilder` & `FriendlyOperatorRigBuilder`; wire `getOrCreateSharedCharredMaterial` & `TacticalLightBudgetManager.registerSearchlightCone`.
  - Add `VFXPool.dispose()`; remove `DestructionSystem.prewarmProbeMesh` immediately post-prewarm; fix `MusicPlayerController.isLoading` stuck flag, `AudioManager` ambience mute check & raw `prewarmTimerId`; reconcile `GraphicsAdaptiveCoordinator` dual-authority overwrite (`RENDERING_TO_ENGINE_ALLOWLIST = 0`); wire or remove dead `SpatialAcousticEngine.playMaterialEvent`.
- **Verification:** Pure Node `SimulationWorld` multi-wave combat test with `0` WebGL/DOM/AudioContext mocks (`0` `THREE.Scene`/`AudioManager`/`VFXPool` in `src/gameplay/`); checkpoint soak confirming stable GPU resource counts.

---

### Phase R4 — Gameplay FSMs, Compositional AI & Open Content Registries
- **Objective:** Replace overlapping actor booleans and the `848`-LOC `stepEnemyAI` monolith with explicit FSMs, unify the 3× duplicated ranged AI loop, and collapse `7–12`-file content edits into declarative capability registries.
- **Batch R4A (Actor FSMs, Ranged AI Cycle & Combat Fixes):**
  - Refactor `PlayerController` booleans $\to$ `PlayerMotor` tagged union FSM + fix `stepVault` abort velocity spike; `WeaponSystem` $\to$ `WeaponActionFsm`; `EnemyManager.stepEnemyAI` $\to$ stateless `EnemyAiFsm` handlers + `EnemyPerceptionSystem`.
  - Factor shared `stepRangedCombatantCycle` across `EnemyManager`, `VehicleManager`, and `AirCombatManager`; decide `BattlefieldIntelligenceBoard` (connect to squad AI decisions or strip dead `384`-LOC blackboard); fix `VehicleManager` unvalidated ejection & passenger notification, `CargoLiftManager` descending velocity/capacity edge cases, and `SoloEncounterDirector` difficulty scaling.
- **Batch R4B (Open Content Registries & Capability Packs):**
  - Convert closed `z.enum` + `mission <= 5` caps into branded open IDs + bounded `ContentPackSchema` (deduplicating `ObjectiveTypeSchema`); unify weapon specs/optics/recoil/anim/silhouette descriptors into `WeaponArchetypeRegistry` (`ReloadStrategy`, `BallisticDeliveryStrategy`); create `EnemyArchetypeRegistry` (`IAbilityPolicy[]`) & `MissionPackRegistry`.
  - Replace `TacticalGuidanceSystem`'s `180`-LOC ladder with `HintRule[]` (fixing `[G]`/10s C4 manual strings); return semantic directive keys from `MissionDirector`.
- **Verification:** Single-data-pack extensibility proof test adding 1 mock weapon + 1 mock enemy + 1 mock mission solely inside `src/data/*`; `AiStressArena` & FSM transition matrix tests.

---

### Phase R5 — `WorldBuildOutput` Boundary, Sealed Physics & Measured DOD / GPU Pass
- **Objective:** Break `world -> physics/gameplay` coupling via `WorldBuildOutput` POD specs, seal `CollisionWorld`, harden `WorkerBridge`/`navigation.worker.ts`, and execute Chrome-profiled memory/CPU/GPU optimizations.
- **Prerequisites:** **Before Chrome DevTools Baseline** (CPU trace, Allocation Sampling, Heap Snapshot Wave 1 $\to$ 10, `renderer.info`) recorded prior to R5B.
- **Batch R5A (`WorldBuildOutput`, Sealed Physics & Worker Validation):**
  - Replace `MapBuilderShared.ts` (`Rule E` = `0`) with `MapAssemblyPipeline` outputting pure `WorldBuildOutput` POD specs hydrated by `MissionSession`.
  - Seal `CollisionWorld` (`private` `physicsWorld` / `spatialHash`), zero-alloc `resolveVehicleMovement` / `resolvePlayerCapsule` scratch returns, migrate `CollisionSystem.sweptCast` to `rayMath.ts` + 2D Amanatides-Woo DDA.
  - Validate `blockedBuffer`/`cellUpdatesBuffer` lengths in `navigation.worker.ts` & `AssetManager.ensureSynthWorker`; enable automatic bounded `WorkerBridge` recovery.
- **Batch R5B (Profile-Guided DOD, GC & GPU Optimization):**
  - Compact dead `EnemyCombatRecord`s via swap-remove after corpse fade; initialize `EnemyUnit` properties eagerly for monomorphic V8 shapes; merge static soldier rig sub-geometries + `>65 m` bone culling; add `losProbeCooldownSec` to `VehicleEntity`/`AirUnit`.
  - Convert `PerformanceMonitor` / `RenderingQualityDirector` histories to `Float32Array` circular buffers; pool `stepAnalyticalSpring` scalars & shared `ScratchPool<T>` (`_blipPool`).
- **Verification:** `1,000`-ray DDA vs brute-force AABB equivalence fuzz test; Wave 1 $\to$ 10 heap/entity soak; worker fault-injection tests; **Before/After Chrome metrics** documenting actual allocation, CPU, and draw-call changes.

---

### Phase R6 — React 19 UI Isolation, Bundle Optimization, Accessibility & Release Gate
- **Objective:** Eliminate `60–120 Hz` touch/editor React churn, modal accessibility & capture-loss bugs, `ui -> gameplay` bypasses, and heavy initial bundles, then pass full multi-tier E2E + hardware verification.
- **Batch R6A (High-Frequency Touch, HUD & Purity Isolation):**
  - Decompose `MobileTouchControls.tsx` (`1,934` LOC) using imperative DOM refs for stick/wheel (`0` React drag renders); remove `uiStore.setState` inside `useState` & render-time `MobileSquadCommandStrip` ref mutation.
  - Split `HudSlices.tsx` cleanly by region (`topLeft`, `topCenter`, `topRight`, `reticle`, `objectives`), eliminate whole-`s.hud` subscriptions & `computeMobileHudLayout` selector work, replace 9/7-boolean cluster bags & `HudPerfReadout` mirror effect.
- **Batch R6B (Settings, Armory, Modals, Accessibility, Bundles & Release Certification):**
  - Split `SettingsPanel.tsx` into `SettingsShell` + 8 tabs + `KeybindCaptureState` union + lazy dirty baseline (ending `6× structuredClone`/render); stage `MobileHudEditorModal` drags in draft state + commit on `pointerup` + add `onLostPointerCapture` & portrait/resize cleanup.
  - Fix `ArmoryWeaponStage3D` unconditional `rAF` + missing `onPointerCancel`/`onLostPointerCapture`; clean `MusicPlayerPanel` effect dependencies; unify shared workbench logic (`AttachmentBenchPanel` / `AttachmentWorkbenchDrawer`) + prompt unsaved draft on `"Open Full Armory"`.
  - Forward `aria-label` in `Controls.tsx` `Switch`, add shared Focus Trap + Escape handling across custom dialogs, scope `App.tsx` portrait gate cleanly (`no z-[70]+z-[80] stack`), add interactive recovery to `ToastAndRecoveryLayer` WebGL loss banner.
  - Lazy-load Campaign Steps 2–4 & drawers, decouple `TitleScreen` from eager `progressionStore` data catalogs cleanly via `manualChunks`, move remaining 3 non-React `.ts` tests out of `JSDOM_TS_FILES`, remove tautological `THREE.REVISION` check, expand Playwright E2E (Armory, Missions 2–5, combat, vehicles, debrief, save persistence, `WEBGL_lose_context`), and execute **Desktop + Mobile Emulation + Physical Android Hardware** sign-off.
- **Verification:** React Testing Library render-count spy (`0` drag renders), `0` `ui -> gameplay` fitness violations, Vite chunk budget check, full `vitest run` (`0` skips), `playwright test`, and physical Android hardware checklist.

---

## 4. Technical Debt Removal Tracker (Key Targets)

- **Immediate Removal (`R1A`):** `MissionSessionController.ts` *(untracked broken)*, `ScenePresentationAdapter.ts`, `UiTelemetryAdapter.ts`, `src/engine/input/InputActionRouter.ts`, `AudioPresentationAdapter.drainPresentationAudio()`, `ReplayLogSchema` unbounded frames.
- **Planned Cutovers (`R2–R5`):** `CheckpointCoordinator.ts` (`R2B`), duplicate `VehicleControlInput` (`R2A`), inline `GameEngine` simulation loop (`R2B`), `THREE`/`Audio`/`VFXPool` in `src/gameplay/` (`R3A`), 3× ranged AI duplication & `BallisticSolver`/`WeaponSystem` `rayMath` wrappers (`R4A`), `ObjectiveTypeSchema` duplicate (`R4B`), `MapBuilderShared.ts` & `CollisionWorld` exposed getters (`R5A`), 5× `_blipPool` (`R5B`), `AttachmentBenchPanel`/`AttachmentWorkbenchDrawer` duplicated logic & `Overlays.tsx` barrel (`R6B`).
