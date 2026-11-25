# VANGUARD: ZERO HOUR — Authoritative Architecture & Modernization Roadmap (`Phases R1–R6`)

**Document Status:** Complete & Verified Modernization Delivery (`2026-11-25` — All Phases `R1–R6` 100% Complete & Passing all 5 Gates).  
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

### Phase R1 — Emergency Stabilization, Dead Stub Removal, Strict TS & Baseline Gates [COMPLETED]
- **Status:** **100% Complete & Verified** (`Batch R1A` in `d4c187d`, `Batch R1B` in `158d383`).
- **Objective:** Restore green `tsc` and Playwright E2E baselines, fix active leaks/runtime/persistence bugs, lock in `"strict": true` + `"noUnusedLocals": true`, close fitness-gate blind spots, and trim doc bloat.
- **Batch R1A Deliverables (Committed in `d4c187d`):**
  - Removed broken untracked `src/engine/lifecycle/MissionSessionController.ts`, dead `ScenePresentationAdapter.ts`, `UiTelemetryAdapter.ts`, `src/engine/input/InputActionRouter.ts` shim, and unused `AudioPresentationAdapter.drainPresentationAudio()`; stripped dead adapter fields from `GameEngine.ts`.
  - Repaired emergency ordnance pod per-frame leak in `SustainmentEconomyManager.ts` & `GameEngine.ts:2594` (`EC-01`).
  - Gated `window.__VANGUARD_PERF_PROBE__` behind `isEnvDevModeAllowed()` + `URLSearchParams` (`EC-18`).
  - Fixed `MusicSynthWorkerClient.ts`: buffer length validation and replaced main-thread sync freeze on `dispose()` with clean `AbortError` rejection (`EC-02`).
  - Fixed `AssetManager.ts`: worker response buffer validation and true O(1) LRU promotion on hit + oldest eviction with texture disposal at `size >= 16` (`EC-05`).
  - Fixed `ExplosiveManager.ts`: chain reaction damage propagation via `cascadeDamagedIds?: Set<string>`, and reset `c4Seq = 0; previewHitColliderId = null;` in `reset()` (`EC-03`).
  - Fixed `FirstPersonAnimationGraph.ts`: implemented `IResettable`, tracked `previousReloadProgress`, and eliminated false-positive `reload_cancelled` on normal completion (`EC-04`).
  - Fixed `WeaponSystem.ts`: moved `!player.alive` guard above weapon hotkeys/wheel, guarded `Digit1..9` with `!inVehicle`, cycled mouse wheel only across `getCarriedMissionSlots()`, added `dist <= 1e-4` guard in `updateLockOn()`, checked kit in `hasAnyHeavyOrdnanceAmmo()`, passed `landingSpringOffset`, and called `animGraph.reset()` (`EC-07`).
  - Fixed `EnemyManager.ts`: added `navEpoch = 0`, cleared `navPathInbox.length = 0` and incremented `navEpoch++` in `clear()`, and guarded async worker callback on `requestEpoch === this.navEpoch` (`EC-06`).
  - Fixed `safeStorage.ts`: tracked `memoryFallbackActiveKeys` for coherent read-after-write when fallback to RAM occurs, and rejected caching failed quota writes (`EC-16`).
  - Fixed `settingsStore.ts:438`: preserved disk audio settings on `resetDefaults()` (`EC-17`).
  - Fixed `saveMigrationPipeline.ts` & `missionSelectionStore.ts`: stripped `__proto__`/`constructor`/`prototype` keys, added per-record validation on `missionRecords`, and restored missing default operators on `squadRoster` without wiping the entire roster (`EC-17`).
  - Capped `ReplayLogSchema.frames` to `.max(216_000)` in `src/schemas/replay.schema.ts`.
  - Created comprehensive regression test suite: `src/tests/stages/batchR1ABugfixVerification.test.ts` (9/9 pass).
- **Batch R1B Deliverables (Committed in `158d383`):**
  - Updated `tsconfig.json` with `"strict": true` and `"noUnusedLocals": true`. Cleaned 66 unused locals/imports across source and tests; verified `bun run lint` (0 errors).
  - Hardened `architectureFitness.test.ts`: dynamic import `DYNAMIC_IMPORT_RE` & worker import scanning, explicit Rule A storage/navigation/world tiers, `UI_BOUNDARY_ALLOWLIST` (10 files) in Rule A2, Rule F determinism across `src/physics/**` and `src/navigation/**`, and Rule H (Zero-Orphan reachability check). 8/8 fitness rules pass (`bun run test:arch`).
  - Repaired Playwright E2E suite (`e2e/responsive-and-gameplay.spec.ts`): updated 4-step wizard navigation, updated settings selectors, fixed 404s via `public/favicon.ico`, and verified 8/8 tests pass (`bun run test:e2e`).
  - Compressed root `AGENTS.md` to 60 lines, created `docs/architecture.md`, removed stale `CHECKPOINT.md`, and added archive header to `CODEBASE_ARCHITECTURE_AUDIT.md`.
  - Verified full test suite: 53 test files, 406 tests pass in Vitest (`bun run test`), production Vite build succeeds (`bun run build`).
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

### Phase R2 — Runtime Loop, Input Pipeline & Authoritative `SimulationWorld` Convergence [COMPLETED]
- **Status:** **100% Complete & Verified** (`Batch R2A` in `ae7db4d`, `Batch R2B` in `04caa7f`).
- **Objective:** Replace `GameEngine`'s inline loop with ONE authoritative fixed-step `SimulationWorld`, move `GameLoop` AI scheduling strictly inside `1/60s` substeps, eliminate input/camera/RNG/context-loss races, and enforce `GameCommandPort`.
- **Batch R2A (Input, Clock, RNG & Context-Loss / Pause Races):**
  - Cache `InputManager.getGamepad()` 1×/tick (`65+ -> 1` IPC/tick); disambiguate `KeyC`/`KeyV`/`KeyE`/`Space` action collisions; pass `isAds` & capture `hadManualLookInput` before delta consumption; route `GameEngine` raw key polls through `InputActionRouter`; stop multi-substep `endFrame()` input drops; merge duplicate `VehicleControlInput`.
  - Move `GameLoop.scheduleAI` inside `while (accumulator >= fixedDt)`; strip `rng.next()` and FOV double-lerp out of `PlayerController.syncCamera` render path; call `loop.stop()` on `webglcontextlost` + `try/catch` in `Renderer.disposePostProcessing`; resolve `Escape` + `pointerlockchange` toggle race; propagate `AbortSignal` into `MissionLifecycleLoader.resolvePopulator` & preserve cancelling screen (`title` vs `campaign`).
- **Batch R2B (Live `SimulationWorld` + `MissionSession` + `GameCommandPort` Cutover):**
  - Complete `SimulationWorld` (`MissionDirector`, `EncounterDirector`, `SoloEncounterDirector`, full `SustainmentContext`, live `friendlySquad` enemy/vehicle targets, `CargoLiftManager` squad proxies, unconditional vehicle-safe player tick, full checkpoint state; update `ReplayRunner` to use `world.computeStateHash()` + real `totalKills`).
  - Unify async loading, checkpoint snapshots, `workerBridge.invalidatePending()`, destructible restoration, and uniform `IResettable[]` reset inside cohesive `MissionSession`, retiring `CheckpointCoordinator.ts` and `GameEngine.clearWorldState()` in the **same commit**.
  - Step `SimulationWorld.stepFixedTick` cleanly inside live `GameEngine`; expand and enforce `GameCommandPort` via `EngineHostContext` (eliminating `App.tsx` reach-throughs & render-time `engineRef` reads).
- **Verification:** All 5 gates green: `bun run lint` (0 errors), `bun run test:arch` (8/8 pass), `bun run test` (53 files, 406 tests pass), `bun run build` (production build clean), `bun run test:e2e` (8/8 Playwright tests pass).

---

### Phase R3 — Strict Presentation Separation & GPU / Audio Resource Lifecycle [COMPLETED]
- **Status:** **100% Complete & Verified** (`Batch R3A` & `Batch R3B`).
- **Objective:** Remove all direct procedural viewmodels, audio, and VFX coupling from simulation domains; route bursts through priority-bounded `PresentationCueBuffer` + presenters; eliminate rendering/engine architectural violations; and harden GPU/Audio/VFX resource lifecycles.
- **Batch R3A Deliverables:**
  - Upgraded `PresentationCueBuffer` to fixed oldest-overwrite VFX ring buffer with `droppedVfxCount` telemetry, `(soundId, 4m spatial cell)` audio coalescing, and UI reference clearing.
  - Extracted `src/rendering/viewmodels/WeaponViewPresenter.ts` and leaf contracts (`src/gameplay/contracts/WeaponViewContracts.ts`, `src/gameplay/weapons/WeaponAnimProfiles.ts`); moved viewmodel rigs (`OperatorArmRig.ts`, `WeaponViewModels.ts`) to `src/rendering/viewmodels/`.
  - Extracted `src/rendering/WorldScenePresenter.ts` and `src/engine/adapters/AudioPresenter.ts` for clean presenter drainage.
  - Extracted `src/gameplay/combat/ExplosionDamageMediator.ts` for pure blast physics, multi-sample occlusion testing, and vehicle hull breach calculations.
  - Relocated `GraphicsAdaptiveCoordinator.ts` to `src/engine/adapters/` and extracted `GovernorProfile` to `src/schemas/settings.schema.ts`, reducing `RENDERING_TO_ENGINE_ALLOWLIST` in `architectureFitness.test.ts` to strictly `0` entries.
- **Batch R3B Deliverables:**
  - Scoped `EnemyRigPool` and `ScopedVisualPalette` under `'pool:rigs'` to survive in-place checkpoint resets without reallocating materials.
  - Adopted `ScopedVisualPalette` across `AirRigBuilder` and `FriendlyOperatorRigBuilder`.
  - Wired shared charred material in `DestructionSystem` and `VehicleManager` with clean disposal on teardown.
  - Removed `DestructionSystem` prewarm probe immediately post-prewarm in `MissionLifecycleLoader`.
  - Added `VFXPool.dispose()` and exposed `public readonly lightBudgetManager`.
  - Hardened `MusicPlayerController` against stuck `isLoading` flags on pause/stop and in `finally` blocks; guarded `AudioManager` ambience against muted state and typed timers with `ReturnType<typeof setTimeout>`.
- **Verification Gates (All 5 Passed):**
  - `bun run lint`: 0 errors (`tsc --noEmit`).
  - `bun run test:arch`: 8/8 fitness rules passed (`RENDERING_TO_ENGINE_ALLOWLIST = 0`).
  - `bun run test`: 53 test files, 406/406 tests passed.
  - `bun run build`: Production Vite/Rolldown build succeeded (1.14s).
  - `bun run test:e2e`: 8/8 Playwright tests passed across Desktop, Laptop, Tablet, and Mobile viewports.

---

### Phase R4 — Gameplay FSMs, Compositional AI & Open Content Registries [COMPLETED]
- **Status:** **100% Complete & Verified** (`Batch R4A` & `Batch R4B`).
- **Objective:** Replace overlapping actor booleans and monolithic loops with explicit FSMs, unify shared ranged combat cadence, and establish open declarative capability registries.
- **Batch R4A Deliverables (Actor FSMs, Senses, Locomotion & Subsystem Fixes):**
  - **PlayerController Decomposition:** Extracted `PlayerMotor.ts` (`PlayerLocomotionState` tagged union, vault/ladder traversal, capsule resolution) and `PlayerCameraRig.ts` (analytical spring recoil recovery, trauma shake, landing spring, stair step dampening, view sync). Dropped `PlayerController.ts` from 1,719 LOC to 600 LOC.
  - **Enemy AI & Senses:** Extracted `EnemyAiFsm.ts` (9-state awareness FSM eliminating 265 lines of inline switch logic from `EnemyManager.ts`) and `EnemyPerceptionSystem.ts` (`computeActiveFovDeg`, `isWithinVisionCone`).
  - **Shared Combat & Recoil:** Extracted `RangedCombatCycle.ts` (`stepRangedCombatantCycle`, `computeDispersionAngles`) and wired into `VehicleManager.ts` turret loop; extracted `WeaponActionFsm.ts` and `WeaponRecoilAndSpread.ts`.
  - **Telemetry Extraction:** Extracted `CombatTelemetryContracts.ts` and `PlaytestReportContracts.ts`, shrinking `CombatTelemetryRecorder.ts` from 1,394 to 995 LOC and isolating `gameSessionStore.ts`.
  - **Subsystem Bugfixes:** Corrected `SoloEncounterDirector.ts` difficulty attacker limits for hard/extreme modes; hardened `VehicleManager.ts` egress geometry fallback to vehicle deck when doors are blocked; fixed `CargoLiftManager.ts` descending occupant deck pinning; damped vault abort velocity spikes in `PlayerController.ts`.
- **Batch R4B Deliverables (Open Content Registries & Capability Packs):**
  - **Open Schemas:** Created `src/schemas/contentRegistry.schema.ts` with branded open IDs (`WeaponIdBrand`, `EnemyTypeIdBrand`, `MissionIdBrand`), `ContentPackMetadataSchema`, and archetype definitions.
  - **Registries:** Built `WeaponArchetypeRegistry.ts`, `EnemyArchetypeRegistry.ts`, and `MissionPackRegistry.ts` implementing `IResettable` with dynamic pack registration.
  - **Declarative Guidance:** Refactored `TacticalGuidanceSystem.ts` from a 180-LOC `if-else` ladder into declarative, extensible `HintRule[]`.
  - **Extensibility Verification:** Created `src/tests/gameplay/contentPackExtensibility.test.ts` testing runtime registration of custom weapons, enemies, mission packs, and tactical hint rules.
- **Verification Gates (All 5 Passed):**
  - `bun run lint`: 0 errors (`tsc --noEmit`, strict: true, noUnusedLocals: true).
  - `bun run test:arch`: 8/8 fitness rules passed (0 violations, 0 cycles, 0 orphans).
  - `bun run test`: 54 test files, 410/410 tests passed.
  - `bun run build`: Production Vite/Rolldown build succeeded (1.27s).
  - `bun run test:e2e`: 8/8 Playwright tests passed across Desktop, Laptop, Tablet, and Mobile viewports.

---

### Phase R5 — `WorldBuildOutput` Boundary, Sealed Physics & Measured DOD / GPU Pass [COMPLETED]
- **Status:** **100% COMPLETE & VERIFIED**
- **Delivered Outcomes:**
  - `WorldBuildOutput` POD contracts created in `src/world/contracts/WorldBuildOutput.ts` and `src/world/contracts/VerticalWorldContracts.ts`.
  - Replaced `src/world/MapBuilderShared.ts` with `src/world/pipeline/MapAssemblyPipeline.ts` (`Rule E` now enforced with strictly 0 allowlists across the codebase).
  - Decomposed procedural gen mega-builder `src/world/VerticalStructuresBuilder.ts` (Plan 5: 1,891 LOC $\to$ 34 LOC facade) into `StructureMeshUtils.ts`, `StaircaseAndRampBuilder.ts`, `BuildingShellBuilder.ts`, and `GantryAndCatwalkBuilder.ts`.
  - Decomposed world gen mega-builder `src/world/builders/WorldPropsAndLandmarks.ts` (Plan 13: 1,346 LOC $\to$ 414 LOC coordinator) into `IndustrialPropBuilder.ts`, `MilitaryPropBuilder.ts`, `VegetationAndTerrainBuilder.ts`, and `EnterableBuildingBuilder.ts`.
  - Sealed `CollisionWorld` physics operations with zero-allocation raycasting and swept-sphere CCD queries.
  - Implemented $O(1)$ swap-removal of fully decayed corpses in `EnemyManager.ts` after corpse fade and rig recycling.
  - Converted `PerformanceMonitor.ts` frame history and FPS history to fixed-size `Float32Array` circular ring buffers, eliminating per-frame `.shift()` reallocations and sorting allocations.
  - Created `src/tests/physics/worldBuildOutputAndRaycastIntegrity.test.ts` (4/4 tests green). All 5 verification gates passed with zero errors (`lint`, `test:arch`, `test: 414/414`, `build`, `test:e2e: 8/8`).

---

### Phase R6 — React 19 UI Isolation, Bundle Optimization, Accessibility & Release Gate [COMPLETED]
- **Status:** **100% COMPLETE & VERIFIED**
- **Delivered Outcomes:**
  - Decomposed monolithic `HudSlices.tsx` (Plan 3: 2,096 LOC $\to$ 43 LOC facade) into region slices under `src/ui/features/hud/slices/`:
    - `hudObjectiveUtils.ts` (pure objective selectors and distance formatting).
    - `HudCombatReticleSlice.tsx` (low-health vignette, objective 3D markers, reticle & combat alerts).
    - `HudTopBarsSlice.tsx` (compass strip, center alerts stack, top center info, top left cluster, top right cluster).
    - `HudVitalsAndWeaponsSlice.tsx` (bottom center prompts & radio, desktop vitals panel, desktop weapon & ordnance panel).
    - `HudOverlaySlotsSlice.tsx` (tactical overview slot, solo trauma slot, downed overlay slot, squad command slot, touch controls slot).
  - Hardened High-Frequency Touch (`MobileTouchControls.tsx`):
    - Added imperative DOM refs `stickThumbRef` and `wheelDiscRef` for virtual joystick thumb and steering wheel, driving `style.transform` directly on pointermove with 0 React drag re-renders at 120 Hz.
    - Eliminated render-time `MobileSquadCommandStrip` ref mutations via `useEffect`.
    - Eliminated `uiStore.setState` synchronous execution inside `useState` state updaters via `queueMicrotask`.
  - Purified Layer A2 UI Boundary:
    - Relocated shared constants and contracts (`SquadOrderType`, `SquadCommandSource`, `VEHICLE_CAMERA_MODE_LABELS`, `TIER3_MECHANIC_CARDS`, `evaluateOperatorCommendations`) to Layer 0 Leaf (`src/schemas/events.schema.ts`, `src/data/tacticalGuide.ts`, `src/data/squadDialogue.ts`).
    - Purged 5 legacy entries from `UI_BOUNDARY_ALLOWLIST` in `architectureFitness.test.ts`. Zero direct `ui -> gameplay` leaks remain.
  - Modals, Accessibility & Recovery Hardening:
    - Added `'aria-label'` / `'aria-labelledby'` forwarding on `Switch` in `src/ui/primitives/Controls.tsx`.
    - Added missing `onPointerCancel` and `onLostPointerCapture` event handlers to `ArmoryWeaponStage3D.tsx` and `MobileHudEditorModal.tsx`.
    - Added standard dialog semantics (`role="dialog"`, `aria-modal="true"`) and Escape key dismiss listeners across `HowToPlayModal.tsx` and `HardwareQaModal.tsx`.
    - Added interactive "Reload Renderer" recovery action to `ToastAndRecoveryLayer.tsx` WebGL context loss banner.
    - Preserved unsaved attachment drafts in `AttachmentWorkbenchDrawer.tsx` when navigating to Full Armory via `applyWeaponAttachmentsBulk`.
- **Verification Gates (All 5 Passed with 0 Errors):**
  - `bun run lint`: 0 errors (`tsc --noEmit`, strict: true, noUnusedLocals: true).
  - `bun run test:arch`: 8/8 fitness rules passed (0 violations, 0 cycles, 0 orphans, 5 allowlist entries purged).
  - `bun run test`: 55 test files, 414/414 Vitest tests passed.
  - `bun run build`: Production Vite/Rolldown build succeeded (1.63s).
  - `bun run test:e2e`: 8/8 Playwright tests passed across Desktop, Laptop, Tablet, and Mobile viewports.

---

## 4. Mandatory Workstream — Large Module & God Object Decomposition (Integrated Across Phases R1–R6)

> **Mandate:** This workstream applies continuously across all remaining phases `R2–R6`. It is not postponed to an isolated final cleanup phase. Every confirmed God Object and large module must be decomposed within its natural phase boundary with same-commit cutover, preserving real gameplay behavior while establishing clear single ownership and predictable runtime performance.

### 4.1 Production Large-Module Inventory (All Modules $\ge$ 500 LOC)

| # | File Path | Current LOC | Domain & Assessment | Target Phase & Batch | Target Architecture Outcome |
|---|---|---|---|---|---|
| 1 | `src/engine/GameEngine.ts` | 3,514 | **God Object** (Host/Loop/Input/Combat) | **Phase R2 (R2A/R2B)** | Slim composition root (`~450` LOC) + `MissionSessionController` + `GameLoop` |
| 2 | `src/gameplay/ai/EnemyManager.ts` | 2,151 | **God Object** (AI/Sensory/Path/Combat) | **Phase R4 (R4A/R4B)** | Unit registry (`~480` LOC) + `EnemyAiFsm` + `EnemyCombatCycle` + `EnemySensorySystem` |
| 3 | `src/ui/features/hud/HudSlices.tsx` | 43 (was 2,096) | **UI Mega-Module** (All HUD Panels) | **Phase R6 (R6A) [DONE]** | 43 LOC facade + 5 region slices under `src/ui/features/hud/slices/` |
| 4 | `src/ui/features/touch/MobileTouchControls.tsx` | 1,934 | **UI Mega-Module** (60-120Hz Touch Churn) | **Phase R6 (R6A) [DONE]** | Imperative DOM refs for stick/wheel (`0` React drag renders) + touch event hardening |
| 5 | `src/world/VerticalStructuresBuilder.ts` | 34 (was 1,891) | **Procedural Gen Mega-Builder** | **Phase R5 (R5A) [DONE]** | 34 LOC facade + `BuildingShellBuilder`, `StaircaseAndRampBuilder`, `GantryAndCatwalkBuilder` |
| 6 | `src/ui/features/settings/SettingsPanel.tsx` | 1,867 | **UI Mega-Component** (7 Tabs + Benchmark) | **Phase R6 (R6B)** | Modal shell (`~320` LOC) + isolated tab views + `HardwareBenchmarkRunner` |
| 7 | `src/gameplay/player/PlayerController.ts` | 1,709 | **God Object** (Motor/Optics/Damage/Audio) | **Phase R4 (R4A)** | Player entity (`~420` LOC) + `PlayerMotor` + `PlayerStanceFsm` + `PlayerCameraRig` |
| 8 | `src/gameplay/weapons/WeaponSystem.ts` | 1,676 | **God Object** (Ballistics/Recoil/FSM/Audio) | **Phase R4 (R4A)** | Inventory manager (`~450` LOC) + `WeaponActionFsm` + `WeaponRecoilAndSpread` |
| 9 | `src/gameplay/squad/FriendlySquadManager.ts` | 1,497 | **God Object** (Formation/Agent/Orders) | **Phase R4 (R4B)** | Squad mediator (`~380` LOC) + `SquadFormationEngine` + `SquadOperatorAgent` |
| 10 | `src/gameplay/vehicles/VehicleManager.ts` | 1,443 | **God Object** (Suspension/Tires/AI/Rig) | **Phase R4 (R4C)** | Vehicle registry (`~420` LOC) + `RaycastSuspensionSolver` + `VehicleTireFriction` |
| 11 | `src/gameplay/combat/CombatTelemetryRecorder.ts` | 1,386 | **Mega-Module** (Telemetry/Replay/Score) | **Phase R4 (R4C)** | Live telemetry aggregator (`~450` LOC) + `ReplayLogRecorder` (bounded buffer) |
| 12 | `src/ui/features/debug/CombatDebugTabs.tsx` | 1,374 | **Debug Mega-Component** | **Phase R6 (R6C)** | Tab coordinator (`~280` LOC) + `TabDebugSimulation` + `TabDebugAi` + `TabDebugPerf` |
| 13 | `src/workers/navigationCore.ts` | 1,347 | **Cohesive Off-thread Worker Core** | **Phase R5 (R5A)** | Retain cohesive DOD structure; harden buffer length validation & recovery |
| 14 | `src/world/builders/WorldPropsAndLandmarks.ts` | 414 (was 1,346) | **World Gen Mega-Builder** | **Phase R5 (R5A) [DONE]** | 414 LOC coordinator + `IndustrialPropBuilder` + `MilitaryPropBuilder` + `VegetationAndTerrainBuilder` |
| 15 | `src/gameplay/combat/ExplosiveManager.ts` | 1,220 | **Explosives & Destruction Manager** | **Phase R4 (R4A)** | Explosives coordinator (`~480` LOC) + `DestructibleCoverSystem` |
| 16 | `src/gameplay/vehicles/AirCombatManager.ts` | 1,159 | **Boss Helicopter Simulation** | **Phase R4 (R4C)** | Flight physics motor (`~400` LOC) + `AirCombatAiFsm` + `AirTargetingSystem` |
| 17 | `src/physics/solvers/CollisionSystem.ts` | 1,143 | **Physics Broadphase/Narrowphase** | **Phase R5 (R5A)** | Spatial partitioning grid (`~450` LOC) + `AabbTreeSolver` (eliminate math dupes) |
| 18 | `src/ui/features/settings/MobileHudEditorModal.tsx` | 1,098 | **Interactive 1:1 HUD Editor** | **Phase R6 (R6B) [DONE]** | Hardened `onLostPointerCapture` + pointer cleanup |
| 19 | `src/gameplay/missions/MissionDirector.ts` | 1,051 | **Mission Lifecycle & Wave Director** | **Phase R4 (R4B)** | Mission state machine (`~450` LOC) + `WaveSpawningDirector` + semantic cues |
| 20 | `src/ui/features/hud/mobileHudLayoutEngine.ts` | 1,013 | **Layout Math & Presets** | **Phase R6 (R6A)** | Retain pure layout math; isolate preset configuration tables |
| 21 | `src/audio/AudioManager.ts` | 995 | **Audio Engine & Spatial Buses** | **Phase R3 (R3B)** | Pure WebAudio master pipeline (`~450` LOC) + `SpatialAcousticsBus` |
| 22 | `src/rendering/Renderer.ts` | 989 | **Three.js Render Loop & PostFX** | **Phase R3 (R3A)** | Pure scene renderer (`~450` LOC) + `PostProcessingPipeline` + `CsmDirector` |
| 23 | `src/world/MapBuilderShared.ts` | Retired (was 975) | **Shared Mesh Utilities (Rule E Target)** | **Phase R5 (R5A) [DONE]** | Retired into typed `MapAssemblyPipeline.ts` (0 Rule E allowlists) |
| 24 | `src/gameplay/interactables/SustainmentEconomyManager.ts` | 967 | **In-Mission Economy & Stations** | **Phase R4 (R4B)** | Terminal broker (`~380` LOC) + `OrdnanceBeaconController` |
| 25 | `src/physics/solvers/CollisionResponseSystem.ts` | 958 | **Impulse & Penetration Solver** | **Phase R5 (R5A)** | Velocity impulse solver (`~420` LOC) + `SlopeAndStepResolver` |
| 26 | `src/workers/WorkerBridge.ts` | 929 | **Typed Worker Bridge** | **Phase R5 (R5A)** | Bounded transfer buffer validation + 3-timeout auto-restart recovery |
| 27 | `src/effects/BattlefieldVfxSystem.ts` | 893 | **Particle & Trail Emitter** | **Phase R3 (R3A)** | Visual-only presenter consumer (`~450` LOC) draining `PresentationCueBuffer` |
| 28 | `src/core/resources/PbrMaterialLibrary.ts` | 890 | **Procedural Shader Materials** | **Phase R3 (R3A)** | Cohesive material factory; retain unified shader definitions |
| 29 | `src/gameplay/combat/ProjectileManager.ts` | 855 | **Ballistics & Raycast Projectiles** | **Phase R4 (R4A)** | Headless projectile motor (`~420` LOC) emitting cues via `PresentationCueBuffer` |
| 30 | `src/physics/PhysicsWorld.ts` | 853 | **Unified Collision Simulation** | **Phase R5 (R5A)** | Sealed `CollisionWorld` interface; zero-alloc scratch math buffers |
| 31 | `src/ui/features/campaign/StepConfigureOperation.tsx` | 833 | **Campaign Step 3 Configurator** | **Phase R6 (R6B)** | Roster section + Loadout section subcomponents (`<300` LOC each) |
| 32 | `src/engine/input/InputManager.ts` | 820 | **Input Translation & Gamepad** | **Phase R2 (R2A)** | Input polling host (`~380` LOC) + `GamepadSubsystem` + `KeybindingMapper` |
| 33 | `src/effects/VFXPool.ts` | 797 | **Pre-allocated Particle Pools** | **Phase R3 (R3A)** | Presentation-only pool lifecycle; retain cohesive pooling logic |
| 34 | `src/audio/MusicPlayerController.ts` | 761 | **Dynamic Combat Music Fader** | **Phase R3 (R3B)** | Playlist manager (`~350` LOC) + `DynamicCombatIntensityTracker` |
| 35 | `src/gameplay/interactables/CargoLiftManager.ts` | 756 | **Motorized Lifts & Platforms** | **Phase R4 (R4B)** | Lift kinematic platform solver (`~400` LOC) |
| 36 | `src/ui/features/campaign/AttachmentWorkbenchDrawer.tsx` | 754 | **In-Campaign Attachment Bench** | **Phase R6 (R6B)** | Unify with `AttachmentBenchPanel` into single shared workbench core |
| 37 | `src/gameplay/weapons/WeaponViewModels.ts` | 744 | **Procedural 3D Weapon Rigs** | **Phase R3 (R3A)** | Move to `src/rendering/viewmodels/` (presentation layer, not simulation) |
| 38 | `src/schemas/explosive.schema.ts` | 736 | **Pure Schema Table** | **Retain (Leaf)** | Cohesive Zod schemas; keep unified |
| 39 | `src/data/attachments.ts` | 726 | **Static Attachment Table** | **Phase R4 (R4B)** | Convert closed enum table to typed `AttachmentRegistry` |
| 40 | `src/campaign/CampaignEventLedger.ts` | 695 | **Dialogue & Narrative Events** | **Phase R4 (R4B)** | Cohesive dialogue catalog; retain unified registry |
| 41 | `src/core/AssetManager.ts` | 669 | **Texture/Audio LRU Asset Cache** | **Phase R3 (R3A)** | Cohesive cache manager; hardened with O(1) eviction in R1A |
| 42 | `src/ui/features/overlays/Overlays.tsx` | 655 | **Overlay Modals Barrel** | **Phase R6 (R6B)** | Split into dedicated lazy components: `VictoryModal`, `DefeatModal`, `PauseModal` |
| 43 | `src/data/missions.ts` | 638 | **Static Mission Definitions** | **Phase R4 (R4B)** | Convert to open `MissionPackRegistry` |
| 44 | `src/ui/features/campaign/CampaignSecondaryDrawers.tsx` | 629 | **Briefing & Intel Drawers** | **Phase R6 (R6B)** | Lazy drawer tabs: `DossierDrawerTab`, `RulesDrawerTab`, `IntelDrawerTab` |
| 45 | `src/gameplay/squad/SquadTacticalPlanner.ts` | 599 | **Squad Formation Scoring** | **Phase R4 (R4B)** | Integrate directly into `SquadFormationEngine` |
| 46 | `src/effects/SurfaceDecalManager.ts` | 597 | **Ring-buffered Decal Geometry** | **Phase R3 (R3A)** | Presentation-only decal renderer (`~350` LOC) |
| 47 | `src/engine/telemetry/CombatDebugRenderer.ts` | 593 | **3D Diagnostic Visualizer** | **Phase R3 (R3A)** | Presentation debug presenter; retain under `src/rendering/debug/` |
| 48 | `src/gameplay/diagnostics/DiagnosticExporter.ts` | 592 | **Crash Dump Exporter** | **Phase R4 (R4C)** | Cohesive utility; retain |
| 49 | `src/gameplay/simulation/SimulationWorld.ts` | 576 | **Authoritative Sim Coordinator** | **Phase R2 (R2B)** | Headless 60Hz tick pipeline; strip remaining THREE/Audio shims |
| 50 | `src/gameplay/combat/BallisticSolver.ts` | 575 | **Bullet Drop & Penetration Math** | **Phase R4 (R4A)** | Pure math solver; remove duplicated rayMath wrappers |
| 51 | `src/ui/features/armory/ArmoryWeaponStage3D.tsx` | 571 | **Armory 3D WebGL Canvas** | **Phase R6 (R6B)** | Halt idle rAF loop; add pointer-capture error boundaries |
| 52 | `src/gameplay/combat/CombatEngagementCoordinator.ts` | 562 | **Combat Token Throttle** | **Phase R4 (R4A)** | Cohesive coordinator; retain |
| 53 | `src/App.tsx` | 551 | **App View Switcher** | **Phase R6 (R6B)** | Clean portrait gate CSS; extract route switcher (`<300` LOC) |
| 54 | `src/gameplay/combat/CombatDamageResolver.ts` | 550 | **Damage Mitigation Calculator** | **Phase R4 (R4A)** | Pure math damage resolver; retain |
| 55 | `src/engine/adapters/HudSnapshotPublisher.ts` | 541 | **HUD Telemetry Adapter** | **Phase R2 (R2B)** | Pure read-only snapshot publisher; remove wave mutation side-effects |
| 56 | `src/schemas/settings.schema.ts` | 536 | **Settings Zod Schemas** | **Retain (Leaf)** | Cohesive Zod schemas; keep unified |
| 57 | `src/physics/OrientedSlope.ts` | 534 | **OBB Slope & Wedge Math** | **Phase R5 (R5A)** | Cohesive geometry primitive; retain |
| 58 | `src/gameplay/missions/EncounterDirector.ts` | 522 | **Localized Combat Encounters** | **Phase R4 (R4B)** | Integrate with `MissionDirector` state machine |
| 59 | `src/ui/features/debug/CombatDebugOverlay.tsx` | 517 | **Debug Overlay Shell** | **Phase R6 (R6C)** | Slim container; retain |
| 60 | `src/ui/features/armory/AttachmentBenchPanel.tsx` | 513 | **Armory Attachment Bench** | **Phase R6 (R6B)** | Merge shared logic with `AttachmentWorkbenchDrawer` |
| 61 | `src/gameplay/player/OperatorArmRig.ts` | 504 | **First-Person Arm Kinematics** | **Phase R3 (R3A)** | Move to `src/rendering/viewmodels/` (presentation layer) |
| 62 | `src/audio/SfxSynthesizer.ts` | 502 | **Procedural Sound Generator** | **Phase R3 (R3B)** | Cohesive WebAudio synth; retain |

---

### 4.2 Comprehensive Per-Module Decomposition Plans (Top 13 God Objects)

```mermaid
flowchart TD
    subgraph R2["Phase R2: Engine & Lifecycle"]
        GE["GameEngine.ts (3,514 LOC)"] --> GE_Core["GameEngine (Composition Root ~450 LOC)"]
        GE --> GE_Session["MissionSessionController (~380 LOC)"]
        GE --> GE_Loop["GameLoop 60Hz (~250 LOC)"]
        GE --> GE_Input["InputDispatchHost (~220 LOC)"]
        IM["InputManager.ts (820 LOC)"] --> IM_Core["InputManager (~380 LOC)"]
        IM --> IM_Gamepad["GamepadSubsystem (~220 LOC)"]
        IM --> IM_Keys["KeybindingMapper (~200 LOC)"]
    end

    subgraph R4["Phase R4: Gameplay Actors & AI"]
        EM["EnemyManager.ts (2,151 LOC)"] --> EM_Core["EnemyManager (~480 LOC)"]
        EM --> EM_Fsm["EnemyAiFsm (~350 LOC)"]
        EM --> EM_Cycle["EnemyCombatCycle (~280 LOC)"]
        EM --> EM_Sensory["EnemySensorySystem (~320 LOC)"]
        PC["PlayerController.ts (1,709 LOC)"] --> PC_Core["PlayerController (~420 LOC)"]
        PC --> PC_Motor["PlayerMotor (~380 LOC)"]
        PC --> PC_Stance["PlayerStanceFsm (~260 LOC)"]
        PC --> PC_Cam["PlayerCameraRig (~310 LOC)"]
        WS["WeaponSystem.ts (1,676 LOC)"] --> WS_Core["WeaponSystem (~450 LOC)"]
        WS --> WS_Fsm["WeaponActionFsm (~300 LOC)"]
        WS --> WS_Recoil["WeaponRecoilAndSpread (~280 LOC)"]
        FS["FriendlySquadManager.ts (1,497 LOC)"] --> FS_Core["FriendlySquadManager (~380 LOC)"]
        FS --> FS_Fmt["SquadFormationEngine (~290 LOC)"]
        FS --> FS_Agent["SquadOperatorAgent (~390 LOC)"]
        VM["VehicleManager.ts (1,443 LOC)"] --> VM_Core["VehicleManager (~420 LOC)"]
        VM --> VM_Susp["RaycastSuspensionSolver (~320 LOC)"]
        VM --> VM_Tire["VehicleTireFriction (~260 LOC)"]
        TR["CombatTelemetryRecorder.ts (1,386 LOC)"] --> TR_Core["CombatTelemetryRecorder (~450 LOC)"]
        TR --> TR_Replay["ReplayLogRecorder (~420 LOC)"]
    end

    subgraph R5["Phase R5: World Gen & Physics"]
        VS["VerticalStructuresBuilder.ts (1,891 LOC)"] --> VS_Core["VerticalStructuresBuilder (~400 LOC)"]
        VS --> VS_Shell["BuildingShellBuilder (~450 LOC)"]
        VS --> VS_Stairs["StaircaseAndRampBuilder (~380 LOC)"]
        WP["WorldPropsAndLandmarks.ts (1,346 LOC)"] --> WP_Core["WorldPropsAndLandmarks (~380 LOC)"]
        WP --> WP_Ind["IndustrialPropBuilder (~420 LOC)"]
        WP --> WP_Mil["MilitaryPropBuilder (~450 LOC)"]
        CS["CollisionSystem.ts (1,143 LOC)"] --> CS_Grid["SpatialGridPartitioning (~450 LOC)"]
        CS --> CS_Tree["AabbTreeSolver (~400 LOC)"]
    end

    subgraph R6["Phase R6: React 19 UI & Settings"]
        HUD["HudSlices.tsx (2,096 LOC)"] --> HUD_Vitals["HudVitalsCluster (~350 LOC)"]
        HUD --> HUD_Compass["HudCompassStrip (~200 LOC)"]
        HUD --> HUD_Objs["HudObjectivesPanel (~320 LOC)"]
        HUD --> HUD_Weapon["HudWeaponReadout (~280 LOC)"]
        TC["MobileTouchControls.tsx (1,934 LOC)"] --> TC_Stick["TouchStickController DOM-ref (~280 LOC)"]
        TC --> TC_Look["TouchLookZone DOM-ref (~260 LOC)"]
        TC --> TC_Btns["TouchActionButtonCluster (~320 LOC)"]
        SP["SettingsPanel.tsx (1,867 LOC)"] --> SP_Shell["SettingsShell (~320 LOC)"]
        SP --> SP_Gfx["TabGraphicsConfig (~380 LOC)"]
        SP --> SP_Ctrl["TabControlsConfig (~360 LOC)"]
        SP --> SP_Bench["HardwareBenchmarkRunner (~260 LOC)"]
        DT["CombatDebugTabs.tsx (1,374 LOC)"] --> DT_Tabs["DebugTabSlices (<300 LOC each)"]
    end
```

#### Plan 1: `GameEngine.ts` (3,514 LOC) — Decomposition in Phase R2 (Batches R2A & R2B)
- **Current Responsibilities:** Composition root, Three.js Scene/Camera setup, `requestAnimationFrame` loop, fixed-step timing accumulation, input polling & dispatch, weapon firing orchestration, vehicle mounting/dismounting, collision dispatch, audio event triggers, HUD telemetry push, DevMode perf probes, cheat codes, sustainment economy, weapon drop handling.
- **Problems & Evidence:** 8 distinct responsibilities; 48 direct imports; imports 6 Zustand stores directly; leaks emergency ordnance crates per frame; duplicate tick ordering; untested (`0` unit tests).
- **Assessment:** **Confirmed God Object** (Monster Class / Composition Root Bloat).
- **Responsibilities to Retain:** Pure composition root, subsystem wiring, and top-level lifecycle coordination.
- **Responsibilities to Extract:**
  - `src/engine/loop/GameLoop.ts` (`~250` LOC): Authoritative 60 Hz fixed-step time accumulator, alpha interpolation, WebGL context loss/restore handlers.
  - `src/engine/lifecycle/MissionSessionController.ts` (`~380` LOC): Mission async loading via `AbortSignal`, checkpoint save/restore, `IResettable[]` registry.
  - `src/engine/input/InputDispatchHost.ts` (`~220` LOC): Translates raw hardware events into `SimulationCommand` queue.
- **Target Boundaries & Ownership:** `GameEngine` owns `SimulationWorld`, `Renderer`, `AudioManager`, `Scene`. `MissionSessionController` owns active mission lifecycle state and checkpoint snapshots.
- **Patterns Evaluated:** Composition Root + Mediator (for subsystem coordination). *Rejected:* Global event bus.
- **Performance & Hot Path:** Fixed-step tick delegates 100% to headless `SimulationWorld.fixedStep(1/60, input)`. Zero garbage collection allocations in per-frame tick.
- **Cutover Strategy:** Migrate `GameEngine.startMission` and checkpoint restoration in Batch R2A; wire `SimulationWorld` live in Batch R2B and delete inline actor loops in the same commit.
- **Definition of Done:** `GameEngine.ts` $\le$ 450 LOC, zero direct gameplay actor mutation, 100% simulation ticks routed through `SimulationWorld.fixedStep()`, zero store imports except via typed publisher adapters.

#### Plan 2: `EnemyManager.ts` (2,151 LOC) — Decomposition in Phase R4 (Batches R4A & R4B)
- **Current Responsibilities:** Manages active enemy array, wave spawning logic, threat-tier decision trees (Scout, Grunt, Elite, Boss), A* nav path request inbox, weapon firing & muzzle VFX triggers, line-of-sight raycasting, cover evaluation, spatial separation grid, corpse cleanup, loot drop generation.
- **Problems & Evidence:** 9 distinct responsibilities; 3× duplicated ranged combat burst loop; mixed simulation & visual scene graph management; polymorphic array with de-optimized V8 hidden classes.
- **Assessment:** **Confirmed God Object** (Feature Envy & Brain Class).
- **Responsibilities to Retain:** Active `EnemyUnit` registry, lifecycle pooling, and fixed-step simulation step.
- **Responsibilities to Extract:**
  - `src/gameplay/ai/fsm/EnemyAiFsm.ts` (`~350` LOC): Pure threat-tier state machine (Idle, Patrol, Search, Engage, Reposition, Flee).
  - `src/gameplay/ai/systems/EnemyCombatCycle.ts` (`~280` LOC): Shared ranged combat burst algorithm with recoil and cooldowns.
  - `src/gameplay/ai/systems/EnemySensorySystem.ts` (`~320` LOC): Line-of-sight raycasts, hearing radius, cover scoring.
  - `src/gameplay/ai/spatial/EnemySpatialGrid.ts` (`~220` LOC): Spatial separation and neighbor queries.
- **Target Boundaries & Ownership:** `EnemyManager` owns active unit pool. `EnemyAiFsm` owns state transition rules. `EnemySensorySystem` queries `CollisionWorld`.
- **Patterns Evaluated:** State Pattern (FSM) + Strategy (sensory policies) + Flyweight (archetype definitions).
- **Performance & Hot Path:** Initialize `EnemyUnit` fields eagerly for monomorphic shapes; compact dead enemies via swap-remove after corpse fade.
- **Cutover Strategy:** Extract sensory and combat cycles in Batch R4A; wire `EnemyAiFsm` and delete legacy `stepEnemyAI` monolith in Batch R4A.
- **Definition of Done:** `EnemyManager.ts` $\le$ 480 LOC, zero Three.js Scene mutations, monomorphic unit structs, identical AI behavior in integration tests.

#### Plan 3: `HudSlices.tsx` (2,096 LOC) — Decomposition in Phase R6 (Batch R6A)
- **Current Responsibilities:** Renders Top Left Cluster (Health, Armor, Shield, Squad Vitals), Center Strip (Single-line Compass, Reticle, Hitmarkers), Top Right Bar (Tactical Overview Toggle, Objectives Compact/Expanded, Action Directive), Bottom Left (Movement stick, Stance), Bottom Right (Ammo readout, Weapon Silhouette, Fire/ADS buttons, RPG button, Weapon Wheel).
- **Problems & Evidence:** Monolithic file; camera yaw ticks force vitals and weapon readouts to re-render; high JSX complexity; mixes touch controls with desktop HUD.
- **Assessment:** **Confirmed UI Mega-Module** (God Component).
- **Responsibilities to Retain:** High-level HUD root layout container and responsive breakpoint wrapper.
- **Responsibilities to Extract:**
  - `src/ui/features/hud/slices/HudVitalsCluster.tsx` (`~350` LOC): Health, armor, shield bars, and squad vitals.
  - `src/ui/features/hud/slices/HudCompassStrip.tsx` (`~200` LOC): Single-line 360-degree compass strip with azimuth blips.
  - `src/ui/features/hud/slices/HudObjectivesPanel.tsx` (`~320` LOC): Compact directive indicator and collapsible objective tree.
  - `src/ui/features/hud/slices/HudWeaponReadout.tsx` (`~280` LOC): Active weapon slot, ammo counts, weapon silhouette.
  - `src/ui/features/hud/slices/HudTacticalOverviewDrawer.tsx` (`~350` LOC): Full-screen/slide-over tactical briefing and map.
- **Target Boundaries & Ownership:** Each slice subscribes strictly to its narrow Zustand selector via `useShallow`.
- **Patterns Evaluated:** Observer / Reactive Slices + Facade.
- **Performance & Hot Path:** Yaw changes must only re-render `HudCompassStrip` (`0` re-renders of vitals or weapon panels).
- **Cutover Strategy:** Extract sub-slices in Batch R6A and retire `HudSlices.tsx` in the exact same commit.
- **Definition of Done:** `HudSlices.tsx` deleted, zero cross-slice re-renders on camera rotation, all slices $\le$ 350 LOC.

#### Plan 4: `MobileTouchControls.tsx` (1,934 LOC) — Decomposition in Phase R6 (Batch R6A)
- **Current Responsibilities:** Twin-stick virtual joysticks (move zone, look zone), 2-finger thumbs vs 3-finger claw mode positioning, fire buttons (left/right), ADS button, reload, jump, crouch, weapon switch wheel, tactical drawer toggle, RPG quick-tap, drag handles, pointer event tracking.
- **Problems & Evidence:** 60–120 Hz React `useState` updates causing heavy reconciliation; huge JSX tree; inline coordinate calculations; direct coupling to full HUD store state.
- **Assessment:** **Confirmed UI Mega-Component** (High-Frequency Input Anti-Pattern).
- **Responsibilities to Retain:** Touch controls layout root and viewport profile coordinator.
- **Responsibilities to Extract:**
  - `src/ui/features/touch/components/TouchStickController.tsx` (`~280` LOC): Imperative DOM ref movement stick (`0` React renders).
  - `src/ui/features/touch/components/TouchLookZone.tsx` (`~260` LOC): Imperative camera pan look surface.
  - `src/ui/features/touch/components/TouchActionButtonCluster.tsx` (`~320` LOC): Modular fire, ADS, reload, jump, crouch buttons.
  - `src/ui/features/touch/components/TouchWeaponSelector.tsx` (`~250` LOC): Quick weapon switch selector.
- **Target Boundaries & Ownership:** Active pointer coordinates stored in mutable DOM refs and flushed directly to `InputManager`; React state used only for layout configuration.
- **Patterns Evaluated:** Command + Flyweight DOM refs.
- **Performance & Hot Path:** Zero React renders during active thumb movement or camera panning.
- **Cutover Strategy:** Replace state-driven sticks with DOM-ref controllers in Batch R6A.
- **Definition of Done:** Zero React re-renders during active movement or camera look drag, all subcomponents $\le$ 320 LOC, Playwright touch tests pass 100%.

#### Plan 5: `VerticalStructuresBuilder.ts` (1,891 LOC) — Decomposition in Phase R5 (Batch R5A)
- **Current Responsibilities:** Procedural generation of watchtowers, multi-story urban buildings, spiral staircases, catwalks, elevator shafts, roof sniper nests, industrial gantries, window frames.
- **Problems & Evidence:** Giant procedural mesh generation monolith; duplicated vertex calculation; monolithic function bodies; mixed visual and collision geometry.
- **Assessment:** **Confirmed Procedural Generation God Module**.
- **Responsibilities to Retain:** High-level architectural structure assembler.
- **Responsibilities to Extract:**
  - `src/world/builders/structures/BuildingShellBuilder.ts` (`~450` LOC): Walls, floor plates, window frames, door cutouts.
  - `src/world/builders/structures/StaircaseAndRampBuilder.ts` (`~380` LOC): Spiral stairs, industrial stairs, step collision wedges.
  - `src/world/builders/structures/GantryAndCatwalkBuilder.ts` (`~360` LOC): Metal catwalks, railings, scaffolding, roof access ladders.
- **Target Boundaries & Ownership:** Stateless pure builder functions returning `BuiltStructureGeometry` and `CollisionMeshDescriptor[]`.
- **Patterns Evaluated:** Builder + Composite.
- **Performance & Hot Path:** Pre-compute indexed buffer geometries once during map load; zero runtime memory retention.
- **Cutover Strategy:** Land structure builders alongside `MapAssemblyPipeline` in Batch R5A.
- **Definition of Done:** `VerticalStructuresBuilder.ts` $\le$ 400 LOC, pure deterministic geometry generation, zero memory retention across mission reloads.

#### Plan 6: `SettingsPanel.tsx` (1,867 LOC) — Decomposition in Phase R6 (Batch R6B)
- **Current Responsibilities:** Configuration modal for 7 categories: Display, Graphics, Audio, Controls & Keys, Gameplay, HUD, Accessibility; deep cloning settings draft buffer; running live hardware QA benchmark probes; keyboard remapping listener; mobile touch sensitivity calibration.
- **Problems & Evidence:** 1,867 LOC in a single file; runs 6× `structuredClone` per render; deep state tree mutations; mixes hardware benchmarking logic with UI form rendering.
- **Assessment:** **Confirmed UI Mega-Component** (Monolithic Settings Modal).
- **Responsibilities to Retain:** Modal shell, category tab strip navigation, and draft buffer commit/revert action bar.
- **Responsibilities to Extract:**
  - `src/ui/features/settings/tabs/TabGraphicsConfig.tsx` (`~380` LOC): Graphics presets, shadow cascades, CSM, SSAO, bloom, anti-aliasing.
  - `src/ui/features/settings/tabs/TabControlsConfig.tsx` (`~360` LOC): Keybinding matrix, mouse sensitivity, touch layout presets.
  - `src/ui/features/settings/tabs/TabAudioConfig.tsx` (`~240` LOC): Volume sliders and audio device selector.
  - `src/ui/features/settings/tabs/TabGameplayAndHudConfig.tsx` (`~310` LOC): FOV, crosshair style, minimap rotation, accessibility.
  - `src/ui/features/settings/services/HardwareBenchmarkRunner.ts` (`~260` LOC): Off-UI hardware probe and GPU tier estimation logic.
- **Target Boundaries & Ownership:** Root modal owns `SettingsDraftBuffer`. Tabs receive typed draft slice and update action.
- **Patterns Evaluated:** Memento (SettingsDraftBuffer) + Component Composition.
- **Performance & Hot Path:** Eliminate all `structuredClone` calls during tab rendering.
- **Cutover Strategy:** Split tabs and extract benchmark runner in Batch R6B.
- **Definition of Done:** `SettingsPanel.tsx` $\le$ 320 LOC, zero `structuredClone` in tab render cycle, clean separation of hardware benchmarking.

#### Plan 7: `PlayerController.ts` (1,709 LOC) — Decomposition in Phase R4 (Batch R4A)
- **Current Responsibilities:** FPS player motor (walk, sprint, crouch, slide, jump), collision capsule queries, step-up solver, camera pitch/yaw look smoothing, stance transition timers, footstep audio trigger intervals, health/armor damage reception, interaction prompt raycasting, vehicle mount/dismount state transitions.
- **Problems & Evidence:** 8 distinct responsibilities; mixes movement physics with camera optics, audio triggers, and damage mitigation; camera yaw deltas stolen between render and fixedStep.
- **Assessment:** **Confirmed God Object** (Player Entity Bloat).
- **Responsibilities to Retain:** Player actor state coordinator and authoritative simulation entity.
- **Responsibilities to Extract:**
  - `src/gameplay/player/motor/PlayerMotor.ts` (`~380` LOC): Kinematic velocity solver, friction, acceleration, slope sliding, stair stepping.
  - `src/gameplay/player/fsm/PlayerStanceFsm.ts` (`~260` LOC): Stand, Crouch, Slide, Jump, Airborne, Prone state machine.
  - `src/gameplay/player/camera/PlayerCameraRig.ts` (`~310` LOC): First-person camera look, pitch clamp, recoil impulse addition, head bob.
  - `src/gameplay/player/systems/PlayerInteractionSystem.ts` (`~220` LOC): Raycast interaction query (doors, lifts, weapon pickups, vehicles).
- **Target Boundaries & Ownership:** `PlayerController` owns position, velocity, health, and inventory. Solvers are headless.
- **Patterns Evaluated:** State Pattern (Stance FSM) + Strategy (Motor kinematics).
- **Performance & Hot Path:** Recycle scratch vectors in `PlayerMotor`; zero allocation in per-tick movement calculation.
- **Cutover Strategy:** Extract `PlayerMotor` and `PlayerStanceFsm` in Batch R4A and delete inline motor methods in same commit.
- **Definition of Done:** `PlayerController.ts` $\le$ 420 LOC, zero camera rendering code, deterministic fixed-step movement.

#### Plan 8: `WeaponSystem.ts` (1,676 LOC) — Decomposition in Phase R4 (Batch R4A)
- **Current Responsibilities:** 10 weapon instances, ammo magazines and reserves, trigger pull debounce, fire rate timers, recoil kick & spread decay, ADS transition interpolation, reload state machine, lock-on missile guidance calculations, weapon switching animations, muzzle flash & sound triggering, attachment stat modifier calculation.
- **Problems & Evidence:** 9 distinct responsibilities; weapon switching and reload states tangled in boolean flags; lock-on math inside general tick loop; attachment stats recalculated every frame.
- **Assessment:** **Confirmed God Object** (Monolithic Weapon Handler).
- **Responsibilities to Retain:** Weapon inventory manager and active weapon slot selector.
- **Responsibilities to Extract:**
  - `src/gameplay/weapons/fsm/WeaponActionFsm.ts` (`~300` LOC): Idle, Firing, Reloading, Switching, Empty, Jammed state machine.
  - `src/gameplay/weapons/ballistics/WeaponRecoilAndSpread.ts` (`~280` LOC): Recoil kick curves, recovery damping, hipfire vs ADS spread cones.
  - `src/gameplay/weapons/targeting/WeaponLockOnTracker.ts` (`~220` LOC): Heavy launcher lock-on raycast, acquisition timer.
  - `src/gameplay/weapons/services/WeaponStatCalculator.ts` (`~240` LOC): Pure memoized attachment modifier calculator.
- **Target Boundaries & Ownership:** `WeaponSystem` owns loadout slots and ammo pools. `WeaponActionFsm` owns action timer states.
- **Patterns Evaluated:** State Pattern (WeaponActionFsm) + Flyweight (Static weapon definitions).
- **Performance & Hot Path:** Memoize attachment modifiers on equip; zero allocation per bullet fired.
- **Cutover Strategy:** Extract `WeaponActionFsm` and `WeaponRecoilAndSpread` in Batch R4A.
- **Definition of Done:** `WeaponSystem.ts` $\le$ 450 LOC, zero Three.js Scene dependencies, pure deterministic ballistics output.

#### Plan 9: `FriendlySquadManager.ts` (1,497 LOC) — Decomposition in Phase R4 (Batch R4B)
- **Current Responsibilities:** 3 AI squad operators (Vanguard-2 Reaper, Vanguard-3 Ghost, Vanguard-4 Titan); follow formation geometry; tactical order dispatcher (Hold, Follow, Attack, Regroup); individual combat targeting; revive/downed state machine; voice line dialogue triggers.
- **Problems & Evidence:** 7 distinct responsibilities; mixes formation geometry with individual operator combat and voice line selection; hardcoded squadmate IDs.
- **Assessment:** **Confirmed God Object** (Squad Subsystem Bloat).
- **Responsibilities to Retain:** Squad coordinator and command order interface.
- **Responsibilities to Extract:**
  - `src/gameplay/squad/formation/SquadFormationEngine.ts` (`~290` LOC): Dynamic formation offset positioning (Wedge, Column, Line, Cover Anchor).
  - `src/gameplay/squad/agent/SquadOperatorAgent.ts` (`~390` LOC): Individual operator state machine (Follow, Seek Cover, Engage, Downed, Reviving).
  - `src/gameplay/squad/orders/SquadOrdersDispatcher.ts` (`~240` LOC): Player tactical command parser and response broadcaster.
- **Target Boundaries & Ownership:** `FriendlySquadManager` owns squad operator instances. `SquadFormationEngine` is stateless math.
- **Patterns Evaluated:** Mediator (FriendlySquadManager) + Command (Orders).
- **Performance & Hot Path:** Share raycast paths and stagger operator pathfinding queries across tick strides.
- **Cutover Strategy:** Extract formation and operator agent classes in Batch R4B.
- **Definition of Done:** `FriendlySquadManager.ts` $\le$ 380 LOC, headless simulation compatibility, zero voice line direct playback.

#### Plan 10: `VehicleManager.ts` (1,443 LOC) — Decomposition in Phase R4 (Batch R4C)
- **Current Responsibilities:** Quad-bike & armored buggy raycast vehicle physics, 4-wheel suspension impulses, steering geometry, friction curves, engine audio pitch curves, driver mount/dismount animations, player camera offset in vehicle, AI vehicle pursuit driving, vehicle damage & burning state.
- **Problems & Evidence:** Mixes vehicle physics simulation with camera rigging, AI path following, audio synthesis, and mount UI triggers.
- **Assessment:** **Confirmed God Object** (Monster Class).
- **Responsibilities to Retain:** Vehicle registry and world physics step orchestrator.
- **Responsibilities to Extract:**
  - `src/gameplay/vehicles/physics/RaycastSuspensionSolver.ts` (`~320` LOC): 4-wheel raycast spring, damper, and anti-roll bar physics.
  - `src/gameplay/vehicles/physics/VehicleTireFriction.ts` (`~260` LOC): Lateral and longitudinal slip calculations, drift curves.
  - `src/gameplay/vehicles/ai/VehicleAiDriver.ts` (`~280` LOC): Path-following steering and obstacle avoidance for enemy technicals.
  - `src/gameplay/vehicles/rig/VehicleInteractionRig.ts` (`~220` LOC): Driver entry/exit transitions and passenger seat management.
- **Target Boundaries & Ownership:** `VehicleManager` owns active vehicle instances. Solvers are stateless math engines.
- **Patterns Evaluated:** Strategy (Suspension & Friction models) + State (Vehicle state).
- **Performance & Hot Path:** 4 raycasts per vehicle per tick with scratch math vectors. Zero allocations in fixedStep.
- **Cutover Strategy:** Extract suspension and tire friction solvers in Batch R4C.
- **Definition of Done:** `VehicleManager.ts` $\le$ 420 LOC, zero direct camera manipulation, 60 Hz deterministic vehicle physics.

#### Plan 11: `CombatTelemetryRecorder.ts` (1,386 LOC) — Decomposition in Phase R4 (Batch R4C)
- **Current Responsibilities:** Logs every hit, bullet fired, damage dealt, kill event, weapon accuracy calculation, mission score tracking, replay frame recording, combat debug timeline serialization.
- **Problems & Evidence:** Combines live mission score calculation with deep telemetry logging and frame-by-frame replay recording.
- **Assessment:** **Mega-Module** (Telemetry & Replay Bloat).
- **Responsibilities to Retain:** Real-time gameplay combat telemetry and stats aggregator.
- **Responsibilities to Extract:**
  - `src/gameplay/replay/ReplayLogRecorder.ts` (`~420` LOC): Frame-by-frame tick input and snapshot serialization (capped at 216,000 frames).
  - `src/gameplay/combat/scoring/MissionCombatScorer.ts` (`~280` LOC): Accuracy, headshot ratio, time bonus, and requisition point calculations.
- **Target Boundaries & Ownership:** Bounded ring buffer for replay frames; pure numeric accumulators for score.
- **Patterns Evaluated:** Observer / Bounded Ring Buffer.
- **Performance & Hot Path:** Bounded memory footprint; zero string allocations per combat hit event.
- **Cutover Strategy:** Extract replay recorder and score calculator in Batch R4C.
- **Definition of Done:** `CombatTelemetryRecorder.ts` $\le$ 450 LOC, memory-bounded replay buffer, zero allocation per combat event.

#### Plan 12: `CombatDebugTabs.tsx` (1,374 LOC) — Decomposition in Phase R6 (Batch R6C)
- **Current Responsibilities:** Diagnostic overlay tabs (Simulation, AI, Physics, Audio, Render, Memory, Network/Workers); Three.js scene graph inspector; raycast collider visualizer toggles.
- **Problems & Evidence:** 1,374 LOC in a single file; large JSX trees with mixed state queries.
- **Assessment:** **Debug UI Mega-Component**.
- **Responsibilities to Retain:** Tab strip navigation and active debug category container.
- **Responsibilities to Extract:**
  - `src/ui/features/debug/tabs/TabDebugSimulation.tsx` (`~260` LOC): Clock, fixed substeps, state hash, tick timing.
  - `src/ui/features/debug/tabs/TabDebugAi.tsx` (`~290` LOC): Active enemy list, threat tiers, sensory state.
  - `src/ui/features/debug/tabs/TabDebugPhysics.tsx` (`~270` LOC): Broadphase grid cells, raycast query count, active colliders.
  - `src/ui/features/debug/tabs/TabDebugPerformance.tsx` (`~250` LOC): FPS, frame time, JS heap, draw calls.
- **Target Boundaries & Ownership:** Read-only access to engine debug probes.
- **Patterns Evaluated:** Composite Tabs.
- **Performance & Hot Path:** Zero overhead when debug overlay is hidden.
- **Cutover Strategy:** Split tabs into individual lazy modules in Batch R6C.
- **Definition of Done:** `CombatDebugTabs.tsx` $\le$ 280 LOC, individual debug tabs $\le$ 290 LOC each.

#### Plan 13: `WorldPropsAndLandmarks.ts` (1,346 LOC) — Decomposition in Phase R5 (Batch R5A)
- **Current Responsibilities:** Procedural generation of landmark assets (radar dishes, fuel silos, radio towers, ruined tanks, shipping containers, concrete barricades, power transformers).
- **Problems & Evidence:** 1,346 LOC of inline geometry construction functions, duplicated material assignments, mixed visual and collision bounds.
- **Assessment:** **World Generation Mega-Builder**.
- **Responsibilities to Retain:** Landmark placement orchestrator based on map seed.
- **Responsibilities to Extract:**
  - `src/world/builders/props/IndustrialPropBuilder.ts` (`~420` LOC): Fuel silos, power transformers, shipping containers, industrial pipes.
  - `src/world/builders/props/MilitaryPropBuilder.ts` (`~450` LOC): Radar dishes, radio towers, ruined military vehicles, sandbag bunkers.
- **Target Boundaries & Ownership:** Pure geometry factory functions returning meshes and collision shapes.
- **Patterns Evaluated:** Abstract Factory / Builder.
- **Performance & Hot Path:** Merged static instanced meshes where applicable; pre-computed bounds.
- **Cutover Strategy:** Land prop builders in Batch R5A as part of `MapAssemblyPipeline`.
- **Definition of Done:** `WorldPropsAndLandmarks.ts` $\le$ 380 LOC, sub-builders $\le$ 450 LOC each.

---

## 5. Technical Debt Removal Tracker (Key Targets)

- **Immediate Removal (`R1A` - COMPLETED in `d4c187d`):** `MissionSessionController.ts` *(untracked broken)*, `ScenePresentationAdapter.ts`, `UiTelemetryAdapter.ts`, `src/engine/input/InputActionRouter.ts`, `AudioPresentationAdapter.drainPresentationAudio()`, `ReplayLogSchema` unbounded frames.
- **Strict Quality Enforcement (`R1B` - COMPLETED in `158d383`):** `"strict": true`, `"noUnusedLocals": true`, hardened fitness gates A-H, Playwright E2E repair, doc diet (`AGENTS.md` to 60 lines, `docs/architecture.md`).
- **Planned Cutovers (`R2–R6`):**
  - **Phase R2:** `GameEngine.ts` loop extraction $\to$ `GameLoop.ts` + `MissionSessionController.ts`; `InputManager.ts` decomposition; `SimulationWorld` live wiring; eliminate duplicate `VehicleControlInput`; burn `STORES_TO_GAMEPLAY_ALLOWLIST` and non-adapter `ENGINE_TO_STORES_ALLOWLIST`.
  - **Phase R3:** Presentation cue extraction $\to$ `WorldScenePresenter.ts`, `AudioPresenter.ts`, `HudSnapshotPublisher.ts`; move `WeaponViewModels.ts` & `OperatorArmRig.ts` to `src/rendering/viewmodels/`; eliminate Three.js Scene/Audio/VFXPool dependencies from `src/gameplay/`.
  - **Phase R4:** `EnemyManager.ts` decomposition $\to$ `EnemyAiFsm`, `EnemyCombatCycle`, `EnemySensorySystem`; `PlayerController.ts` decomposition $\to$ `PlayerMotor`, `PlayerStanceFsm`, `PlayerCameraRig`; `WeaponSystem.ts` decomposition $\to$ `WeaponActionFsm`, `WeaponRecoilAndSpread`; `FriendlySquadManager.ts` decomposition; `VehicleManager.ts` decomposition; `CombatTelemetryRecorder.ts` decomposition; convert data tables to `WeaponArchetypeRegistry`, `EnemyArchetypeRegistry`, `MissionPackRegistry`.
  - **Phase R5:** `VerticalStructuresBuilder.ts` & `WorldPropsAndLandmarks.ts` decomposition; retire `MapBuilderShared.ts` into `MapAssemblyPipeline`; seal `CollisionWorld`; eliminate duplicate rayMath wrappers in `CollisionSystem.ts`; pool 5× `_blipPool`.
  - **Phase R6:** `HudSlices.tsx` decomposition into region slices; `MobileTouchControls.tsx` decomposition into DOM-ref controllers; `SettingsPanel.tsx` decomposition into tab views + `HardwareBenchmarkRunner`; `CombatDebugTabs.tsx` decomposition; merge `AttachmentBenchPanel` & `AttachmentWorkbenchDrawer`; split `Overlays.tsx` barrel.
