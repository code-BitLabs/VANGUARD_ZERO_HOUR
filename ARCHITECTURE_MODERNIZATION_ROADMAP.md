# VANGUARD: ZERO HOUR — Pre-Release Architecture Blueprint & Modernization Roadmap

**Document Status:** Authoritative Pre-Release Restructuring Blueprint (supersedes Batches 0–8 v1/v2 drafts after full working-tree re-audit).  
**Companion Audit:** [`CODEBASE_ARCHITECTURE_AUDIT.md`](./CODEBASE_ARCHITECTURE_AUDIT.md) (Sections 1–17).  
**Core Thesis:** VANGUARD is in **active pre-public-release development**. We do not preserve accidental Batch 4 parallel stubs, leaky facades, or monolithic God Objects out of habit. Instead, each subsystem adopts the architectural style best matched to its runtime cadence, allocation budget, state ownership, and evolution vector—inside a clean, deterministic **Modular Monolith** with domain-cohesive directories and zero `utils/`/`shared/` dumping grounds.

---

## 1. Target Architecture & Subsystem-Specific Style Matrix

Do not force a single pattern across every layer. Each VANGUARD subsystem uses the design model suited to its real constraints:

| Subsystem | Target Architectural Style | Why It Fits VANGUARD (Trade-Offs Accepted) |
|---|---|---|
| **Runtime Host & Session Lifecycle** (`GameEngine`, `MissionSessionController`, `GameLoop`, `EngineLifecycle`) | **Lean Modular Monolith Shell + Explicit Composition Root** | Single-process browser WebGL runtime needs deterministic `1/60s` stepping and `fenceSync` pacing without multi-process ceremony. Manual typed composition root beats IoC/DI containers for stack clarity and V8 startup. |
| **Core Fixed-Step Simulation** (`SimulationWorld`, `PlayerController`, `WeaponSystem`, `EnemyManager`, `VehicleManager`, `AirCombatManager`, `ExplosiveManager`, `MissionDirector`) | **Deterministic Fixed-Step Kernel (`1/60s`) + Functional Core / Imperative Shell + Tagged FSMs** | Moves AI/squad scheduling inside `1/60s` fixed ticks under single `SimulationClock` and derived `SimulationRng` streams, eliminating frame-rate divergence (`30` vs `120 FPS`) and `THREE`/DOM/Zustand coupling without rollback netcode. |
| **Sim -> Presentation & Audio Sync** (`SimEventBuffer`, `WorldScenePresenter`, `AudioPresenter`, `HudSnapshotPublisher`) | **State-Diff Pull (Transforms/Rigs/HUD) + Priority-Bounded `SimEventBuffer` (Cosmetic/UI Bursts)** | Authoritative state updates synchronously and is pulled once per rendered frame cleanly; transient VFX/decal/audio/UI bursts drain once/frame from pre-allocated priority channels (`0` GC, `18 Hz` HUD, `<=10 Hz` downed, `1x/frame` hitmarkers). |
| **AI & Fireteam Coordination** (`CombatEngagementCoordinator`, `BattlefieldIntelligenceBoard`, `SquadTacticsCoordinator`, `stepRangedCombatantCycle`) | **Blackboard + Stateless Flyweight State Table + Compositional Template Cycle + Utility Scoring + `IAbilityPolicy[]`** | Cuts `847`-LOC `stepEnemyAI` (`CC 287`) and eliminates `3x` copy-pasted ranged AI loops across ground/vehicle/air without Behavior-Tree node allocation or GOAP planning overhead. |
| **Content & Future Extensions** (`WeaponArchetypeRegistry`, `EnemyArchetypeRegistry`, `MissionPackRegistry`, `VehicleDescriptorRegistry`) | **Type Object + Capability Composition + Bounded Declarative Packs** | Collapses `9–12` file weapon / `8–11` file enemy / `6–8` file mission Shotgun Surgery into pure data + capability policies (`BallisticDelivery`, `ReloadStrategy`, `ViewModelRecipe`, `IAbilityPolicy[]`). Safe for future JSON mod packs under Zod bounds (rejects runtime JS plugin execution). |
| **Meta-Progression & Armory Domain** (`src/campaign/`: `CampaignProgressionService`, `ArmoryService`, `LoadoutValidationService`, `CampaignEventLedger`) | **Pure Functional Domain Services + Event-Sourced Ledger** | Separating meta-progression from real-time 60 Hz `src/gameplay/` lets `stores/` call pure TypeScript domain rules cleanly downward while keeping combat bundles completely out of HQ/Menu chunks. |
| **Enemy Entities, Effects, Physics & Nav** (`EnemyCombatRecord` vs `EnemyVisualRigSlot`, `VFXPool`, `SurfaceDecalManager`, `SpatialHash`, `navigationCore`) | **Hybrid OOP + Selective Data-Oriented Design (`TypedArray` Pools)** | `<40` enemies do not justify rewriting the game into a full ECS framework; a 2-part sim/rig split (`>70 m` bone culling + merged soldier geometries) + `Int32Array`/`Float32Array` nav/VFX/broadphase hits the exact bottlenecks cleanly. |
| **World Generation** (`src/world/`) | **Procedural Assembly Compiler Producing `WorldBuildOutput` + `ScopedVisualPalette`** | Keeps Three.js geometry/BVH builders co-located while emitting pure POD spawn/collider/nav/lift specs hydrated by `MissionSessionController`—ending `world -> physics/gameplay/workers` coupling without rewriting `1,892`-LOC builders. |
| **Persistence & Settings** (`SaveManager`, `migrations/`, `SettingsDraftBuffer`) | **Two-Phase Atomic Staging Repository + Ordered `SchemaMigration[]` Pipeline + Unified Draft Buffer** | Preserves `STAGING -> BACKUP -> SAVE` FNV-1a envelope and serialized IDB queue while extending unknown-ID quarantine to all save sub-fields and ending `audioSettingsStore` vs `SettingsDraftBuffer` clobber races. |
| **React 19 Application & HUD** (`src/ui/features/*`, `src/stores/*`, `GameCommandPort`) | **Feature-Sliced UI + Thin Reactive Zustand Stores + Imperative DOM Refs (`60–120 Hz` Touch)** | Stops `MobileTouchControls` / `MobileHudEditorModal` / `MusicPlayerPanel` / `HudSlices` render storms while replacing `App.tsx` reach-throughs and 9-boolean prop bags with `EngineHostContext` + narrow `useShallow` selectors. |

---

## 2. Target Architecture Diagram, Module Ownership & Contracts

```mermaid
flowchart TB
    subgraph UILayer["Layer 8: Feature-Sliced React 19 UI + Thin Stores"]
        UI["src/ui/features/* (armory, campaign, hud, touch, settings, overlays, debug)"]
        HostCtx["EngineHostContext (GameCommandPort + memoized MusicCommandPort)"]
        Stores["src/stores/* (uiStore, settingsStore, audioSettingsStore, gameSessionStore, missionSelectionStore, progressionStore)"]
    end

    subgraph MetaLayer["Layer 2B: Pure Meta-Progression & Persistence"]
        Campaign["src/campaign/ (ProgressionService, ArmoryService, LoadoutService, EventLedger — Zero THREE/DOM)"]
        Storage["src/storage/ (SaveManager Atomic Repo + migrations/ + unified SettingsDraftBuffer)"]
    end

    subgraph HostLayer["Layer 7: Lean Composition Shell, Renderers & Adapters"]
        Engine["src/engine/GameEngine.ts (<500 LOC) + GameLoop + MissionSessionController + InputActionRouter"]
        Presenters["src/engine/adapters/ (WorldScenePresenter, AudioPresenter, HudSnapshotPublisher [Read-Only], DebugTelemetryPublisher)"]
        RenderVfx["src/rendering/ (Renderer, ShadowCascade, AA, QualityDirector) & src/effects/ & src/audio/"]
    end

    subgraph SimLayer["Layer 6: Headless Deterministic Simulation Kernel (1/60s, Zero THREE/DOM/Zustand)"]
        SimWorld["src/gameplay/simulation/SimulationWorld (SimulationClock, child SimulationRng, ReplayRunner, InputFrame)"]
        CueBuf["SimEventBuffer (Priority-Partitioned Fixed Rings: Audio Coalesced | VFX Lossy+Counter | UiFeed)"]
        Actors["src/gameplay/* (Player, WeaponSim, EnemySim+FSM, Squad, Vehicles, Air, Missions, Sustainment)"]
    end

    subgraph CoreWorldLayer["Layers 0–5: Pure Foundations, Physics, Workers & World Compiler"]
        World["src/world/ (Procedural Builders -> WorldBuildOutput POD Specs + ScopedVisualPalette Rigs)"]
        Workers["src/workers/ (navigationCore TypedArray A*, WorkerBridge + Zod bounds, pbrSynth, audioSynth)"]
        Phys["src/physics/ (SpatialHash, 2D DDA rayMath, PhysicsWorld, Sealed CollisionWorld)"]
        Content["src/data/ (Open Capability Registries) | src/schemas/ (100% Pure JSON/Zod) | src/core/ (math, hash, ResourceManager)"]
    end

    UI -->|"useShallow selectors"| Stores
    UI -->|"Typed commands"| HostCtx
    HostCtx --> Engine
    Stores --> Campaign
    Stores --> Storage
    Engine --> SimWorld
    Engine --> Presenters
    SimWorld --> Actors
    SimWorld -->|"Cosmetic & UI bursts"| CueBuf
    Presenters -->|"1x/frame state pull + cue drain"| CueBuf
    Presenters --> RenderVfx
    Presenters -->|"18Hz pooled HUD / <=10Hz downed / 1x frame hit"| Stores
    Actors --> Phys
    Actors --> Content
    Actors -.->|"Synchronous barrier in replay / async in play"| Workers
    Engine -->|"Hydrates WorldBuildOutput"| World
    World --> Content
    World --> Phys
    Phys --> Content
    Campaign --> Content
```

### Explicit Ownership Corrections (Retiring Dead Batch 4 Ceremony)
1. **Merge `SimulationSession` -> Live `SimulationWorld`:** Replace `GameEngine`'s inline `onFixedStep`/`onScheduleAI` and the unused `SimulationSession` side-copy with **one** authoritative `SimulationWorld` stepping both physics/combat AND deterministic tick-stride AI (`1/3/12` ticks) inside `1/60s`.
2. **Retire Pass-Through Batch 4 Stubs:**
   - Delete `EncounterCoordinator` (fold Solo constraints or clean mode strategy directly into `EncounterDirector` / `SoloEncounterDirector`).
   - Delete `MissionSessionCoordinator` (47-LOC trivial loop; `MissionSessionController` owns atomic async load, single async `MissionLifecycleLoader`, `WorkerBridge` invalidation, and `IResettable[]` registration directly—eliminating `CheckpointCoordinator`'s 26-field bag and `clearWorldState()`'s duplicate 17-line reset).
   - Fold `UiTelemetryAdapter` into `HudSnapshotPublisher` (eliminating duplicate `18 Hz` cadence timers and removing the `alert/subtitle -> showToast` misrouting).
   - Evolve `ScenePresentationAdapter` & `AudioPresentationAdapter` into real `WorldScenePresenter` (owning `EnemyVisualRigSlot`, `WeaponViewModels` via `IWeaponViewPresenter`, `VFXPool`, decals) and `AudioPresenter` (owning spatial listener sync, voice drain, memoized `MusicCommandPort`).
3. **Separate `src/campaign/` From `src/gameplay/`:** Moving `CampaignProgressionService`, `ArmoryService`, `LoadoutValidationService`, `CampaignEventLedger`, `DeploymentConfigValidator`, and `MissionOutcomeBuilder` into `src/campaign/` ensures `progressionStore` and `CampaignScreen` never depend on real-time simulation code.
4. **Remove Static Global Backdoors:** Delete `WeaponSystem.defaultProgressionPort`, `CombatFeedbackDirector.defaultSettingsQuery`, `CombatFeedbackDirector.defaultOnHitTrigger`, and `TacticalGuidanceSystem.defaultDismissalQuery` (`src/tests/setup.ts:46-66`). Pass narrow ports/callbacks cleanly at composition time.

---

## 3. Dependency Direction & Public Contracts

Strict **unidirectional DAG** (enforced automatically by `Rule A` & `Rule A2` in `architectureFitness.test.ts`):
- **Layer 0 (`src/schemas/`):** Imports **only** external `zod` and sibling `schemas/*`. Zero `src/data/*` imports (`save.schema.ts` default values must receive defaults/factories from `data/` or live as pure structural defaults without runtime catalog tables!).
- **Layer 0B (`src/core/`, `src/navigation/`):** Imports `schemas/`, `three` (math/resource disposers only where scoped inside `core/materials` or `core/resources`), zero domain/stores/UI.
- **Layer 1 (`src/data/`):** Declarative Type Objects & capability registries; imports `schemas/`, `core/`, `navigation/`.
- **Layer 2A (`src/storage/`):** Persistence adapters (`SaveManager`, `SettingsManager`, `migrations/`, `SettingsDraftBuffer`); imports `schemas/`, `data/`, `core/`.
- **Layer 2B (`src/campaign/`):** Pure meta-progression & loadout domain services; imports `schemas/`, `data/`, `core/`. Zero `three`, `physics`, `stores`, or `gameplay` imports.
- **Layer 3 (`src/physics/`, `src/audio/`, `src/effects/`, `src/workers/`):** Infrastructure/compute engines; `workers/` stays **100% isolated** from `three`, `react`, `zustand`, `stores`. `physics/` exports sealed `CollisionWorld` (`private` `physicsWorld` & `spatialHash`) + `IColliderRegistry`.
- **Layer 4 (`src/world/`):** World geometry/rig compilers depending only on `schemas/`, `core/`, `data/`, `physics/` (contracts/volumes), outputting `WorldBuildOutput` POD specs; zero `gameplay/`, `workers/`, `rendering/`, `engine/`.
- **Layer 5 (`src/gameplay/`):** Headless deterministic combat/AI/player/vehicle simulation; imports `schemas/`, `core/`, `data/`, `physics/`, `navigation/`, plus port interfaces (`GameplayPorts.ts`). **Strictly zero** `stores/`, `ui/`, `engine/`, `VFXPool`, `AudioManager`, or `THREE.Scene` manipulation in simulation core!
- **Layer 6 (`src/rendering/`, `src/engine/`):** Composition root, adapters, input, telemetry; **only** `src/engine/adapters/` (presenters + lifecycle coordinators) may import `src/stores/*`!
- **Layer 7 (`src/stores/`):** Thin Zustand 5 reactive state containers; may import `schemas/`, `data/`, `storage/`, `campaign/`. **Strictly zero** `gameplay/`, `engine/`, `world/`, or `physics/` imports.
- **Layer 8 (`src/ui/`):** Feature-sliced React 19 UI; imports `stores/`, `campaign/`, `data/`, `schemas/`, `EngineHostContext` (`GameCommandPort` / `MusicCommandPort`). **Zero** direct imports of `AudioManager`, `GameEngine`, `RenderingQualityDirector`, or `hardwareReadinessHarness`.

---

## 4. Composition Roots & Lifecycle Ownership

1. **Application Root (`src/App.tsx` `< 150` LOC):** Renders `<ErrorBoundary>`, `<EngineHostProvider>`, active lazy screen, and `<AccessibilityDomSync />` leaf. Holds **no** raw `engineRef.current` reads during render (`gpuReport` lives in reactive state initialized when `ensureEngine()` settles). All UI-to-engine commands go through an expanded `GameCommandPort` (adding `pauseMission`, `resumeMission`, `restartCheckpoint`, `abortToMenu`, `cancelLoad`, `issueSquadCommand`, `swapFieldWeapon`, `triggerSoloSelfRecovery`, `resize`).
2. **Engine Composition Root (`src/engine/GameEngine.ts` `< 500` LOC):** Constructs `ResourceManager`, `Renderer`, `AudioManager`, `InputManager`, `WorkerBridge`, `WorldScenePresenter`, `AudioPresenter`, `HudSnapshotPublisher`, `DebugTelemetryPublisher`, and `MissionSessionController`. Exposes a **memoized** `MusicCommandPort` instance (fixing the per-render getter allocation).
3. **Uniform Lifecycle Contract (`IResettable` & `IDisposable`):** Every dynamic simulation manager (`PlayerController`, `WeaponSystem`, `EnemyManager`, `VehicleManager`, `AirCombatManager`, `ExplosiveManager`, `ProjectileManager`, `DestructionSystem`, `FriendlySquadManager`, `CargoLiftManager`, `SustainmentEconomyManager`, `HealthPickupManager`, `CombatEngagementCoordinator`, `CombatFeedbackDirector`, `TacticalGuidanceSystem`, `MissionDirector`, `EncounterDirector`, `SoloEncounterDirector`, `CombatTelemetryRecorder`) implements `reset(): void` uniformly—eliminating all 17 bespoke reset signatures.
4. **Scoped GPU & Worker Ownership (`ResourceManager`):** Preserves `'shared'`, `'mission:world'`, `'mission:entities'`, and `'pool:rigs'` / `'pool:pbr'`. `EnemyRigPool` and `ScopedVisualPalette` live in `'pool:rigs'` (surviving in-place checkpoint resets inside the same mission and releasing only on `unloadToMenu()`).

---

## 5. Simulation & Presentation Boundaries

1. **Single Authoritative `SimulationClock` (`1/60s`) & Hierarchical `SimulationRng`:**
   - Fix `SimulationClock(1 / 60, 0)` constructor argument order immediately. All timestamps (`PlayerController.emitAcousticEvent`, `EnemyManager` LKP, `CombatDamageResolver`, `MissionDirector`, `CombatTelemetryRecorder`) use `clock.elapsedSec` / `clock.tickIndex`—**never** `performance.now()` or `Date.now()`.
   - Derive deterministic child `SimulationRng` sub-streams (`seed ^ streamTag`) per subsystem (`weapons`, `ballistics`, `explosives`, `enemies`, `vehicles`, `airCombat`, `pickups`) and snapshot RNG state inside `MissionCheckpointSnapshot` and `DiagnosticExporter`.
2. **Unified Fixed-Tick Ordering (No Temporal Lag, Zero Variable-`dt` AI):**
   Inside `SimulationWorld.stepFixedTick(1/60, inputFrame)`:
   1. `inputFrame` sampled once by `InputActionRouter` (`GameLoop.sampleInput()`). `onRender()` interpolates display camera pose without stealing simulation look deltas.
   2. `weapons.stepState(dt, inputFrame)` -> updates `isAds`, fire/reload/lock-on state.
   3. `player.step(dt, inputFrame, weapons.isAds, ...)` -> reads *fresh* `weapons.isAds` (zero 1-tick lag).
   4. `combatDamage.refreshFrameTargets()` -> updates spatial target views *before* any shot resolution.
   5. `vehicles.step(...)` & `airCombat.step(...)` (deterministic tick-stride AI + cooldown-gated 5-ray LOS).
   6. `weapons.resolveShots(...)` -> `projectiles.step(...)` -> `explosives.step(...)` -> `destruction.step(...)`.
   7. `enemies.step(dt, tickIndex)` & `friendlySquad.step(dt, tickIndex)` -> deterministic AI perception/FSM/locomotion strides (`1 / 3 / 12` fixed ticks).
   8. `cargoLifts.step`, `sustainment.step`, `healthPickups.step`, `encounter.step`, `missionDirector.step` -> updates mission/wave cooldowns *inside* fixed step only!
3. **Priority-Partitioned `SimEventBuffer` (Replacing Flat Lossy Buffer):**
   - `VfxChannel` (`cap: 128`): oldest-overwrite circular ring + monotonic `droppedVfxCount` telemetry metric.
   - `AudioChannel` (`cap: 48`): per-frame key + quantized `4 m` 3D bucket coalescing (prevents 8-pellet shotgun bursts from exhausting WebAudio voice limits).
   - `UiFeedChannel` (`cap: 32`): damage arcs, killfeed, alerts, subtitles drained cleanly by `HudSnapshotPublisher`.
   - `HudSnapshotPublisher`: **strictly read-only** (`MissionDirector.getWaveStatus()` never writes `antiStallReinforcementCooldownSec`). Quantizes telemetry (`yaw: 0.5°`, `pos: 0.5 m`, `spread: 0.002`), double-buffers `objectives`, `ordnance`, `squadSummary`, `orderPing`, emits `null` for inactive `activeVehicle` / `activeBoss` instead of `100`/`0` sentinels, throttles `setDownedState` to `<=10 Hz`, and flushes coalesced `hitFeedback` `1x/frame`.

---

## 6. React 19 Feature Architecture & State Ownership

1. **Feature-Sliced UI Organization (`src/ui/features/*`):** Group by user domain (`title`, `campaign`, `armory`, `settings`, `hud`, `touch`, `overlays`, `debug`) + shared `src/ui/app/` (absorbing 1-file `shell/`, `context/`, `hooks/`, `viewport/`) + `src/ui/primitives/`.
2. **State Ownership Rules (8 Domains Aligned to React 19 Docs):**
   - **Never mirror props/stores into `useState` via `useEffect`:** Remove `HudPerfReadout` mirror effects, `SettingsPanel` `latestGpuReport` mirror, `SquadCommandHud` `nearSupplySwapStation` close effect, `AttachmentWorkbenchDrawer` reset effect (mount with `key={weaponId}`), and `MobileTouchControls` duplicate `tacticalOpen` state (fixing the StrictMode impure `setState` updater simultaneously).
   - **Imperative DOM Refs for `60–120 Hz` Touch Input:** Move `stickOffset`, `floatingOrigin`, and `wheelSteerNorm` out of React `useState` into `TouchAnalogStick` and `TouchSteeringWheel` DOM refs (`style.transform = translate3d(...)` / `rotate(...)`), writing `0` React renders per drag frame.
   - **Draft-on-Drag in `MobileHudEditorModal`:** Store in-progress layout drags in component draft state / DOM transforms during `pointermove` and commit `settingsStore.getState().updateInput(...)` once on `pointerup`.
   - **Narrow Selector Discipline:** Eliminate all 3 remaining whole-`s.hud` subscriptions (`HudTouchControlsSlot`, `HudTacticalOverviewSlot`, `PauseOverlay`), move `computeMobileHudLayout` out of `HudTopLeftCluster`'s Zustand selector into `useMemo`, and replace 11 whole-`s.save` subscriptions with granular domain hooks (`useWeaponBuild`, `useRequisitionPoints`, `useSquadRoster`).
   - **Break `uiStore <-> settingsStore` Bidirectional Loop:** Remove `settingsStore.subscribe` listeners from `uiStore.ts`; read initial developer debug visibility cleanly once at boot.
   - **Memoize `MusicCommandPort` & Decompose `SettingsPanel`:** Stop the `500 ms` `MusicPlayerPanel` re-subscribe cycle; isolate `SettingsPanel` into 8 tab slices + lazy `useState(() => cloneBaseline(...))` (ending per-render `6× structuredClone` and dead `useTransition` calls).

---

## 7. State-Transition Design & Component API Principles

### Where Explicit FSMs / Discriminated Unions Replace Boolean Explosion
- **`PlayerMotor` Locomotion FSM (`PlayerController`):** Replace 6 overlapping booleans (`isSprinting`, `isCrouching`, `isSliding`, `isVaulting`, `isClimbingLadder`, `occupiedVehicleColliderId`) with one tagged union `{ kind: 'grounded' | 'crouching' | 'sprinting' | 'sliding' | 'vaulting' | 'ladder' | 'vehicle', ... }` + legal transition guard table.
- **`WeaponActionFsm` (`WeaponSystem` + `FirstPersonAnimationGraph`):** Model `'idle' | 'firing' | 'equipping' | 'reloading' | 'chamber_cycle' | 'locking'` explicitly and fix `FirstPersonAnimationGraph.ts:276` (`isEquipping && equipProgress01 < 0.99`).
- **`EnemyAiFsm` (`EnemyManager`):** Split `847`-LOC `stepEnemyAI` into `Record<EnemyAwarenessState, EnemyStateHandler>` stateless flyweight handlers sharing `EnemyPerceptionSystem` and `EnemyAiBlackboard`.
- **`KeybindCaptureState` (`SettingsPanel` Controls Tab):** Replace `rebindingAction` + `pendingConflict` with `{ status: 'idle' } | { status: 'listening'; action } | { status: 'conflict'; action; code; conflictAction }`.
- **Component API Rules:**
  - Never replace 20 booleans with a 20-optional-field bag prop (`HudTopRightCluster`'s 9 booleans, `HudTopCenterStack`'s 7 booleans). Let leaf HUD slots read their own `useUIStore`/`useSettingsStore` slices or accept a single `density: 'compact' | 'standard'` variant + `EngineHostContext`.
  - Keep simple toggles (`mute`, `hudEditMode`) as plain local/store booleans—never build FSM boilerplate for checkboxes.

---

## 8. Complete Pattern Decision Matrix (23 GoF + Systems/AI Patterns)

Evaluated strictly against `ENGINEERING_STANDARD.md` §4.3 & `ai_generated_code_solutions_and_engineering_standards.md` §7 (problem-first, V8 hot-path zero-alloc, simplest effective design).

### 8.1 All 23 Gang of Four (GoF) Patterns

| # | Pattern | Verdict | Target Placement & Simpler Alternative Check | V8 / Memory Cost & Rationale |
|---|---|---|---|---|
| 1 | **Factory Method** | **Use Selectively** | Registry-backed factory functions (`Record<string, RecipeBuilder>`) for `WeaponViewModels`, `WeaponSilhouette`, `EnemyRigBuilder`, `VehicleRigBuilder`. | Eliminates `465`-LOC `if/else` (`WeaponViewModels:279`) & 9-way JSX switch; zero inheritance hierarchy needed. |
| 2 | **Abstract Factory** | **Reject** | Replaced by typed descriptor records (`WeaponArchetype`, `BiomeThemeSpec`) matching kit/optic/audio/rig tuples at compile time. | Abstract factory class families add indirection over plain TS interfaces/records with identical static safety. |
| 3 | **Builder** | **Use Selectively** | Lightweight procedural Three.js `WeaponMeshBuilder` shared by `WeaponViewModels` & `ArmoryWeaponStage3D`. **Reject** for `EnemyUnit`/`VehicleEntity` (decompose structs instead). | Removes duplicated procedural geometry helpers without hiding bloated entity structs. |
| 4 | **Prototype** | **Defer** | `EnemyRigPool` (`'pool:rigs'`) already reuses live `SoldierRigBuild` instances (`~15` rigs/mission). | `Object3D.clone()` breaks internal bone refs (`pelvisGroup`, `muzzleFlash`) unless re-traversed; pooling wins. |
| 5 | **Singleton** | **Reject** | Delete static `defaultProgressionPort`, `defaultSettingsQuery`, `defaultOnHitTrigger`, `defaultDismissalQuery`; replace `AudioManager.activeInstance` UI bypass with `EngineHostContext`. | Eliminates hidden global test contamination while keeping explicit DI in composition root. |
| 6 | **Adapter** | **Adopt** | `IResettable` adapters across all 18 managers, `IColliderRegistry` (`DestructionSystem`), `WorldScenePresenter`, `AudioPresenter`, `HudSnapshotPublisher`. | Fixes 17 heterogeneous reset names and unifies simulation-to-Three/WebAudio/Store boundaries (`0` hot-path alloc). |
| 7 | **Bridge** | **Use Selectively** | Split `WeaponSimulation` from `IWeaponViewPresenter` (Three.js IK/viewmodel rig vs `NullWeaponPresenter` in headless Node tests). **Reject** 60 Hz per-bone bridges on `EnemyAnimationSync`. | Removes `THREE.Scene` dependency from `WeaponSystem` without regressing V8 monomorphic bone loops. |
| 8 | **Composite** | **Defer** | Retain flat stage-indexed `MissionObjective[]` + `prerequisiteIds` (`MissionDirector`). Three.js scene graph already handles 3D hierarchy. | `1–4` stage objectives do not need tree Composite traversal/object churn. |
| 9 | **Decorator** | **Reject** | Retain pure functional `AttachmentCompositionEngine.resolveWeaponConfig(...)`. | Dynamic Decorator wrappers break order-independent hyperbolic diminishing returns & category caps (`0` runtime alloc). |
| 10 | **Facade** | **Adopt (Refined)** | Sealed `CollisionWorld` (`private physicsWorld`/`spatialHash`), `SimulationWorld`, and expanded `GameCommandPort`. | Stops caller bypasses (`GameEngine -> spatialHash`, `App -> 15 unported engine methods`) without stacking pass-through facades. |
| 11 | **Flyweight** | **Adopt** | Consolidate `WeaponArchetype`, `EnemyArchetypeConfig`, `ScopedVisualPalette`, `ViewModelGeometryBank`, unified `charredMaterial`, `EnemyRigPool`. | Eliminates 5-file fragmented weapon tables and duplicate GPU materials/geometries (saves VRAM & draw calls). |
| 12 | **Proxy** | **Use Selectively** | Keep `SquadVehicleSeatView` protection proxy, `CargoLiftOccupantProxy`, and `WorkerBridge` remote proxy. **Reject** hot-loop entity proxies. | Protects `VehicleEntity` / lift invariants without wrapping hot AI loops. |
| 13 | **Chain of Responsibility** | **Use Selectively** | Ordered `HintRule[]` table in `TacticalGuidanceSystem` (`evaluateTier1Hint`) and `InputContextStack` routing. **Reject** for 2-stage armor/health damage. | Replaces `180`-LOC imperative `if` ladder with declarative priority rules (`0` alloc). |
| 14 | **Command** | **Use Selectively** | Typed `GameCommandPort`, `InputCommandLog` value frames, and `SquadCommandPayload`. **Reject** allocating `new FireCommand()` objects per tick. | Powers input replay & UI decoupling cleanly with zero 60 Hz Command allocations. |
| 15 | **Iterator** | **Reject** | Retain `ObjectPool.forEachActive`, indexed `for` loops, and pre-allocated scratch buffers; remove stray `.entries()` loops where hot. | Custom GoF Iterator wrappers add heap churn on `60 Hz` / `144 Hz` loops. |
| 16 | **Mediator** | **Use Selectively** | Retain `CombatEngagementCoordinator`; extract bounded `ExplosionDamageMediator` (removing `ExplosiveManager`'s 5 sibling managers). **Reject** global `GameplayMediator`. | Resolves concrete multi-manager coupling without creating another `GameEngine` God Object. |
| 17 | **Memento** | **Adopt** | Encapsulated per-manager `MissionCheckpointSnapshot` slices (`WeaponSystem` drops `MissionConfig` import) & `DestructibleIntactSnapshot`. | Preserves sub-8 ms checkpoint restart & future deterministic state hashing. |
| 18 | **Observer** | **Adopt** | Pre-registered synchronous `Signal<T>` / `SimEventBuffer` draining cosmetic, audio & UI cues once/frame (`0` alloc). | Replaces overwriteable single callbacks and 4 static global trigger hooks with explicit multi-consumer subscriptions. |
| 19 | **State** | **Adopt** | Tagged union + stateless flyweight handler tables for `PlayerMotor`, `WeaponActionFsm`, `EnemyAiFsm`, `KeybindCaptureState`; preserve `EngineLifecycle`. | Breaks `847`-LOC `stepEnemyAI` and eliminates 6+ impossible boolean state combos (`0` per-entity alloc). |
| 20 | **Strategy** | **Adopt** | Stateless `ReloadStrategy`, `BallisticDeliveryStrategy`, `IAbilityPolicy[]` (`SniperLaser`, `DroneDeploy`, `RocketSalvo`), `DeploymentModeStrategy`. **Reject** over pure numeric tables (`VehicleHandlingSpecs`). | Replaces hardcoded `id === 'shotgun'` / `archetype === 'sniper'` / `missionId === 3` conditionals cleanly. |
| 21 | **Template Method** | **Use Selectively** | **Compositional Template Function** `stepRangedCombatantCycle(unit, adapter, ctx)` shared across `EnemyManager`, `VehicleManager`, `AirCombatManager`. **Reject** inheritance base classes. | Deduplicates `~450` LOC of copy-pasted perception -> lease -> burst-fire -> telemetry logic without rigid inheritance. |
| 22 | **Visitor** | **Reject** | Replace `HitscanTarget` / `ExplosiveManager` closures with polymorphic `IDamageableTarget.applyHit(...)` + discriminated unions (`ProjectileKind`). | TypeScript discriminated unions + target polymorphism preserve OCP cleanly without double-dispatch boilerplate. |
| 23 | **Interpreter** | **Reject** | Keep compiled TypeScript predicate functions (`challenges.ts`, `MissionDirector` prerequisite ID arrays). | No user-authored expression language exists; AST interpreters add pure overhead. |

### 8.2 Game-Engine & Systems Architecture Patterns

| Pattern | Verdict | Placement & Justification |
|---|---|---|
| **Type Object + Capability Composition** | **Adopt** | Unify `WeaponArchetype`, `EnemyArchetypeConfig`, `MissionPack`, `VehicleDescriptor` with orthogonal capability keys + open branded IDs (`9–12` files -> `1` data pack). |
| **Object Pool (`ObjectPool<T>` / `ScratchPool<T>`)** | **Adopt & Consolidate** | Keep `VFXPool`, `ProjectileManager`, `EnemyRigPool`; extract shared `ScratchPool<T>` for the 4 duplicated `_blipPool` implementations. |
| **Blackboard** | **Adopt** | Consolidate enemy LKP/sighting memory onto `BattlefieldIntelligenceBoard` alongside `SharedFriendlyThreatBoard` (single source of truth). |
| **Utility AI** | **Use Selectively** | Retain `evaluateTacticalCover` & `SquadTacticalPlanner` scoring; move hardcoded role weights into `SquadArchetypeFlyweight`. |
| **Behavior Tree / GOAP** | **Defer BT / Reject GOAP** | FSM + `IAbilityPolicy[]` covers all 7 current + planned archetypes; evaluate stateless array-backed micro-BT only if multi-phase boss logic exceeds 10 states. |
| **Full ECS Framework vs Hybrid OOP+DOD** | **Reject Full ECS / Adopt Hybrid OOP+DOD** | Selective `TypedArray` SoA in `navigationCore`, `VFXPool`, `SurfaceDecalManager`, `SpatialHash`, `EnemySeparationGrid`; cohesive objects + `EnemyVisualRigSlot` split for `<40` complex actors. |

---

## 9. DOD, Memory & GPU Resource Architecture Decisions

1. **Compact Active `EnemyCombatRecord[]` + Monomorphic Shape:** Initialize all `EnemyTypes.ts` optional fields eagerly at spawn (`null` / `0`) so V8 hidden classes stay monomorphic; swap-remove dead units from `enemies[]` once `rigRecycled === true` (`6 s` corpse fade).
2. **2-Part `EnemyRigSlot` + Geometry Merging (`~22 -> ~9` Meshes/Soldier):** Merge non-articulated sub-parts inside `EnemyArchetypeVisualPalette`, move `EnemyVisualRigSlot` updates to `WorldScenePresenter` with `>65–70 m` / off-frustum bone culling, and keep `EnemyRigPool` in `'pool:rigs'` across in-place checkpoint resets.
3. **2D DDA `sweptCast` & LOS Cooldown Parity:** Replace `CollisionSystem.sweptCast`'s `queryAABB` box scan (`>12 m` rays) with allocation-free 2D Amanatides-Woo DDA using `rayMath.ts` (`1e-9` unified slabs); add `losProbeCooldownSec` (`0.06–0.12s`) to `VehicleEntity` and `AirUnit`; fix player vs. AI wheel-spin sign mismatch (`VehicleManager.ts:861 vs 1255`).
4. **Eliminate Telemetry & Snapshot Churn:** Replace `Array.shift()` + `[...arr].sort()` in `PerformanceMonitor` and `RenderingQualityDirector` with fixed `Float32Array` circular buffers; pool `stepAnalyticalSpring` scalar returns; pool `WebGLQuery` handles with `try/finally` exception safety; remove `BuildHudSummary` from AI tick (`pull` at `18 Hz` only); adopt `getOrCreateSharedCharredMaterial` across `DestructionSystem` & `VehicleManager`; wire `TacticalLightBudgetManager.registerSearchlightCone` cleanly; clean up `DestructionSystem.prewarm` probe mesh; consolidate `PbrMaterialLibrary` and enforce strict `16`-bundle LRU eviction in `AssetManager`.
5. **Measurement Gate:** Capture Chrome DevTools Allocation Sampling, Heap Diff (Wave 1 -> Wave 10), CPU trace, and `renderer.info.render.calls` *before* and *after* Phase 6 changes—never claim runtime wins from static LOC alone.

---

## 10. Worker, Reliability & Context-Loss Architecture

- **Workers (`WorkerBridge`, `pbrTextureSynth`, `audioSynth`):**
  - Validate incoming worker payloads and bound `resultCount` against transferable `ArrayBuffer` byte lengths before iterating (`WorkerBridge.ts:841-866`, `navigation.worker.ts`, `MusicSynthWorkerClient.ts`).
  - Handle 250ms timeouts cleanly (`healthy = false` + `tryRecoverWorker()` across *all* worker calls, not just `uploadNavigationSurfaces`); call `resourceManager.release(workerKey)` on `onerror`.
  - Support synchronous `NavigationSolver` barrier mode cleanly in headless `SimulationWorld` replay tests, and benchmark net worker serialization cost vs main-thread execution on `<=40` agents.
- **WebGL Context-Loss & Visibility Symmetry:**
  - Wrap `GameLoop.pollSync()` in `gl.isContextLost()` + `try/catch` so context loss never bricks the frame scheduler.
  - On `webglcontextlost`: pause `GameLoop`, call `InputManager.clearAllInputs()`, suspend audio, purge `pendingGpuQueries`, pause `ArmoryWeaponStage3D` render loop and show `WeaponSilhouette` fallback. On `webglcontextrestored`: re-query `gpuTimerExt`, invalidate & force-update `ShadowCascadeController` maps, flag procedural textures `needsUpdate = true`, and trigger immediate render even when `reducedMotion && settled`.
  - On `visibilitychange`/`pageshow`: restore lifecycle audio suspension symmetrically when returning to *any* non-combat screen (not only `screen === 'playing'`).
- **Audio & Async Load Atomicity:** Move `muted` checks before voice eviction / music ducking in `AudioManager`; replace recursive track retry (`MusicPlayerController.ts:259`) with bounded iterative queue fallback; pass `AbortSignal` into `MissionLifecycleLoader.resolvePopulator` and defer `missionSelectionStore` / `collisionWorld` commits until load cancellation cannot leave partial state.

---

## 11. Data, Content & Persistence Contracts Classification

| Contract Surface | Pre-Release Compatibility Rule | Boundary Enforcement Mechanism |
|---|---|---|
| **Local Player Saves (`SaveManager`)** | **STRICT PRESERVE (Forward-Compatible):** Never wipe player saves across schema updates or mod additions/removals. | Run ordered `SchemaMigration[]` + full-tree `sanitizeAndQuarantine()` covering `activeMissionLoadout`, `loadoutPresets`, `savedWeaponBuilds`, `campaignLedger`, `squadRoster`, `playerCustomization`, and bounded `weaponUpgrades` *before* `ProgressionSaveSchema.safeParse()`. Preserve `unknownArchiveFields` + `STAGING/BACKUP/SAVE` FNV-1a envelope. |
| **User Settings (`SettingsManager`)** | **STRICT PRESERVE:** Preserve existing bindings, graphics, and accessibility prefs. | Route both `settingsStore` and `audioSettingsStore` through a single coordinated draft/merge persistence path so debounced HUD/slider drags cannot clobber audio toggles. |
| **Content Definitions & Future Packs** | **OPEN EXTENSIBILITY (Bounded):** Replace closed `z.enum` & `.max(5)` limits with branded string IDs (`WeaponId`, `EnemyArchetypeId`, `MissionKey`). | Validate external/future JSON `ContentPackSchema` at load boundaries with hard safety clamps (`maxDamage`, `maxFireRate`, `maxBlastRadius`, zero dynamic JS `eval`/`import()`). |
| **Worker Wire Contracts** | **INTERNAL VERSIONED BINARY/ZOD:** Break freely alongside matching worker code updates, **never** trust unvalidated `onmessage` counts. | Bounds-check `ArrayBuffer` byte lengths and schema tags in `WorkerBridge`, `navigation.worker`, `MusicSynthWorkerClient`, `audioSynth.worker`. |
| **Internal Manager / Component APIs** | **FREE TO REDESIGN:** Deliberately replace fat bags, leaky `CollisionWorld` internals, heterogeneous resets, and 9-boolean React props. | Gate internal contracts with compile-time TypeScript (`strictNullChecks` + `noUnusedLocals` by Phase 8) rather than `60 Hz` Zod checks. |
| **Replay & Diagnostic JSON (`InputCommandLog`, `DiagnosticExporter`)** | **BOUNDED REPRO FORMAT:** Fix `ACTION_BITS` to match `ExtendedInputAction`; record `initialSeed` + `schemaRevision`. | Validate JSON with a `ReplayLogSchema` on import instead of raw `JSON.parse`. |

---

## 12. Target Directory & Domain Organization

**Enforced Rules (`Rule E`):** Cohesive subsystem/feature folders (`2–3` levels max); zero `utils/`, `helpers/`, `common/`, `shared/`, `*Shared.ts` dumping grounds; zero `1`-file directory ceremony (`config/`, `narrative/`, `ui/shell/`, `ui/widgets/`, `ui/hooks/`, `ui/context/`, `ui/viewport/` folded cleanly).

```text
src/
├── core/                         # Leaf runtime primitives (contracts, math, hashing, materials, pooling, ResourceManager/AssetManager/PbrMaterialLibrary)
├── schemas/                      # 100% pure JSON/Zod contracts (zero src/data, three, or physics imports)
├── data/                         # Declarative capability registries, weapons/, enemies/, campaign/, and devMode.ts (absorbs src/config/)
├── assets/images/                # Static WebP theater & mode images only
├── storage/                      # SaveManager, SettingsManager, unified SettingsDraftBuffer, safeStorage, migrations/
├── campaign/                     # Pure meta-progression & loadout services (extracted out of gameplay/ so stores never touch combat!)
│   ├── CampaignBalanceProfile.ts, CampaignEventLedger.ts, CampaignProgressionService.ts
│   ├── DeploymentConfigValidator.ts, LoadoutValidationService.ts, MissionOutcomeBuilder.ts, ArmoryService.ts
├── audio/                        # WebAudio AudioManager, MusicCatalog, MusicPlayerController, MusicSynthWorkerClient, SfxSynthesizer, SpatialAcousticEngine
├── physics/                      # Unified Physics: broadphase/ (SpatialHash, rayMath), contracts/, solvers/, volumes/, debug/, sealed CollisionWorld
├── navigation/                   # Pure traversal profiles & nav contracts
├── workers/                      # Isolated Web Workers + WorkerBridge + navigationCore (zero three/react/stores)
├── world/                        # Procedural World Compiler -> WorldBuildOutput PODs + chunking/, builders/, environment/, maps/, rigs/ (MapAssemblyPipeline replaces MapBuilderShared)
├── effects/                      # VFXPool, BattlefieldVfxSystem, SurfaceDecalManager, TacticalLightBudgetManager
├── gameplay/                     # Headless deterministic 1/60s simulation (zero THREE.Scene/AudioManager/stores)
│   ├── simulation/               # SimulationWorld, SimulationClock, SimulationRng, SimEventBuffer, InputCommandLog, ReplayRunner
│   ├── contracts/                # GameplayPorts, IDamageableTarget, IWeaponViewPresenter
│   ├── combat/                   # BallisticSolver, CombatDamageResolver, CombatEngagementCoordinator, CombatFeedbackDirector, CombatTelemetryRecorder, ProjectileManager, ExplosiveManager
│   ├── player/                   # PlayerController (PlayerMotor FSM), OperatorArmRig, FirstPersonAnimationGraph
│   ├── weapons/                  # WeaponSystem, WeaponViewModels, ViewModelGeometryBank, AttachmentCompositionEngine, WeaponBallistics, WeaponBalanceTelemetry
│   ├── ai/                       # EnemyManager, EnemyTypes, EnemyPerceptionSystem, EnemyLocomotionSolver, EnemyAnimationSync, EnemyTelemetryMapper, SquadTacticsCoordinator, BattlefieldIntelligenceBoard
│   ├── squad/                    # FriendlySquadManager, FriendlyOperatorRigBuilder, SquadFormationSolver, SquadIntentRouter, SquadTacticalPlanner, SquadDialogueDirector
│   ├── vehicles/                 # VehicleManager, AirCombatManager, VehicleCameraRig, VehicleHandlingProfile, VehicleKinematics, VehicleAirCombatHelpers
│   ├── missions/                 # MissionDirector, MissionCheckpoint, EncounterDirector, SoloEncounterDirector, TacticalGuidanceSystem
│   ├── interactables/            # CargoLiftManager, SustainmentEconomyManager, HealthPickupManager
│   └── diagnostics/              # DiagnosticExporter, DiagnosticRulesEngine, HardwareReadinessHarness, PlaytestTelemetrySummary
├── rendering/                    # WebGL/Three.js pipeline (Renderer, ShadowCascadeController, AntiAliasingPolicy, GpuCapabilityDetector, RenderingQualityDirector, GraphicsAdaptiveCoordinator, RenderingBenchmarkSlice)
├── engine/                       # Thin Composition Host & Presenters
│   ├── adapters/                 # WorldScenePresenter, AudioPresenter, HudSnapshotPublisher, DebugTelemetryPublisher
│   ├── contracts/                # GameCommandPort (complete UI-to-Engine boundary)
│   ├── input/                    # InputManager, InputContextStack, InputActionRouter, InputFrame
│   ├── lifecycle/                # EngineLifecycle, MissionSessionController, MissionLifecycleLoader, MissionLoadCoordinator, CheckpointCoordinator
│   ├── telemetry/                # PerformanceGovernor, PerformanceMonitor, CombatDebugRenderer
│   ├── GameEngine.ts             # Thin Composition Root (<500 LOC)
│   └── GameLoop.ts
├── stores/                       # Thin Zustand 5 reactive stores (uiStore, settingsStore, audioSettingsStore, gameSessionStore, missionSelectionStore, progressionStore)
├── ui/                           # Feature-sliced React 19 UI
│   ├── app/                      # EngineHostContext, CommandHQTopBar, useViewportMode, fullscreen, AccessibilityDomSync
│   ├── primitives/               # Button, Card, cn, ConfirmDialog, Controls, ErrorBoundary, Tabs
│   └── features/
│       ├── title/                # TitleScreen, MusicPlayerPanel
│       ├── campaign/             # CampaignScreen, Step*, AttachmentWorkbenchDrawer, CampaignSecondaryDrawers
│       ├── armory/               # ArmoryScreen, AttachmentBenchPanel, ArmoryWeaponStage3D, WeaponSilhouette
│       ├── settings/             # SettingsPanel (shell + 8 tabs + KeybindCaptureState), MobileHudEditorModal, HardwareQaModal
│       ├── hud/                  # GameHUD, hudSlices/* (split from HudSlices.tsx), TacticalMiniMap, TacticalOverlays, SquadCommandHud, mobileHudLayoutEngine
│       ├── touch/                # Decomposed MobileTouchControls (TouchAnalogStick, TouchLookSurface, TouchSteeringWheel, TouchActionCluster, MobileSquadCommandStrip)
│       ├── overlays/             # MissionIntroOverlay, LoadingOverlay, PauseOverlay, DebriefScreen, ToastAndRecoveryLayer, HowToPlayModal
│       └── debug/                # CombatDebugOverlay, CombatDebugTabs, VanguardPerfPanel
└── tests/                        # Domain-organized verification + setup.ts + harnesses/
    ├── architecture/, physics/, simulation/, rendering/, lifecycle/, ui/, stages/, harnesses/
```

---

## 13. Agent-Context & Repository Knowledge Architecture

Designed specifically to minimize token bloat and read amplification across Antigravity, Claude Code, and Codex workflows without sacrificing correctness:

1. **Concise Root `AGENTS.md` (`<=120` Lines):** Commands (`bun run lint`, `test:arch`, `test:sim`, `build`), 8-layer dependency summary, active architecture status (e.g., do not touch retired wrappers), and browser-tier rules—replacing multi-file discovery.
2. **Short Domain Architecture Index & Narrow ADRs (`docs/architecture.md` + `docs/adr/0001-*.md`):** 1-page module map linking directly to contract files (`GameplayPorts.ts`, `GameCommandPort.ts`, `worldBlueprint.schema.ts`) and key invariants (`CLOCK-01`, `IResettable`, `Rule A/F`), instead of loading 40–120 KB audit reports into routine tasks.
3. **Scoped Scripts & Monolith Splitting:** Add targeted scripts in `package.json` (`test:arch`, `test:physics`, `test:sim`, `test:ui`, `test:lifecycle`, `test:e2e`) and decompose monoliths (`GameEngine`, `EnemyManager`, `MobileTouchControls`, `SettingsPanel`, `HudSlices`) so any agent editing one feature opens `1–3` focused `150–400` LOC files rather than `3,500`-LOC hubs.
4. **Provider-Aware Practices (Verified Against Official Tool Docs):**
   - **Antigravity:** Use `/context` to watch token saturation, `/btw` for side queries without polluting main context, `/compact` at batch boundaries preserving exact decisions/paths, and bounded `/swarm` or read-only subagents with non-overlapping directory ownership.
   - **Claude Code:** Keep `CLAUDE.md` lean (`<150` lines), keep heavy grep/test verification inside isolated subagents returning concise summaries, lazy-load specialized skills on demand, and scope Vitest runs to avoid multi-thousand-line stdout flooding.
   - **Codex-style Workflows:** Support directory-scoped `AGENTS.md` overrides (`src/gameplay/AGENTS.md`, `src/ui/AGENTS.md`) containing only local invariants (`Rule F` determinism rules in `gameplay/`, `useShallow` & DOM-ref rules in `ui/`), preventing irrelevant global instructions from loading on focused tasks.
5. **Measurement Honesty:** Token reduction and compaction savings will be measured during Phases 1–7 only where the harness exposes token telemetry (`/context` / subagent usage stats); do not fabricate exact token percentages upfront.

---

## 14. Static Architecture Fitness Rules (`Rules A–F` + Hardened Extensions)

Enforced in `src/tests/architecture/architectureFitness.test.ts` on every commit:
- **Rule A (Strict Layer DAG):** Enforce Section 3 DAG cleanly—**fix existing blind spots**: separate `schemas` from `data` (`schemas` imports zero `data`/`core`/`physics`/`three`), forbid `engine -> stores` outside `src/engine/adapters/`, and validate `storage` / `workers` / `physics` boundaries.
- **Rule A2 (`stores` & `campaign` Isolation):** `src/stores/*` may never import real-time `src/gameplay/*`, `src/engine/*`, `src/world/*`, or `src/physics/*`; all domain math runs through pure `src/campaign/*`. Zero `static default*` test shims allowed inside `src/gameplay/*`.
- **Rule B (Zero Cycles):** Strictly `0` static SCCs across value and `import type` edges.
- **Rule C (Worker & Test Env Isolation):** Zero `three`, `react`, `zustand`, or `src/stores/*` inside `src/workers/**`; `vitest.config.ts` keeps pure simulation/physics suites in `node` (zero `jsdom` tax).
- **Rule D (Compiler Strictness & Bundle Budgets):** Progressive ratchet culminating in `strictNullChecks: true` + `noUnusedLocals: true` (`tsconfig.json`) and Vite chunk budget test confirming `GameEngine` & `MobileTouchControls` remain lazy-split off Title entry (`CampaignScreen` < `65 kB` after separating combat catalogs).
- **Rule E (Folder Cohesion & Anti-Dump Guard):** Reject `src/{utils,helpers,common,shared}/`, `*Shared.ts` files (allowlist `MapBuilderShared.ts` burned to `0` in Phase 6), and single-file orphan UI/gameplay directories.
- **Rule F (Full-Simulation Determinism Guard):** Expand beyond `src/gameplay/` to scan **`src/gameplay/**` AND `src/engine/GameEngine.ts` + `src/engine/GameLoop.ts` (simulation timing hooks)** for zero `Math.random()`, zero `Date.now()`, and zero `performance.now()` inside gameplay/simulation logic. Remove the blanket `/campaign/` carve-out by extracting `src/campaign/` cleanly and passing explicit `nowMs` parameters into `CampaignProgressionService` / `ArmoryService` / `LoadoutValidationService`!

---

## 15. Testing, Profiling & Release Verification Strategy

1. **Test Layers Mapped by Risk (Avoid Self-Confirming Tests):**
   - *Architecture & Dependency Tests:* `architectureFitness.test.ts` (`Rules A, A2, B–F`).
   - *Domain Unit & Contract Tests:* Pure Node tests for `src/campaign/*`, `WeaponArchetypeRegistry`, `CollisionSystem` 2D DDA fuzz tests vs. brute-force AABB, `saveMigrationPipeline` corrupted/future-mod fixtures, `WorkerBridge` malformed buffer fuzzing, `InputCommandLog` bitmask parity against `ExtendedInputAction`.
   - *Headless Integration & Determinism Replay Tests:* Real `SimulationWorld` + `ReplayRunner` executing multi-wave combat, vehicles, explosives, and checkpoint save/restore in Node (`0` WebGL/DOM mocks), asserting identical state checksums across `30 FPS`, `60 FPS`, and `120 FPS` dt schedules.
   - *React Interaction & Store Boundary Tests:* Testing Library tests for `MobileTouchControls` (verify `0` parent re-renders on `pointermove`), `SettingsDraftBuffer` + `audioSettingsStore` concurrency, `MusicPlayerPanel` stable `MusicCommandPort` ref, `HudSnapshotPublisher` read-only wave invariants.
   - *Resource Lifecycle & Context-Loss Tests:* Fault-injection tests for `GameLoop.pollSync()` `webglcontextlost`, `AssetManager` eviction past 16 patterns, `WorkerBridge` timeout + `onerror` recovery, `startMission()` mid-stage `AbortError` cleanup.
   - *Performance/Memory Benchmarks & Soak Tests:* Wave 1 -> Wave 10 headless leak soak (`enemies.length`, `ResourceManager` tracked count) + Chrome DevTools CPU/Allocation/Heap/`renderer.info` captures before/after Phase 6.
2. **Browser Verification Tiers (Preserved Strictly):**
   - **Desktop & Tablet (`1440×900` / `1920×1080` / `1024×768`):** Primary visual & HUD inspection via Google AI Studio built-in browser workflow + Playwright E2E (`Missions 1–5`, combat kills, checkpoints, vehicles, `abortToMenu()`).
   - **Mobile Landscape Emulation (`844×390`, `915×412`, `667×375`, `850×340` + portrait gate):** External Chrome emulation + Playwright touch multi-pointer E2E.
   - **Physical Android Hardware *(Mandatory Pre-Release Step — Never Substituted by Chrome Emulation)*:** Real multitouch pointer tracking, OS safe-area/notch insets, hardware WebAudio unlock, thermal pacing, and dual-WebGL context pressure (`ArmoryWeaponStage3D`).

---

## 16. Dependency-Aware Restructuring Plan (`Phases 0–8`)

Ordered strictly by true runtime and dependency prerequisites: triage broken foundations & fix split-brain directories early (move-only), isolate stores/domain boundaries before unifying `SimulationWorld` with `GameEngine`, separate presentation cleanly before capability/DOD passes, and land UI/compiler strictness over stable simulation contracts.

### Phase 0 — Repository Baseline, Triage & Guardrail Prep
- **Objective & Architectural Outcomes:** Protect working-tree gains, kill misleading Batch 4 signals, fix immediate determinism/mutation bugs in live runtime paths, and establish baseline test/navigation scripts.
- **Source Areas & Responsibilities:** `package.json`, `GameEngine.ts:959,1324,3146`, `HudSnapshotPublisher.ts:442`, `MissionDirector.ts:395-449`, `FirstPersonAnimationGraph.ts:276`, `VehicleManager.ts:861 vs 1255`, `SimulationClock.ts` call sites, plus concise root `AGENTS.md` + `docs/adr/0001-batch4-status.md`.
- **Prerequisites:** Current green baseline (`tsc --noEmit`, `52/52` Vitest files / `389/389` tests, `vite build`).
- **Bounded Batches:**
  - *Batch 0A:* Create root `AGENTS.md` (`<120` lines), ADR documenting unwired Batch 4 stubs, and scoped `package.json` test scripts (`test:arch`, `test:sim`, `test:physics`, `test:ui`, `test:lifecycle`).
  - *Batch 0B:* Fix 4 live bugs right away: remove `evaluateWaveProgression` cooldown write from `HudSnapshotPublisher` read path; stop `GameEngine.onRender` stealing `fixedStep` look deltas; fix `FirstPersonAnimationGraph.ts:276` `'WEAPON_SWITCH'` lock; align `VehicleManager` wheel spin signs; replace `GameEngine.ts:959,1324` `Date.now()`/`Math.random()` with `simClock`/`rng`.
- **Interface & Ownership Changes:** `MissionDirector.getWaveStatus()` becomes pure read-only; wave reinforcement cooldown mutation moves strictly inside `MissionDirector.update()`; `InputManager` provides non-destructive look peek for `onRender` if needed.
- **Tests & Regression Scenarios:** Regression tests proving: (1) high-refresh `substeps === 0` HUD polls never trigger `antiStallReinforcementCooldownSec`; (2) `FirstPersonAnimationGraph` transitions out of `'WEAPON_SWITCH'` when `equipProgress01 === 1.0`; (3) `onRender` never starves `vehicles.update` `hasPendingLookDelta()`.
- **Static Rules & Budgets:** Zero new `Rule A/B` edges; baseline Chrome Performance + `renderer.info` capture recorded on Mission 1 combat before structural refactors.
- **Risks & Rollback:** Minimal risk; each bugfix is an isolated single-function patch cleanly revertible without architectural churn.
- **Definition of Done & Evidence:** `tsc --noEmit`, `vitest run`, `vite build` green + 3 new regression assertions passing + Chrome baseline numbers logged.
- **Next Phase Prerequisite:** Clean green baseline and accurate `AGENTS.md` context map.

---

### Phase 1 — Move-Only Folder Consolidation & Strict Layer Fitness Gates
- **Objective & Architectural Outcomes:** Eliminate split-brain directories (`gameplay/`, `engine/`, `ui/`, `tests/`) and close all `Rule A/E/F` loopholes **before** writing refactor code, slashing agent grep cost across Phases 2–8.
- **Source Areas & Responsibilities:** Pure `git mv` + import-path updates across `src/gameplay/*`, `src/engine/*` (extracting `src/rendering/*`), `src/config/devMode.ts` -> `src/data/`, `src/assets/PbrMaterialLibrary.ts` -> `src/core/resources/`, `src/gameplay/campaign/*` + `ArmoryService.ts` -> `src/campaign/`, `src/ui/` -> `src/ui/{app,primitives,features/*}/`, `src/tests/*` -> domain subfolders + `vitest.config.ts`.
- **Prerequisites:** Phase 0 complete.
- **Bounded Batches:**
  - *Batch 1A (Move-Only):* Reorganize `src/campaign/`, `src/rendering/`, `src/gameplay/*`, `src/engine/*`, `src/ui/*`, `src/data/devMode.ts`, `src/tests/*` (`0` behavior/logic changes). Relocate zero-DOM `.test.ts` files (`combat.test.ts`, etc.) out of `JSDOM_TS_FILES`.
  - *Batch 1B (Strict Fitness Gates):* Update `architectureFitness.test.ts`: split `'schemas'` from `'data'`, enforce `Rule A2` (`stores -> src/campaign` only, `engine -> stores` allowlisted strictly to `adapters/`), expand `Rule E` (`*Shared.ts` allowlisting only `MapBuilderShared.ts` until Phase 6, reject 1-file UI folders), expand `Rule F` to `GameEngine`/`GameLoop` simulation hooks + remove blanket `/campaign/` carve-out by injecting `nowMs`.
- **Interface & Ownership Changes:** Import paths updated across workspace; `src/campaign/` owns pure meta-progression; `src/rendering/` owns WebGL render pipeline.
- **Tests & Regression Scenarios:** Full `vitest run`, `vite build`, `architectureFitness.test.ts` green with updated allowlists for remaining `schemas -> data` (`save.schema.ts`) and `GameEngine -> stores`.
- **Static Rules & Budgets:** Enforce `jsdom` invocation reduction in `vitest run` output; `0` logic diffs inside Batch 1A commits.
- **Risks & Rollback:** Import path churn across tests; mitigated by strictly separating move-only commits from logic edits (`git revert` trivial).
- **Definition of Done & Evidence:** Zero flat 24-file `gameplay/` or 57-file `tests/` dumps; `Rule A/A2/B/C/E/F` active and verified.
- **Next Phase Prerequisite:** Stable domain directory layout and accurate fitness ratchet.

---

### Phase 2 — Leaf Schema Purification, Persistence Hardening & Global Shim Removal
- **Objective & Architectural Outcomes:** Purify `src/schemas/` (`0` `data/` imports), eliminate save wipes on future/mod IDs, fix settings clobber races, make WebGL context loss/worker recovery resilient, and delete all 4 global `static default*` test backdoors.
- **Source Areas & Responsibilities:** `src/schemas/save.schema.ts`, `src/storage/migrations/saveMigrationPipeline.ts`, `src/storage/SaveManager.ts`, `src/storage/SettingsDraftBuffer.ts`, `src/stores/settingsStore.ts`, `src/stores/audioSettingsStore.ts`, `src/stores/uiStore.ts`, `src/tests/setup.ts`, `src/engine/GameLoop.ts`, `src/engine/Renderer.ts`, `src/engine/ShadowCascadeController.ts`, `src/workers/WorkerBridge.ts`, `src/workers/navigation.worker.ts`, `src/audio/{AudioManager,MusicPlayerController,MusicSynthWorkerClient}.ts`.
- **Prerequisites:** Phase 1 complete (`src/campaign/` & strict `Rule A/A2`).
- **Bounded Batches:**
  - *Batch 2A (Schemas & Persistence):* Move default save/loadout factory assembly out of `save.schema.ts` into `data/`/`storage/`; extend `saveMigrationPipeline.sanitizeAndQuarantine()` to `activeMissionLoadout`, `loadoutPresets`, `savedWeaponBuilds`, `campaignLedger`, `squadRoster`, `playerCustomization`, and clamped `weaponUpgrades`; unify `audioSettingsStore` & `settingsStore` onto single coordinated `SettingsDraftBuffer` (flushing before Settings baseline snapshots); cap IDB benchmark payload & add Zod check on `InputCommandLog`/`DiagnosticExporter` JSON parse.
  - *Batch 2B (Global Shim Removal & Reliability Hardening):* Delete `WeaponSystem.defaultProgressionPort`, `CombatFeedbackDirector.default*`, `TacticalGuidanceSystem.defaultDismissalQuery` and inject ports cleanly in constructors/step calls; break `uiStore <-> settingsStore` bidirectional subscribe cycle; harden `GameLoop.pollSync()` (`isContextLost()` + `try/catch`), `Renderer`/`ShadowCascadeController` restore, `visibilitychange`/`pageshow` non-playing audio resume, `WorkerBridge` timeout recovery + `ArrayBuffer` bounds checks + `onerror` release, `AudioManager` mute-before-evict order, and `MusicPlayerController` iterative retry + `MusicSynthWorkerClient` recovery.
- **Tests & Regression Scenarios:** Save migration tests injecting unknown weapon/mission/role/build IDs across all 6 sub-branches verifying zero profile reset; concurrent `settingsStore` + `audioSettingsStore` write test; fault-injection tests for `pollSync()` context loss, `visibilitychange` from Settings/Paused, and `WorkerBridge` timeout recovery.
- **Static Rules & Budgets:** `Rule A` (`schemas -> data`) ratchet = `0`; zero `static default*` store shims in `src/gameplay/`.
- **Risks & Rollback:** Legacy save migration edge cases; preserve `STAGING_KEY`/`BACKUP_KEY` fallback and run characterization tests on `v2/v3/v4` fixtures first.
- **Definition of Done & Evidence:** `vitest run` + new persistence/context-loss/worker-fault suites pass; `Rule A` leaf purity = `0`.
- **Next Phase Prerequisite:** Clean pure leaf contracts and reliable runtime boundary primitives ready for `SimulationWorld`.

---

### Phase 3 — Runtime & Loop Convergence (`GameEngine` Decomposition Into Live `SimulationWorld`)
- **Objective & Architectural Outcomes:** Collapse the Batch 4 split-brain by retiring unused stubs and making **one** `SimulationWorld` (`1/60s` fixed step including deterministic AI strides) + `MissionSessionController` drive live `GameEngine` (`GameEngine.ts < 500` LOC, `< 25` imports).
- **Source Areas & Responsibilities:** `src/engine/GameEngine.ts` (`3,500` LOC), `src/engine/GameLoop.ts`, `src/engine/lifecycle/`, `src/engine/MissionLifecycleLoader.ts`, `src/engine/CheckpointCoordinator.ts`, `src/engine/input/`, `src/gameplay/simulation/SimulationSession.ts` (-> `SimulationWorld.ts`), `src/gameplay/simulation/ReplayRunner.ts`, `src/gameplay/simulation/InputCommandLog.ts`, `src/gameplay/CombatDamageResolver.ts`, `src/gameplay/MissionCheckpoint.ts`.
- **Prerequisites:** Phase 2 complete (zero global shims, hardened lifecycle/worker recovery).
- **Bounded Batches:**
  - *Batch 3A (Lifecycle & Input Convergence):* Extract `MissionSessionController` uniting `EngineLifecycle`, `MissionLoadCoordinator`, single async `MissionLifecycleLoader` (`AbortSignal` through `resolvePopulator`, zero sync/async duplication), and uniform `IResettable[]` registration across all 18 managers (retiring `CheckpointCoordinator`'s 26-field bag & `MissionSessionCoordinator`). Implement `InputContextStack` + `InputActionRouter` -> immutable `PlayerInputFrame` (polled once per tick, eliminating 15–25× `getGamepad()` IPC calls & raw `KeyboardEvent.code` bypasses).
  - *Batch 3B (Live `SimulationWorld` Convergence):* Fix `SimulationClock(1/60, 0)` arg order and derive child `SimulationRng` per manager; fix `SimulationWorld.stepFixedTick` execution order (`weapons.stepState` -> `player` -> `refreshTargets` -> `vehicles/air` -> `weapons.resolveShots` -> `projectiles/explosives/destruction` -> deterministic `1/3/12`-tick `enemies/squad` AI -> `sustainment/missions`); move `GameEngine`'s `501`-LOC `onFixedStep` + `203`-LOC `onScheduleAI` + `180`-LOC squad fire loop into `SimulationWorld`; unify `GameLoop.tick` vs `stepFrameForTest`; align `InputCommandLog` `ACTION_BITS` to `ExtendedInputAction` + fix `wasActionPressed` edge detection & vehicle controls; retire hollow `EncounterCoordinator` and deduplicate `CombatDamageResolver`.
- **Tests & Regression Scenarios:** Headless `SimulationWorld` + `ReplayRunner` parity tests (`30 FPS` vs `60 FPS` vs `120 FPS` producing identical state hash across combat, grenades, vehicles, and checkpoints); async `startMission()` mid-stage abort soak test; Playwright E2E verifying Mission 1 gameplay & checkpoint reload parity.
- **Static Rules & Budgets:** `GameLoop` runs deterministic fixed-step AI; `GameEngine.ts < 550` LOC & zero gameplay math loops; `Rule F` passes across `SimulationWorld` + `GameEngine`.
- **Risks & Rollback:** Intra-tick ordering bugs during `onFixedStep` migration (`vehicles`/`player`/`explosives`); mitigate via side-by-side step-order characterization suite before deleting legacy `GameEngine` inline blocks.
- **Definition of Done & Evidence:** Live `GameEngine` executes `SimulationWorld` cleanly; `GameLoop` variable-`dt` `scheduleAI` removed; all Vitest + E2E pass.
- **Next Phase Prerequisite:** Unified `SimulationWorld` owning live simulation ticks.

---

### Phase 4 — Strict Presentation Separation (`SimEventBuffer`, `WorldScenePresenter`, `AudioPresenter`, `HudSnapshotPublisher`)
- **Objective & Architectural Outcomes:** Strip `THREE.Scene`, `VFXPool`, `AudioManager`, and `stores/*` out of `src/gameplay/*`, upgrading `PresentationCueBuffer` -> priority-partitioned `SimEventBuffer` and making `HudSnapshotPublisher` strictly read-only.
- **Source Areas & Responsibilities:** `src/gameplay/simulation/PresentationCueBuffer.ts` (-> `SimEventBuffer`), `src/gameplay/weapons/{WeaponSystem,WeaponViewModels}`, `src/gameplay/combat/{CombatDamageResolver,ExplosiveManager}`, `src/engine/adapters/`, `src/engine/HudSnapshotPublisher.ts`, `src/engine/contracts/GameCommandPort.ts`, `src/audio/AudioManager.ts`.
- **Prerequisites:** Phase 3 (`SimulationWorld` drives the live loop).
- **Bounded Batches:**
  - *Batch 4A (`SimEventBuffer` & `IWeaponViewPresenter` Bridge):* Upgrade `SimEventBuffer` with VFX oldest-overwrite ring + `droppedVfxCount` telemetry, Audio `(cueKey, 4m bucket)` coalescing, and bounded UI feed. Split `WeaponSystem` simulation from `IWeaponViewPresenter` (`WeaponViewModels` + `FirstPersonAnimationGraph` vs `NullWeaponPresenter` in Node tests).
  - *Batch 4B (Adapters & Store Boundary Purification):* Route simulation VFX/audio/UI bursts through `SimEventBuffer` drained 1×/frame by `WorldScenePresenter` & `AudioPresenter`; fold `UiTelemetryAdapter` into `HudSnapshotPublisher` (double-buffering `objectives`, `ordnance`, `squadSummary`, `orderPing`, quantizing floats, using nullable `activeVehicle`/`activeBoss`, gating `setDownedState <= 10 Hz`, flushing `hitFeedback` `1×/frame`); expand `GameCommandPort` (removing all 15 `App.tsx` direct `GameEngine` method bypasses and `AudioManager.activeInstance`).
- **Tests & Regression Scenarios:** Pure Node `SimulationWorld` full-combat integration test (`0` `THREE.WebGLRenderer`/`AudioContext`/Zustand mocks); `SimEventBuffer` burst overflow + shotgun audio coalescing test; `HudSnapshotPublisher` reference-stability & zero-side-effect test.
- **Static Rules & Budgets:** `Rule A` enforces `0` `src/gameplay/* -> stores | engine | AudioManager | VFXPool`; `0` `engine -> stores` outside `engine/adapters/`.
- **Risks & Rollback:** First-person IK / recoil feel drift when bridged through `IWeaponViewPresenter`; gate with `weaponAndEnemyAnimation.test.ts` + manual desktop playtest.
- **Definition of Done & Evidence:** `SimulationWorld` runs 100% headlessly in Node; `GameEngine` only wires `EngineHostContext` and steps loop + presenters.
- **Next Phase Prerequisite:** Gameplay actors free of presentation/store side effects.

---

### Phase 5 — Gameplay Subsystem Decomposition, Open Registries & Actor FSMs
- **Objective & Architectural Outcomes:** End `9–12`-file Weapon / `8–11`-file Enemy / `6–8`-file Mission Shotgun Surgery, break the `847`-LOC `stepEnemyAI` (`CC 287`), unify `BipedLocomotionState`, and extract bounded damage/combatant cycles.
- **Source Areas & Responsibilities:** `src/schemas/{weapon,enemy,mission,contentPack}.schema.ts`, `src/data/`, `src/gameplay/weapons/WeaponSystem.ts`, `src/gameplay/ai/{EnemyManager,EnemyLocomotionSolver,EnemyTacticalPerceptionSolver,SquadTacticsCoordinator}`, `src/gameplay/player/PlayerController.ts`, `src/gameplay/squad/FriendlySquadManager.ts`, `src/gameplay/vehicles/{VehicleManager,AirCombatManager}`, `src/gameplay/combat/ExplosiveManager.ts`, `src/gameplay/missions/{MissionDirector,EncounterDirector,SoloEncounterDirector,TacticalGuidanceSystem}`.
- **Prerequisites:** Phase 4 (pure gameplay actors decoupled from Three/Audio/Stores).
- **Bounded Batches:**
  - *Batch 5A (Open Type Objects & Capability Packs):* Convert `WeaponIdSchema`, `EnemyArchetypeSchema`, `VehicleTypeSchema`, `MapIdSchema` to branded open string IDs + bounded `ContentPackSchema`. Consolidate unified `WeaponArchetypeRegistry` (`ReloadStrategy`, `BallisticDeliveryStrategy`, `OpticPolicy`, `WeaponMeshBuilder` recipe, `WeaponSilhouette` SVG descriptor, audio keys), `EnemyArchetypeRegistry` (`IAbilityPolicy[]`), `MissionPackRegistry` + `DeploymentModeStrategy`.
  - *Batch 5B (FSMs, Compositional AI Cycle & Bounded Mediator):* Refactor `PlayerController` flags -> `PlayerMotor` FSM & recoil/vitals split; `WeaponSystem` -> `WeaponActionFsm`; `EnemyManager.stepEnemyAI` -> `EnemyPerceptionSystem` + `EnemyAiFsm` (`Record<EnemyAwarenessState, Handler>`); extract compositional `stepRangedCombatantCycle` shared across `EnemyManager`, `VehicleManager`, `AirCombatManager` (eliminating `~450` LOC copy-paste & unifying the 19-field `CombatPerceptionComponent` + `BurstWeaponComponent`); fix `EnemyLocomotionSolver` `reserve_assault_1` parity assumption; extract bounded `ExplosionDamageMediator` (stripping 5 manager params from `ExplosiveManager`); convert `TacticalGuidanceSystem` ladder to ordered `HintRule[]` table; move UI prompt strings out of `MissionDirector.getActiveActionDirective`.
- **Tests & Regression Scenarios:** Extensibility proof test registering 1 mock weapon + 1 mock enemy + 1 mock mission solely inside `src/data/*` (zero edits to `WeaponSystem`/`EnemyManager`/`WeaponSilhouette`/`MissionDirector`); `PlayerMotor` & `EnemyAiFsm` transition matrix tests; `DiagnosticRulesEngine` zero-invariant-violation run.
- **Static Rules & Budgets:** No function `> 120` LOC or `CC > 25` inside `src/gameplay/ai|weapons|player|vehicles/`; `Rule F` green.
- **Risks & Rollback:** AI behavior/balancing drift across 7 archetypes when factoring `stepRangedCombatantCycle`; run `AiStressArena` and `stage5cPhysicsAiAndIntegrity` after each actor refactor.
- **Definition of Done & Evidence:** Weapon/Enemy/Mission additions localize cleanly to `src/data/*`; `stepEnemyAI` dissolved into focused FSM handlers.
- **Next Phase Prerequisite:** Capability-driven descriptors & clean actor splits ready for world/rig/DOD optimization.

---

### Phase 6 — World Output Decoupling, GPU Pools, Physics Sealing & Measured DOD Pass
- **Objective & Architectural Outcomes:** Break `world -> physics/gameplay` coupling via `WorldBuildOutput` POD specs, delete `MapBuilderShared.ts`, seal `CollisionWorld`, and execute Chrome-profiled CPU/GC/GPU optimizations.
- **Source Areas & Responsibilities:** `src/world/`, `src/physics/`, `src/effects/`, `src/core/resources/`, `src/rendering/`, `src/gameplay/ai/`, `src/gameplay/vehicles/`.
- **Prerequisites:** Phase 5 (`EnemyArchetypeRegistry` drives rig recipes cleanly) + Phase 0 Chrome baseline captures.
- **Bounded Batches:**
  - *Batch 6A (`WorldBuildOutput` & Sealed Physics):* Rename/split `MapBuilderShared.ts` into `MapAssemblyPipeline.ts` producing pure `WorldBuildOutput` POD specs (`ColliderSpec[]`, `LiftSpec[]`, `CrateSpec[]`, `NavPortalSpec[]`) hydrated by `MissionSessionController`; seal `CollisionWorld` (`private physicsWorld`/`spatialHash`), fix `resolveVehicleMovement` scratch return, migrate `CollisionSystem` to `rayMath.ts` + 2D DDA `sweptCast` (`>12 m`).
  - *Batch 6B (Measured GPU/CPU/Memory Optimization):* Swap-remove dead `EnemyCombatRecord`s after corpse recycle (`6 s`); initialize all `EnemyUnit` fields eagerly at spawn; split `EnemyVisualRigSlot` to `WorldScenePresenter` with `>65–70 m` bone culling + `mergeGeometries` (`~22 -> ~9` meshes/soldier); persist `EnemyRigPool` in `'pool:rigs'` across checkpoints; add `losProbeCooldownSec` to `VehicleEntity`/`AirUnit`; unify `ScopedVisualPalette` (`AirRigBuilder`, `FriendlyOperatorRigBuilder`), shared `charredMaterial`, `AssetManager` strict `16`-bundle LRU eviction + `PbrMaterialLibrary` unification; wire `TacticalLightBudgetManager.registerSearchlightCone`; add `VFXPool.dispose()` + `DestructionSystem.prewarm` cleanup; convert `PerformanceMonitor`/`RenderingQualityDirector` to `Float32Array` circular buffers, scalar `stepAnalyticalSpring`, and `try/finally` `WebGLQuery` pool.
- **Tests & Regression Scenarios:** Fuzz test comparing 2D DDA `sweptCast` against brute-force AABB across 1,000 random rays; Wave 1 -> Wave 10 heap/entity-count soak test; checkpoint preserve-pool verification; worker vs sync `NavigationSolver` latency microbenchmark.
- **Static Rules & Budgets:** `Rule E` (`MapBuilderShared.ts` gone) = `0`; **Target Metrics (Must Verify With Before/After Captures):** reduced young-gen MB/s allocation & GC pauses, `~2–3×` fewer soldier rig draw calls, zero `CollisionWorld` public internals.
- **Risks & Rollback:** 2D DDA ray boundary edge cases or merged-geometry rigging offsets; gate with cross-map physics integrity tests & AI studio visual inspection.
- **Definition of Done & Evidence:** Before/after Chrome Performance + Heap + `renderer.info` measurements documented alongside green physics/rendering suites.
- **Next Phase Prerequisite:** Clean `WorldBuildOutput` & low-churn engine snapshots ready for React UI decomposition.

---

### Phase 7 — React 19 Feature-Sliced UI Decomposition, Render Isolation & Bundle Splitting
- **Objective & Architectural Outcomes:** Eliminate all React render churn, boolean/prop explosions, Purity/StrictMode violations, mega-components, and monolith UI bundles without altering `DESIGN.md` visual craft.
- **Source Areas & Responsibilities:** `src/App.tsx`, `src/ui/features/{hud,touch,settings,campaign,armory,overlays,debug,title}/`, `src/ui/app/`, `src/stores/`, `vite.config.ts`.
- **Prerequisites:** Phase 4 (`GameCommandPort` complete, memoized `MusicCommandPort`, `HudSnapshotPublisher` quantized/nullable) & Phase 2 (`SettingsDraftBuffer`).
- **Bounded Batches:**
  - *Batch 7A (HUD & Touch Decomposition):* Split `HudSlices.tsx` by region (`hudSlices/*`), drop 9/7-boolean props on `HudTopRightCluster`/`HudTopCenterStack`, delete whole-`s.hud` subs (`HudTouchControlsSlot`, `HudTacticalOverviewSlot`, `PauseOverlay`), move `computeMobileHudLayout` to `useMemo`, dedupe `HudObjectivesCard`. Decompose `MobileTouchControls.tsx` (`1,934` LOC) into `useTouchGestureEngine` (DOM-ref transforms, `0` drag React renders), `TouchInfantryOverlay`, `TouchVehicleOverlay`, and `TouchTacticalDrawer`; remove `uiStore.setState` inside `useState` & `MobileSquadCommandStrip` render-time ref write.
  - *Batch 7B (Settings, Armory, Campaign, Overlays, `App.tsx` & Chunks):* Decompose `SettingsPanel.tsx` into `SettingsShell` + 8 tab components + `KeybindCaptureState` union (drop per-render `6× structuredClone` & `useTransition`); refactor `MobileHudEditorModal.tsx` to local draft during `pointermove` + single `updateInput` on `pointerup`; fix `ArmoryWeaponStage3D` idle `rAF` halt when settled + context-loss `WeaponSilhouette` fallback; split `Overlays.tsx` & `StepConfigureOperation.tsx`, replace 11 whole-`s.save` subs with domain selectors; shrink `App.tsx` `< 150` LOC (`<AccessibilityDomSync />`, collapsed portrait effect, fixed `handleDeploy` deps); configure `vite.config.ts` app `manualChunks`.
- **Tests & Regression Scenarios:** React Testing Library render-count spy assertions proving `0` parent renders during `MobileTouchControls` & `MobileHudEditorModal` `pointermove`, `0` teardown loops on `MusicPlayerPanel`, and `AttachmentWorkbenchDrawer` unmounted when closed; mobile & desktop visual inspection.
- **Static Rules & Budgets:** Zero React 19 purity/ref violations; Title initial JS payload verified free of `GameEngine`, `MobileTouchControls`, and combat catalogs (`Rule D`).
- **Risks & Rollback:** Mobile multitouch pointer capture edge cases during `MobileTouchControls` extraction; keep external Chrome touch test running after each extracted control.
- **Definition of Done & Evidence:** React Profiler confirms zero touch-drag / idle-HUD re-renders; all UI & fullscreen tests pass.
- **Next Phase Prerequisite:** Clean decomposed UI and strict module boundaries ready for final compiler tightening & release hardening.

---

### Phase 8 — Compiler Strictness, E2E Expansion & Pre-Release Verification Gate
- **Objective & Architectural Outcomes:** Enable TypeScript strict null/unused safety (`strictNullChecks`, `noUnusedLocals`), close all E2E & fault-recovery verification blind spots, and certify release readiness across desktop, emulated mobile, and physical Android.
- **Source Areas & Responsibilities:** `tsconfig.json`, `e2e/responsive-and-gameplay.spec.ts`, `src/tests/architecture/architectureFitness.test.ts` (`Rule D` active), residual strictness fixes across `src/`.
- **Prerequisites:** Phases 1–7 complete.
- **Bounded Batches:**
  - *Batch 8A:* Enable `"strictNullChecks": true` and `"noUnusedLocals": true` (`noImplicitAny` evaluated/enabled), fix surfaced null/dead-local issues cleanly, retire placeholder test assertions (`THREE.REVISION`), enforce `Rule D` bundle budgets in `architectureFitness.test.ts`.
  - *Batch 8B:* Expand `e2e/` coverage to combat kills, vehicle turret/driving, Missions 2–5, checkpoint reload, `abortToMenu()`, `DebriefScreen`, and `WEBGL_lose_context`; run long-duration Wave 1–10 memory soak + final desktop (AI Studio browser), mobile emulation (external Chrome), and **physical Android** hardware verification.
- **Definition of Done & Release Evidence:**
  1. `tsc --noEmit` (with `strictNullChecks` & `noUnusedLocals`), `Rules A, A2, B–F`, full `vitest run` (`0` skips), `vite build` + chunk budgets, and expanded Playwright E2E all pass.
  2. Headless Node `SimulationWorld` replay passes `30` vs `60` vs `120 FPS` determinism across recorded F4 diagnostic dumps.
  3. Chrome DevTools before/after comparison confirms lower GC churn and ~2–3× lower enemy draw calls; React Profiler confirms `0` drag re-renders; physical Android multitouch + safe areas + WebAudio unlock observed cleanly.

---

## 17. Future-Feature Stress-Test Matrix (Verified Against Target Architecture)

| Scenario | Modules Unchanged (`0` Edits) | Localized Change Points (`1–3` Places) | Structural Enabler |
|---|---|---|---|
| **+20 Weapons** | `SimulationWorld`, `GameEngine`, `WeaponSystem`, `AudioManager`, `WeaponSilhouette` shell | `src/data/weapons/*` (`WeaponArchetype`), custom `ReloadStrategy` / `MeshBuilder` recipe only if brand-new mechanic | Open branded `WeaponId`, capability registries, `WeaponMeshBuilder` |
| **+10 Enemy Archetypes** | `SimulationWorld`, `EnemyManager` core FSM, `SquadTacticsCoordinator` core, `EnemyRigPool` | `src/data/enemies/*` (`EnemyArchetypeConfig`), optional `IAbilityPolicy` handler, rig attachment recipe | Stateless `EnemyAiFsm` + `IAbilityPolicy[]` + `EnemyRigBuilder` recipe |
| **New Mission Type / Objective** | `GameEngine`, `SimulationWorld`, `WorldChunkManager`, `HudSnapshotPublisher` | `MissionPackRegistry` (`src/data/campaign/`), `ObjectiveEvaluator` rule, map builder module | Capability packs replacing `missionId === 1/3/5` switches |
| **New Vehicle Family** | `SimulationWorld`, `WeaponSystem`, `BallisticSolver`, `CollisionWorld` | `VehicleDescriptor` (`src/data/`), `IVehiclePhysicsPolicy`, `VehicleRigBuilder` recipe | Compositional `stepRangedCombatantCycle` + handling policy |
| **New Squad Tactics** | `GameEngine`, `WeaponSystem`, `EnemyManager`, `MobileTouchControls` | `SquadIntentRouter`, `SquadTacticalPlanner` utility evaluator, `SquadCommandHud` option | Unified `BipedLocomotionState` + intent descriptors |
| **New World Destruction / Interactables** | `GameEngine`, `CollisionWorld` facade, `AudioManager`, `VFXPool` | Interactable behavior emitting `SimEventBuffer` cues + `WorldBuildOutput` spawn spec | `IColliderRegistry` + `WorldBuildOutput` PODs |
| **New Sound & VFX Behaviors** | `SimulationWorld`, `WeaponSystem`, `PlayerController` | `AudioPresenter` / `WorldScenePresenter` handler + new `SimEvent` variant | Strict simulation/presentation split (`SimEventBuffer`) |
| **Replay & Deterministic Capture** | Physics, Enemies, Weapons, Vehicles, Missions | `InputCommandLog` header + `ReplayRunner` harness in Vitest | Single `SimulationClock`, child `SimulationRng`, fixed-step AI, nav replay barrier |
| **New Input Device (Gamepad/HOTAS)** | `SimulationWorld`, `PlayerController`, `WeaponSystem`, UI | Single `IInputDeviceSource` pushing normalized values into `InputActionRouter` -> `PlayerInputFrame` | Decoupled `PlayerInputFrame` & `InputContextStack` |
| **Multi-Phase Boss & Optional Community JSON Packs** | Engine core, Physics, Rendering, HUD, SaveManager | Boss `IAbilityPolicy[]` (upgradeable to stateless micro-BT if >10 phases); `ContentPackSchema` loader (**no JS `eval`**) | Bounded Zod content packs + `saveMigrationPipeline` unknown-ID quarantine |

---

### Explicit Deferred & Unresolved Risks
- **Deferred Beyond Pre-Release:** Multi-package NPM monorepo (`@vanguard/sim-core`) and GOAP/Behavior-Tree compiler (neither pays off for single-process delivery before multiplayer/mod-SDK).
- **Unresolved Evidence Risks Requiring Phase 0/6 Measurement:** Exact mobile low-RAM WebGL ceiling when mounting `ArmoryWeaponStage3D` alongside `GameEngine`; net `WorkerBridge` serialization vs main-thread A* speedup on `<=40` agents; live GC/CPU baseline ms across Wave 10 storm weather.
