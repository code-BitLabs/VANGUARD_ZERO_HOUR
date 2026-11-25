# VANGUARD: ZERO HOUR — Pre-Release Codebase Architecture & Engineering Audit

> [!NOTE]
> **ARCHIVED AUDIT REPORT (2026-11-25):** This comprehensive codebase audit records the pre-modernization state of `VANGUARD: ZERO HOUR` as of commit `c83d5e0`. It serves as historical evidence and baseline analysis for the modernization roadmap. For current architecture documentation, refer to [`docs/architecture.md`](./docs/architecture.md) and [`ARCHITECTURE_MODERNIZATION_ROADMAP.md`](./ARCHITECTURE_MODERNIZATION_ROADMAP.md).

**Audit Date:** 2026-11-25  
**Repository:** `/home/tanzim/project/game/VANGUARD_ZERO_HOUR` (`main @ c83d5e0` + uncommitted Batches 0–4 working tree)  
**Method:** Independent multi-specialist read-only investigation across 6 bounded domains (Engine/Runtime, Clean Code/OOP/23 GoF Patterns, React 19/Zustand 5, DOD/GPU/Physics/World, Persistence/Security/Reliability/Tests, Agent Context/Restructuring), cross-checked against static TypeScript/Rolldown AST complexity & dependency sweeps (`282` source files, `116,822` LOC), refreshed `codebase-memory-mcp` graph (`4,251` nodes, `17,054` edges), and direct `tsc --noEmit` / `vitest run` / `vite build` verification.  
**Normative References Applied:** `~/.gemini/engineering/ENGINEERING_STANDARD.md`, `DESIGN.md`, `/home/tanzim/Downloads/x/ai_generated_code_failure_catalogue_expanded.md`, `/home/tanzim/Downloads/x/ai_generated_code_solutions_and_engineering_standards.md` (§2.3 & §7 pattern selection rules), Refactoring.Guru smells & pattern catalogs, and React 19 official state/effect guidance. *(Note: No separate standalone "GoF Master Rules" file exists on disk; the workspace uses the canonical pattern selection rules in `ENGINEERING_STANDARD.md` §4.3, `AI_CODE_ENGINEERING_RULES.md` F02, and `ai_generated_code_solutions_and_engineering_standards.md` §2.3/§7.)*

---

## 1. Executive Summary & Overall Architecture Diagnosis

`VANGUARD: ZERO HOUR` is a React 19 + TypeScript + Three.js (`0.187.0`) browser-first 3D tactical squad FPS with 5 operations, Solo vs. 3-operator AI Fireteam modes, destructible cover, drivable/hostile vehicles, boss aircraft, off-thread A*/PBR/audio Web Workers, and an `18 Hz` React HUD overlay.

Previous pre-release modernization work (`Batches 0–4`) delivered **real localized gains**—unifying `src/engine/physics/*` into `src/physics/`, deleting `src/utils/`, adding `SettingsDraftBuffer`, adding `saveMigrationPipeline` + serialized IndexedDB writes, slimming `progressionStore.ts` (`274` LOC) via pure campaign/armory services, breaking static import cycles (`Rule B = 0`), and fixing live bugs (`AttachmentBenchPanel` unlock prefixing, player wheel spin vs. AI reversal check in `VehicleManager`).

However, **re-auditing the actual working tree reveals a severe structural gap between reported completion and runtime reality**:

1. **Batch 4 Runtime Decoupling Is Largely Parallel Dead Code; `GameEngine.ts` Grew to `3,500` LOC (`85` Imports):** `SimulationSession` (`342` LOC), `PresentationCueBuffer` (`263` LOC), `ScenePresentationAdapter` (`51` LOC), `UiTelemetryAdapter` (`54` LOC), `MissionSessionCoordinator` (`47` LOC), and `EncounterCoordinator` (`69` LOC) are **never executed by `GameEngine.ts`**. Worse, `SimulationSession` still constructs `THREE.Scene`/`AudioManager`/`VFXPool`, calls `new SimulationClock(0, 1 / 60)` with inverted arguments (`fixedDt = 0`), hardcodes `inVehicle = false`, skips `ExplosiveManager`/`MissionDirector`/`FriendlySquadManager`, and runs `vehicles.update` before `collectFrameTargets()` (testing stale targets). Meanwhile, `GameEngine.ts` expanded (`3,357 -> 3,500` LOC) across 8 distinct responsibilities.
2. **Fitness Gate `Rule A = 0` Masks Remaining Coupling & Global Shims:** `architectureFitness.test.ts` collapses `schemas/data/config/navigation` into a single `'leaf'` tier (hiding `save.schema.ts -> src/data/*`), omits `engine -> stores` (7 `src/engine/` files still import Zustand stores) and `stores -> gameplay` (`progressionStore -> src/gameplay/*`), and only achieved `0` upward `gameplay -> stores` edges via **4 global static mutable fields** (`WeaponSystem.defaultProgressionPort`, `CombatFeedbackDirector.defaultSettingsQuery/defaultOnHitTrigger`, `TacticalGuidanceSystem.defaultDismissalQuery`) wired in `src/tests/setup.ts`.
3. **High-Impact Functional, Timing & React Churn Bugs Remain Live:**
   - `HudSnapshotPublisher` invokes `missionDirector.evaluateWaveProgression()` at `18 Hz`, triggering a hidden mutation (`antiStallReinforcementCooldownSec = 8.0`) that suppresses reinforcement spawns on `substeps === 0` high-refresh frames.
   - `GameEngine.onRender` calls `player.applyLookInput()` at display Hz, stealing mouse/touch deltas from `fixedStep` and starving `VehicleManager`'s `hasPendingLookDelta()`.
   - `GameEngine.music` getter allocates a new `MusicCommandPort` object on every read, forcing `MusicPlayerPanel` to tear down/recreate its `500 ms` `setInterval` and subscriptions every `500 ms`.
   - `FirstPersonAnimationGraph.ts:276` locks in `'WEAPON_SWITCH'` after weapon equip completes (`equipProgress01 === 1.0 > 0.05`).
   - `MobileTouchControls.tsx` (`1,934` LOC) still runs `60–120 Hz` stick/wheel `useState` updates, takes the full `s.hud` bag prop, and mutates `uiStore` inside a `useState` updater; `SettingsPanel.tsx` (`1,857` LOC) still runs `6x structuredClone` per render; `MobileHudEditorModal.tsx` still pushes `settingsStore` + `GameEngine.input` updates on every `pointermove`.
4. **Save Compatibility & WebGL Context Recovery Have Unpatched Failure Paths:** `saveMigrationPipeline` still wipes the entire save on unknown `activeMissionLoadout`, `loadoutPresets`, `savedWeaponBuilds`, `campaignLedger`, or `squadRoster` IDs; `GameLoop.pollSync()` lacks a `gl.isContextLost()` guard and `try/catch`; `visibilitychange`/`pageshow` leaves audio permanently suspended if tabbed out from paused/menu screens.
5. **Split-Brain Folders & High Agent Context Cost:** Half-executed batches left `src/gameplay/` (24 flat root files + 9 uneven subdirs), `src/engine/` (19 flat root files + 3 partial subdirs), `src/world/` (`MapBuilderShared.ts` 975 LOC), `src/ui/` (four 1-file directories + monoliths), and `src/tests/` (57 flat files) with no root `AGENTS.md`, `README.md`, or ADRs.

---

## 2. Verified Repository Baseline & Batch Reality Check

### 2.1 Exact Source Inventory & Verification Checks (Run `2026-11-25`)
Static Rolldown/TS inventory across `src/` (excluding `.d.ts`):
- **Total `src/`:** `282` files, `116,822` LOC (`non-test`: `225` files, `94,483` LOC; `src/tests/`: `57` files including harnesses/setup, `22,339` LOC).
- **By Top-Level Domain (non-test `src/`):**
  - `gameplay/`: `62` files (`31,759` LOC) · `ui/`: `42` files (`19,513` LOC) · `engine/`: `24` files (`10,119` LOC) · `world/`: `23` files (`8,302` LOC) · `physics/`: `12` files (`5,104` LOC) · `audio/`: `6` files (`3,123` LOC) · `data/`: `8` files (`2,921` LOC) · `schemas/`: `13` files (`2,876` LOC) · `workers/`: `5` files (`2,594` LOC) · `effects/`: `4` files (`2,530` LOC) · `stores/`: `6` files (`1,563` LOC) · `core/`: `8` files (`1,518` LOC) · `assets/`: `1` TS file (`891` LOC) + WebPs · `storage/`: `6` files (`847` LOC) · `App.tsx`: `552` LOC · `navigation/`: `2` files (`212` LOC) · `config/`: `1` file (`53` LOC) · `main.tsx`: `6` LOC.
- **Live Verification Baseline Executed Without Modifying Files:**
  - `bun run lint` (`tsc --noEmit`): **PASS** (`0` errors; note `tsconfig.json` has `"strict"` / `strictNullChecks` / `noUnusedLocals` disabled).
  - `bun run test` (`vitest run`): **PASS** — `52/52` test files (`389/389` tests) in `43.25s`; `jsdom` environment created `19` times (`9.39s`, `36%` of tracked time).
  - `bun run build` (`vite build`, Rolldown/Vite `8.3.8`): **PASS** in `1.06s`; notable chunks: `GameEngine` `867.13 kB` (`247.76 kB` gzip), `vendor-three` `812.22 kB`, `vendor-react-ui` `352.27 kB`, `index` `203.53 kB`, `CampaignScreen` `101.84 kB`, `SettingsPanel` `79.39 kB`, `GameHUD` `72.91 kB`, `CombatDebugOverlay` `62.62 kB`, `MobileTouchControls` `44.33 kB`.
  - `playwright.config.ts` + `e2e/responsive-and-gameplay.spec.ts` (`4` test blocks / `8` cases under SwiftShader): **Not executed** in this pass.

### 2.2 Honest Audit of Previously Claimed Batches (`Batches 0–4`)

| Claimed Work | Actual Verification Status in Working Tree | Source Evidence |
|---|---|---|
| **Batch 0 fixes** (`AttachmentBenchPanel` unlock check, `VehicleManager` wheel check, dead `unitToIndex` delete, `uiStore` shallow sub, `probeEl` cleanup) | **4/5 Verified; 1 Sign Bug Found** — `AttachmentBenchPanel:255` fixed; `unitToIndex` removed; `GameEngine:808` uses shallow check; **however**, `VehicleManager.ts:861` spins player wheels `+=` while `1255` spins AI wheels `-=`, and `useViewportMode` still mutates `probeEl` lazily in DOM. | `AttachmentBenchPanel.tsx:255`, `VehicleManager.ts:861,1255` |
| **Batch 1 test setup & cycle breaking** | **Verified (`Rule B = 0` static cycles)** — `RigTypes.ts`, `EnemyTypes.ts`, `setup.ts`, `architectureFitness.test.ts`, Node/jsdom split in `vitest.config.ts`. However, `setup.ts:46-66` introduced global `static default*` store hooks, and 3 `JSDOM_TS_FILES` need 0–1 DOM nodes. | `src/tests/architectureFitness.test.ts`, `src/tests/setup.ts:46-66` |
| **Batch 2 physics merge, sealing & shared helpers** | **Partially Complete** — `src/engine/physics/*` merged cleanly into `src/physics/`; `src/utils/` deleted; `rayMath.ts` adopted in 2/3 files (`CollisionSystem` skipped); `ScopedVisualPalette` used in 2/4 rig builders (`AirRigBuilder`, `FriendlyOperatorRigBuilder` skipped); `CollisionWorld` still exposes public `.physicsWorld` & `.spatialHash` (`63-69`) and allocates in `resolveVehicleMovement` (`388-398`); `getOrCreateSharedCharredMaterial` (`materialUtils.ts:56`) has **0 callers** (`DestructionSystem` & `VehicleManager` duplicate private `charredMaterial`). | `CollisionWorld.ts:63-69,388-398`, `CollisionSystem.ts:236`, `materialUtils.ts:56` |
| **Batch 3 clock/RNG, save migrations & context-loss hardening** | **Partially Complete** — `SimulationClock`, `SimulationRng`, `SettingsDraftBuffer`, `SaveManager.idbQueue`, `saveMigrationPipeline`, `AssetManager.registerBaseGpuTriple` disposal, and `ArmoryWeaponStage3D` listeners landed; **however**, `Audio/Scene/GameEngine` still contain `CLOCK`/PRNG splits, `saveMigrationPipeline` misses 6 schema fields, `SettingsDraftBuffer` races `audioSettingsStore`, `GameLoop.pollSync()` & `Visibility` pause/audio still fail on edge cases, and `WorkerBridge` timeouts/requests miss recovery & validation. | `GameEngine.ts:959,1324`, `saveMigrationPipeline.ts:145-235`, `GameLoop.ts:122-140` |
| **Batch 4 headless `SimulationSession`, adapters & `GameEngine` diet** | **Failed Architectural Convergence (Stores Done, Runtime Unwired)** — `progressionStore.ts` genuinely slimmed (`274` LOC) via 3 pure domain services, and `GameCommandPort` wired `EngineHostProvider`. **However**, `GameEngine.ts` grew (`3,357 -> 3,500` LOC), `SimulationSession`, `PresentationCueBuffer`, `ScenePresentationAdapter`, `UiTelemetryAdapter`, `MissionSessionCoordinator`, and `EncounterCoordinator` sit disconnected on the shelf with internal bugs (`fixedDt = 0`, stale targets, Three.js coupling). | `GameEngine.ts:1-3500`, `SimulationSession.ts:97,239-308`, `ScenePresentationAdapter.ts:17` |

---

## 3. Runtime Architecture & Actual Boot / Data / Control Flows

```mermaid
flowchart TB
    Main["src/main.tsx"] --> App["src/App.tsx (551 LOC, 15 store subs, engineRef render reads)"]
    App -->|"Lazy Ensure + EngineHostProvider"| GE["src/engine/GameEngine.ts (3,500 LOC, 85 imports — LIVE ENGINE)"]
    GE -->|"60Hz fixedStep + rawDt scheduleAI"| Loop["GameLoop.ts (WebGL2 fenceSync + unguarded pollSync)"]
    GE -->|"Unused by GameEngine (Replay tests only)"| DeadSim["DEAD-END SIDE PATH: SimulationSession -> PresentationCueBuffer -> Scene/Ui Adapters"]
    Loop -->|"fixedStep direct calls"| Gameplay["src/gameplay/* (Still coupled to THREE/AudioManager/VFXPool)"]
    Loop -->|"onFixedStep: 60Hz setDownedState, triggerHit"| Stores["src/stores/* (6 Zustand 5 stores)"]
    Loop -->|"18Hz HudSnapshotPublisher (mutates MissionDirector cooldown!)"| Stores
    Loop -->|"onRender: steals look delta from fixedStep!"| GE
    App -->|"Bypass GameCommandPort for 15+ methods"| GE
    App -->|"music getter allocates new obj each access"| Music["MusicPlayerPanel -> AudioPresentationAdapter.createMusicCommandPort()"]
    Stores -->|"Direct domain calls"| CampaignSvc["gameplay/campaign/* & ArmoryService"]
    Stores -->|"180ms DraftBuffer vs immediate audio store race"| Storage["SaveManager (STAGING/BACKUP/SAVE + IDB queue)"]
```

### Actual Runtime Cadence & Control Anomalies
1. **Boot & Lazy Load (`src/App.tsx:65-330`):** Renders `TitleScreen` eagerly, schedules `import('@/src/engine/GameEngine')` via `requestIdleCallback(600)` or screen change, wraps children in `<EngineHostProvider engine={activeEngine}>`, yet reads `engineRef.current` directly during render (`372,380,381,424,443,463`) and exposes 15+ `GameEngine` methods bypassing `GameCommandPort`.
2. **Tick Execution (`src/engine/GameLoop.ts:193-251`):**
   - `sampleInput()` -> `fixedStep(1/60)` (up to `4` substeps) -> `scheduleAI(rawDt)` (runs on **variable display `dt`**, non-deterministic between `30` and `120+ FPS`) -> `updateAnimationAndVfx(rawDt)` -> `updateAudio(rawDt)` -> `publishUiSnapshot()` (`18 Hz`) -> `render()`.
   - When high-refresh displays render a frame with `substeps === 0`, `publishUiSnapshot()` trips `MissionDirector.antiStallReinforcementCooldownSec` (`HudSnapshotPublisher.ts:442`) and `onRender()` drains mouse/touch look deltas (`GameEngine.ts:3146-3148`) before the next `fixedStep`.

---

## 4. Dependency Graph, Cycles, Boundaries & Ownership

- **Static Cycles (`Rule B`):** **0 SCCs** verified across both value and `import type` edges (`EnemyTypes.ts` and `RigTypes.ts` cleanly broke prior cycles). Intra-class recursion remains in `MusicPlayerController.play -> ... -> play` (`line 259`).
- **Remaining Cross-Layer Boundary Defects Masked by `Rule A`:**
  1. **`schemas -> data` (`src/schemas/save.schema.ts:2-3`):** Imports `DEFAULT_ROLE_LOADOUT_PRESETS` and `createDefaultCoreRoster` from `src/data/*`. Hidden because `architectureFitness.test.ts:76-78` merges `schemas` and `data` into `'leaf'`.
  2. **`engine -> stores` (`7` files):** `GameEngine.ts:80-85` (all 6 stores), `HudSnapshotPublisher.ts:14-18` (5 stores), `DebugTelemetryPublisher.ts:20-21`, `MissionLifecycleLoader.ts:11-12`, `GraphicsAdaptiveCoordinator.ts:6-7`, `UiTelemetryAdapter.ts:2-3`, `PerformanceMonitor.ts:3`. Unchecked by `Rule A` (`architectureFitness.test.ts:157`).
  3. **`stores -> gameplay` (`progressionStore.ts:6-11`):** Imports `CampaignProgressionService`, `ArmoryService`, `LoadoutValidationService`, `CampaignEventLedger` out of `src/gameplay/` (which coexists with `THREE`-coupled combat classes), and `gameSessionStore.ts` imports schema/types (`WeaponId`, `SquadHudSummary`).
  4. **`world -> physics/effects/materials` vs `WorldBuildOutput`:** `world/` no longer imports `gameplay/` or `workers/` (`Rule A` enforces `138-154`), **but** `MapBuilderShared.ts` (`975` LOC) still leaks `CollisionWorld`/`SpatialHash` and Three.js `BoxGeometry`/runtime `SupplyCrate` construction directly rather than emitting pure POD specs, and `WorldPropsAndLandmarks.ts:1-6` couples directly to `DestructionSystem` + `LightingRig`.
  5. **Ambient Static Service Locators (`4` global fields):** `WeaponSystem.defaultProgressionPort` (`WeaponSystem.ts:90`), `CombatFeedbackDirector.defaultSettingsQuery/defaultOnHitTrigger` (`CombatFeedbackDirector.ts:166-167`), and `TacticalGuidanceSystem.defaultDismissalQuery` (`TacticalGuidanceSystem.ts:169`) allow Vitest (`setup.ts:46-66`) to inject Zustand stores silently into `src/gameplay/` behind `Rule A`'s back.
  6. **Leaky Facade Internals (`CollisionWorld.ts:63-69`):** Exposes public `physicsWorld` and `spatialHash` getters directly consumed by `GameEngine.ts:1173,1179,2646,2909`.

---

## 5. God Objects, Mega-Components & Cohesive Large Modules

Applying `ENGINEERING_STANDARD.md` §5.1 strictly: **line count alone is a review trigger; God classification requires proven accumulation of unrelated responsibilities, reasons to change, or complexity.**

| File | LOC | Classification | Quantitative Evidence (`imports` / `mutable` / `max CC` / mixed responsibilities) |
|---|---:|---|---|
| `src/engine/GameEngine.ts` | 3,501 | **God Class (Critical)** | `85` imports, `41` mutable fields, `19` public members; max fn `onFixedStep` (~300 JS lines, CC `72`), `populateEntitiesAndPlayerStep` (230 JS lines, CC `64`), `issueSquadCommand` (CC `35`). Mixes **8** independent lifecycles/responsibilities. |
| `src/gameplay/EnemyManager.ts` | 2,132 | **God Class + God Function (High)** | `30` imports, `15` mutable fields; `stepEnemyAI` (`1030-1877`, **847 TS LOC, CC `287`** — highest complexity function in repo), `update` (CC `52`). Mixes perception, 9-state FSM, drone spawning, cargo-lift riding, steering, firing, and 3D bone animation. |
| `src/ui/hud/MobileTouchControls.tsx` | 1,935 | **Mega-Component (High)** | Single `1,695` JS-LOC memoized component (`CC 83`), `26` hooks (`11 useState`, `9 useEffect`, `24 useRef`, `14 useCallback`, `4` store subs). Mixes global touch fallbacks, gesture physics, vehicle driving, and tactical drawer JSX. |
| `src/ui/components/SettingsPanel.tsx` | 1,858 | **Mega-Component (High)** | Single `1,635` JS-LOC component (`CC 32`), `19` store hooks, `8` useState, `6x structuredClone` per render. Mixes all 8 settings tabs, dirty diffing, keybind modal, and GPU re-probe. |
| `src/gameplay/PlayerController.ts` | 1,711 | **God Controller (Medium-High)** | `92` mutable fields, `34` public members; `update` (`CC 92`), `getPhysicsInspectorRow` (`CC 20`), `stepVault`, `stepLadderClimb`. Mixes capsule/vault/ladder/slide locomotion, recoil springs, health/armor/regen, acoustics, camera sync, and debug rows. |
| `src/gameplay/WeaponSystem.ts` | 1,674 | **God System (Medium-High)** | `23` imports, `55` mutable fields, `13` public members; `update` (12 params, `CC 81`), `updateViewModelTransform` (323 TS LOC, `CC 68`), `fireShot` (`CC 55`). Mixes progression/ammo rules, hitscan math, lock-on FSM, and 3D viewmodel/IK animation. |
| `src/gameplay/squad/FriendlySquadManager.ts` | 1,496 | **God Manager (Medium-High)** | `update` (`647-1130`, 483 TS LOC, `CC 107`). Mixes tactical planning, formation math, bleedout/revive, vehicle boarding, lift riding, biped physics, firing, rig animation, and HUD string formatting. |
| `src/gameplay/VehicleManager.ts` | 1,444 | **Multi-Domain Manager (Medium)** | `25` imports; `update` (`791-1260`, 469 TS LOC, 10 params, `CC 86`). Mixes player driving physics, convoy AI, 5-ray turret LOS, camera rig sync, seat proxy views, and charred meshes. |
| `src/gameplay/ExplosiveManager.ts` | 1,211 | **Complex Coupled Manager (Medium)** | `16` imports, `28` mutable fields; `resolveExplosion` (`871-1209`, 338 LOC, 9 params, `CC 52`), `update` (11 params, `CC 29`). Imports 5 sibling managers. |
| `src/gameplay/AirCombatManager.ts` | 1,155 | **Complex Manager (Medium)** | `21` imports; `update` (`CC 87`), `stepAircraftKinematics` (`CC 47`). Mixes gunship/boss state machines, hover kinematics, 5-ray LOS, and hitscan/telemetry. |
| `src/ui/components/MobileHudEditorModal.tsx` | 1,099 | **Mixed Preview + Mutator (Medium)** | Combines `MobileControlLayoutPreview` + portrait gate + toolbar + drag mutators calling `settingsStore` at 60–120 Hz on `pointermove`. |
| `src/gameplay/MissionDirector.ts` | 1,039 | **Domain + UI Presentation Leak (Medium)** | `19` mutable fields; embeds DOM key prompts (`'[LMB]'`, `'[7] RPG-7V'`, `'[E]'`), mutates cooldown inside query `evaluateWaveProgression`, and allocates status arrays. |
| `src/world/MapBuilderShared.ts` | 976 | **`*Shared` Anti-Pattern Catch-All (Medium)** | `17` imports; `createWorldShell` (446 JS LOC), `populateCommonWorldAndFinalize` (258 JS LOC). Mixes shell geometry, decals/crates, nav portals, and material stripping. |
| `src/ui/screens/campaign/StepConfigureOperation.tsx` | 834 | **Mixed Wizard + Preset Domain (Medium)** | `16` imports, `CC 30`; mixes roster healing/recovery logic, presets, solo prep, and 4 weapon/equipment slots while subscribing to whole `save`. |
| `src/ui/screens/Overlays.tsx` | 656 | **Multi-Screen Barrel (Medium)** | Packs 3 unrelated screens (`LoadingOverlay`, `PauseOverlay`, `554`-JS-LOC `DebriefScreen` `CC 57`). |
| `src/App.tsx` | 552 | **Mixed Root Shell (Medium)** | `15` store subs, `8` `useEffect`s, `10` engine wrappers, inline Portrait Gate dialog, and render-time `engineRef` reads. |
| `src/ui/hud/HudSlices.tsx` | 2,097 | **Mostly Cohesive Barrel (*Not* God Object)** | 22 small/medium `React.memo` HUD components; only `HudObjectivesCard` (285 LOC) & `HudReticleAndCombatOverlays` need internal cleanup, plus file-level split by HUD region. |
| `src/ui/debug/CombatDebugTabs.tsx` | 1,375 | **Cohesive Barrel (Exempt)** | 14 pure `React.memo` F4 inspector tabs with zero store hooks. |
| `src/world/VerticalStructuresBuilder.ts` / `WorldPropsAndLandmarks.ts` | 1,892 / 1,347 | **Cohesive Geometry Factories (Long Fns)** | Domain-cohesive builders, though long functions (`buildSwitchbackStaircase` 14 params, `buildEnterableBuildingMesh` 16 params, `buildMissionEnvironmentalStorytelling` 299 JS LOC) warrant options structs. |
| `src/workers/navigationCore.ts` | 1,348 | **Cohesive DOD Solver (Exempt)** | Pure TypedArray A*/portal solver (`runLocalAStar` CC `41`, `computeNextWaypoint3D` 10 params CC `30` are candidates for helper extraction only). |

---

## 6. Refactoring.Guru Code-Smell Investigation

1. **Bloaters:** Monolithic classes/functions above; **Long Parameter Lists** (`buildEnterableBuildingMesh` 16 args, `CollisionSystem.probeVaultObstacle` 15, `sweptCast` / `intersectRayAxisAlignedSlabs` / `buildSwitchbackStaircase` 14, `WeaponSystem.update` 12, `ExplosiveManager.update` / `stepEnemyLocomotion` / `SquadTacticsCoordinator.writeOrder` 11, `VehicleManager.update` 10); **19-field Perception/Weapon Data Clump** copy-pasted across `EnemyTypes.ts:41-60`, `VehicleManager.ts:78-100`, `AirCombatManager.ts:83-103`; **Primitive Obsession** (`parseInt(u.id.split('_')[1])` encoding parity in `EnemyLocomotionSolver.ts:234`, `missionId` numbers `1..5` + `.max(5)`, raw string scope keys, `tag === 'building_wall'`); **Large Optional Bags** (`EnemyUnit` 116 fields, `VehicleEntity` 75 fields, `InPlaceCheckpointResetContext` 26 fields, `CombatDamageDependencies` 27 fields).
2. **Object-Orientation Abusers:** **Switch / Type-Code Chains** across weapon IDs (`WeaponViewModels.ts:350-664`, `WeaponSilhouette.tsx:19-115`, `WeaponSystem.ts:1484-1526`), enemy archetypes (`SquadTacticsCoordinator.ts:268-364`, `EnemyRigBuilder.ts:152-259`), and vehicles (`VehicleManager.ts`, `VehicleRigBuilder.ts`); **Temporary / Mode-Only Fields** (player driving vs hostile AI turret fields merged into `VehicleEntity`, boss-only fields in `AirUnit`, optional delayed fields mutating `EnemyUnit` hidden class); **Refused Bequest / Contract Drift** (7 managers fail `IResettable` contract symmetry; `FriendlyOperatorRuntime extends EnemyLocomotionUnit` breaks parity assumption for `reserve_assault_1` IDs).
3. **Change Preventers:** **Shotgun Surgery & Divergent Change** — adding **1 Weapon** touches **9–12 files** (up to 12 with new ammo/attachments), **1 Enemy Archetype** touches **8–11 files**, **1 Mission / ObjectiveType** touches **6 / 8 files**, **1 Vehicle** touches **5–6 files**, and **1 Squad Tactic** touches **7–8 files**.
4. **Dispensables:** **Dead Batch 4 Wrappers** (`SimulationSession`, `ScenePresentationAdapter`, `UiTelemetryAdapter`, `MissionSessionCoordinator`, `EncounterCoordinator` unwired from `GameEngine.ts`); **Duplicate Code** (3× identical 6-step ranged AI loop across `EnemyManager`/`VehicleManager`/`AirCombatManager`, 2× reload initiation in `WeaponSystem`, `MapBuilderShared` / `MissionLifecycleLoader` sync vs async duplication, `CollisionSystem` duplicating `rayMath.ts`, `DestructionSystem`/`VehicleManager` duplicating `getOrCreateSharedCharredMaterial`, 4× `_blipPool` scratch builders, `getDestroyedTargetIds`/`getNeutralizedTargetIds` aliases, `AttachmentBenchPanel` vs `AttachmentWorkbenchDrawer` attachment key check); **Over-Abstraction Ceremony** (`SquadIntentRouter` labeled Command pattern without Command objects, `SQUAD_ARCHETYPE_FLYWEIGHTS` partial flyweights); **Dead Branches** (`CombatDamageResolver.ts:215` identical ternary, `MissionDirector.ts:522` `void stagePrefix`, `SquadFormationSolver.ts:36` unread `isBoundingAdvance`).
5. **Couplers:** **Feature Envy / Inappropriate Intimacy** (`WeaponSystem` directly decrementing `player.grenades--`, inspecting 7 player flags, animating `rig.magazine`/`slideOrBolt`; `ExplosiveManager` taking 5 sibling managers and mutating `player.velocity`; `VehicleManager` overwriting `player.position/pitch`; `EnemyManager` polling `CargoLiftManager` & `WorkerBridge`; `CombatDamageResolver` hardcoding `MissionDirector` points and reading `unit.lastHitKind` side channels); **Message Chains & Exposed Internals** (`CollisionWorld.spatialHash` called directly by `GameEngine.ts:1173`); **Global Mutable State** (`4` `static default*` store hooks in gameplay classes + `AudioPresentationAdapter` unused cue drain).

---

## 7. AI-Generated-Code Failure Analysis (Taxonomy Mapping)

Grounded strictly in verified workspace evidence (excluding catalogue items not confirmed in VANGUARD):

| Catalogue ID & Mode | Category | Confirmed VANGUARD Evidence & Root Consequence |
|---|---|---|
| **#3–11, #186–190** God Objects, SRP/ISP/DIP/OCP/Cycles, Shotgun Surgery, Data Clumps | Architecture / Design Violation | `GameEngine` (`3,500` LOC, 8 responsibilities), `EnemyManager` (`847`-LOC `stepEnemyAI`), `MobileTouchControls` (`1,934` LOC), `SettingsPanel` (`1,857` LOC); 9–12 file weapon OCP; `stores`/`schemas` upward edges (`Rule A` blind spots). |
| **#274 & #282** Partial Implementation Presented as Completion / Complexity Transfer | Execution / Architectural Risk | **Primary Batch 4 Diagnosis:** `SimulationSession`, `PresentationCueBuffer`, `ScenePresentationAdapter`, `UiTelemetryAdapter`, `MissionSessionCoordinator` were created + unit-tested (`batch4SimulationAndAdapters.test.ts`), while `GameEngine.ts` kept its entire legacy `3,500`-LOC execution path untouched and grew by `+143` LOC. |
| **#18 & #200** Shared Mutable Global State / Ambient Context Contamination | Design Violation / Reliability | `WeaponSystem.defaultProgressionPort`, `CombatFeedbackDirector.defaultSettingsQuery/defaultOnHitTrigger`, `TacticalGuidanceSystem.defaultDismissalQuery` bind Zustand stores inside Vitest `setup.ts:46-66` while remaining `undefined` in headless `SimulationSession`. |
| **#191 & #192** Temporal Coupling & Hidden Control Flow / Action-at-a-Distance | Functional Defect | `SimulationSession:244-274` tests vehicle turret hits before `collectFrameTargets()` and reads `weapons.isAds` before `weapons.update()`; `HudSnapshotPublisher:442` trips `MissionDirector` 8s reinforcement cooldown inside an 18 Hz UI read; `GameEngine.onRender:3146` steals look deltas from `fixedStep`; `ExplosiveManager:1137` re-enters `resolveExplosion` mid-destruction iteration. |
| **#15, #21–32** Under-Abstraction, Over-Abstraction & Pattern Misuse | Smell / Design Violation | `FirstPersonAnimationGraph:276` locks state to `'WEAPON_SWITCH'` after equip finishes; 3× copy-pasted AI burst-fire loop across ground/vehicle/air; unused `Scene/Ui` wrappers beside unextracted monoliths. |
| **#33–43, #52–56** React Mega-Components, Prop/Boolean Explosion, Derived State, Stale Closures, Sync Storage | Frontend Defect / Perf | `MobileTouchControls` (`1,934` LOC, 60–120 Hz state, impure `uiStore` mutation in `setState`), `HudTopRightCluster` (9 booleans), `GameEngine.music` allocating new object per access causing `500 ms` `MusicPlayerPanel` teardown loop, `SettingsPanel` `6× structuredClone`/render, `MobileHudEditorModal` `pointermove` -> `settingsStore` -> `GameEngine.input` churn. |
| **#70, #80, #233, #244, #248** Exception Swallowing, Migration/Enum Evolution Failures, Cancellation Races, Clock Split | Reliability / Data Integrity | `SaveManager`/`SettingsManager` silent catches (`70+` empty catches repo-wide, `15` in `AudioManager`, `14` in `MobileTouchControls`, `12` in `MobileHudEditorModal`); `saveMigrationPipeline` wiping profiles on unknown loadout/build/roster/ledger IDs; `GameEngine` `Date.now()`/`Math.random()` (`959,1324`) & variable-dt `scheduleAI`; `GameLoop.pollSync()` missing `isContextLost()`; `visibilitychange` audio deadlock. |
| **#252–255** Environment-Parity Failure, Weak Assertions & Suppressed Compiler Strictness | Test & Build Risk | `tsconfig.json` omits `strict`/`strictNullChecks`/`noUnusedLocals`; `Rule F` skips `src/engine/` & carves out `campaign/`; `adaptiveGraphicsAndLifecycle.test.ts:209` asserts `typeof THREE.REVISION === 'string'`; `vitest` stubs out Web Workers & runs `0` `GameEngine` integration tests. |

---

## 8. React 19 & Zustand 5 Architecture Audit

*(Guided by React's "Choosing the State Structure", "You Might Not Need an Effect", and "Sharing State Between Components".)*

1. **Mega-Components & Mixed Responsibilities (`REACT-01`):**
   - `MobileTouchControls.tsx` (`1,934` LOC, `26` hooks), `SettingsPanel.tsx` (`1,857` LOC, 8 inline tabs + keybind modal), `MobileHudEditorModal.tsx` (`1,098` LOC), `StepConfigureOperation.tsx` (`833` LOC), `AttachmentWorkbenchDrawer.tsx` (`754` LOC), `Overlays.tsx` (`655` LOC, 3 screens), `App.tsx` (`551` LOC).
   - *Verified Exemption:* `HudSlices.tsx` (`2,096` LOC, 22 memoized slices) and `CombatDebugTabs.tsx` (`1,374` LOC, 14 pure `React.memo` tabs) are cohesive barrels; splitting them improves navigation/chunking rather than fixing mixed logic (aside from `HudObjectivesCard` duplication & `HudReticleAndCombatOverlays`).
2. **Props Explosion, Bag Props & Boolean Mode Combinatorics (`REACT-02`):**
   - `HudTopRightCluster` (`HudSlices.tsx:1270-1296`): `12` props, **`9` booleans** allowing impossible combinations (`devModeActive=false` + `combatDebugOpen=true`; `combatDebugOpen=false` + `combatDebugCollapsed=true`) while redundantly subscribing to `useUIStore` (`1297-1299`).
   - `HudTopCenterStack` (`640-662`): `10` props, **`7` booleans** (`compactHud` derived from `touchControlsVisible`).
   - `GameHUD` (`GameHUD.tsx:30-60`): `12`-prop pass-through hub forwarding 8 callbacks + stale `qualityTelemetry` + `getQualityTelemetry`.
   - `MobileTouchControls` (`40-48`): accepts whole `hud: HudSnapshot` (~55 fields) from `HudTouchControlsSlot:2086`.
   - `CombatDebugTabs` (`167,385`): passes both `filter` and `deferredFilter`; `AttachmentWorkbenchDrawer` (`39-46`) mounts while `open=false` and runs 6 `useMemo`s before returning `null` (`151`).
3. **Whole-Store Subscriptions & Per-Frame React/Store Churn (`REACT-03`):**
   - **Still live whole-`s.hud` subscriptions:** `HudTouchControlsSlot` (`HudSlices:2086`), `HudTacticalOverviewSlot` (`HudSlices:1981`), `PauseOverlay` (`Overlays:128`).
   - **Selector doing layout computation:** `HudTopLeftCluster` (`HudSlices:1097-1108`) invokes `computeMobileHudLayout(...)` inside `useGameSessionStore` selector on every store tick.
   - **Whole-`save` & whole-store subscriptions:** `11` Campaign/Armory/Title/Debrief components subscribe to whole `s.save`; `SettingsPanel:133` subscribes to whole `useAudioSettingsStore((s) => s)`.
   - **60–120 Hz Render Loops & State Thrashing:**
     - `GameEngine.ts:2833-2842` pushes fresh `setDownedState` object at **60 Hz** when downed (`10 Hz` UI display precision).
     - `MobileTouchControls.tsx:331,361,392` calls `setStickOffset` / `setAutoSprintEngaged` / `setWheelSteerNorm` on every `pointermove`/`touchmove`.
     - `MobileHudEditorModal.tsx:510-520` calls `settingsStore.getState().updateInput(patch)` on every `pointermove`, triggering `GameEngine.ts:804` `input.updateSettings` per pixel.
     - **`GameEngine.music` Churn Bug (`GameEngine.ts:1502-1504` + `MusicPlayerPanel.tsx:69-87`):** Getter creates a new `MusicCommandPort` object every access, causing `MusicPlayerPanel`'s `useEffect` (`[musicHost]`) to unsubscribe/resubscribe and recreate its 500ms `setInterval` **every 500 ms**.
     - `ArmoryWeaponStage3D.tsx:362` still runs `requestAnimationFrame` at 60–120 Hz even when `reducedMotion && settled`.
4. **React 19 Purity Violations, Unnecessary Effects & Hook Smells (`REACT-04`):**
   - `MobileTouchControls.tsx:96-102,1899-1905`: calls `uiStore.setState` inside `useState` updater (unsafe in StrictMode/concurrent React 19) while duplicating `uiStore.tacticalKitOpen`.
   - `MobileSquadCommandStrip.tsx:42-43`: mutates `selectedOrderRef.current` directly during render (`react-hooks/refs` violation).
   - `App.tsx:372,380,381,424,443,463`: reads `engineRef.current` during render (returning `null`/stale `gpuReport` or `qualityTelemetry` until an unrelated render); `App.tsx:241-274` omits `viewport.isCoarsePointer` from `handleDeploy` deps; `App.tsx:100-111,226-239` runs 3 portrait `useEffect`s (2 calling `pauseMission()`) + duplicate resize listeners.
   - `SettingsPanel.tsx:158-165`: executes `6× structuredClone(...)` inside `useRef(...)` on **every render**; `673-675` wraps synchronous Zustand writes in `startSettingsTransition` (ignored by `useSyncExternalStore`).
   - Prop/store-mirroring effects in `HudPerfReadout` (`HudSlices:1213-1225`), `SettingsPanel` (`149,182-184`), `SquadCommandHud` (`89-105`), and `AttachmentWorkbenchDrawer` (`91-100`).

---

## 9. State Ownership Matrix & Impossible-State Analysis

| Domain | Current Owner | Persistence & Frequency | Current Leaks / Drift | Authoritative Target Owner |
|---|---|---|---|---|
| **1. Ephemeral Component UI** | Local `useState`/`useReducer` | None; discrete + **60 Hz touch drag** | `stickOffset`/`wheelSteerNorm` in React state; `tacticalOpen` duplicates `uiStore`; `HardwareQaModal` revision counter; `AttachmentWorkbenchDrawer` open-prop reset effect | Local state for discrete drawers only; **DOM refs (`style.transform`)** for 60–120 Hz touch drag; `key={weaponId}` mount reset; `subscribe` on QA harness |
| **2. Shared Feature UI** | `uiStore` (`screen`, drawers, debug flags, `contextLost`, `portraitBlocked`, `toast`) | Partial mirror to `settingsStore.developer`; discrete | Bidirectional module subscription cycle with `settingsStore` (`uiStore.ts:134-169,197-233`) | `uiStore` alone owns ephemeral shell/overlay flags (one-way init from persisted developer default) |
| **3. Application / Host Shell** | `App.tsx` (`engineRef` + `activeEngine` via `EngineHostContext`) | None; lifecycle-bound | Render-time `engineRef.current` reads; `App.tsx` calls 15 `GameEngine` methods outside `GameCommandPort`; `GameEngine.music` allocates per read | Stable memoized `GameCommandPort` + `MusicCommandPort` via `EngineHostContext`; `gpuReport` pushed to state on engine ready |
| **4. Simulation & Gameplay State** | `GameEngine` inline managers (unwired `SimulationSession`) | Memory (`MissionCheckpointSnapshot`); `60 Hz` + variable `scheduleAI` | `HudSnapshotPublisher:442` mutates `MissionDirector`; `GameEngine:2833` pushes `setDownedState` at 60 Hz; `onRender` drains input look; `PlayerController`/`WeaponSystem`/`EnemyManager` use overlapping booleans | `SimulationWorld` (`1/60s` fixed step including AI strides, tagged FSMs for `PlayerMotor` / `WeaponAction` / `EnemyAi` / `KeybindCapture`) |
| **5. Live UI Telemetry Read Model** | `gameSessionStore` (`hud`, `downedState`, `hitFeedback`, `killFeed`, `damageArcs`, `debrief`, `diagnostics`, `combatDebug`) | None; `10–60 Hz` | 3 whole-`hud` subs (`HudSlices:1981,2086`, `Overlays:128`); `computeMobileHudLayout` in selector; fresh sub-objects emitted 18×/sec; `vehicleHealth: 100` & `bossHealthPct: 0` sentinels | Read-only `HudSnapshotPublisher` draining UI cues 1×/frame (hitmarker) & `18 Hz` (quantized/double-buffered HUD) & `<=10 Hz` (downed timer) |
| **6. Persistent User Settings** | `settingsStore` + `audioSettingsStore` + `SettingsDraftBuffer` | `localStorage` (180 ms debounce vs sync audio) | **`audioSettingsStore` sync writes overwritten by stale `SettingsDraftBuffer` flush**; `MobileHudEditorModal` mutates `settingsStore` at 60–120 Hz `pointermove`; `SettingsPanel` `6× structuredClone`/render | Unified draft buffer / store write path; HUD editor drags live in component draft + commit on `pointerup` |
| **7. Persisted Campaign & Progression** | `progressionStore` (`save`) + `missionSelectionStore` + Pure Domain Services | `localStorage` + IndexedDB (`SaveManager`) | `11` screens subscribe to whole `s.save`; `saveMigrationPipeline` wipes on unknown loadout/preset/build/roster/ledger IDs; `progressionStore` sits in `stores/` importing `src/gameplay/campaign/*` | Pure `src/campaign/` domain services below `stores/`; slice selectors (`useWeaponBuild`, `useRequisitionPoints`); full unknown-ID quarantine |
| **8. Worker-Owned & Derived/Cached** | `WorkerBridge` (`navigationCore`), `pbrSynth`/`audioSynth` workers, `AssetManager`, `PbrMaterialLibrary`, `EnemyRigPool` | Off-thread `ArrayBuffer`s + `'shared'`/`'pool:*'` scopes | Worker response arrays unvalidated; `pbrBundles` map exceeds 16 cap; duplicate `PbrMaterialLibrary` & `charredMaterial`; `EnemyRigPool` flushed on in-place checkpoint | Schema-checked worker contracts + synchronous replay barrier; strict LRU caps + unified GPU asset/rig pools in `'pool:*'` |

### Key Impossible-State Clusters Requiring FSM / Discriminated Unions
- **`PlayerController` locomotion booleans (`isSprinting`, `isCrouching`, `isSliding`, `isVaulting`, `isClimbingLadder`, `occupiedVehicleColliderId`):** Should be a discriminated `PlayerLocomotionState` tagged union (`'grounded' | 'crouching' | 'sprinting' | 'sliding' | 'vaulting' | 'climbing_ladder' | 'vehicle_occupant'`).
- **`HudTopRightCluster` (`9` booleans) & `SettingsPanel` keybinds (`rebindingAction` + `pendingConflict`):** Replace with `KeybindCaptureState` union (`idle | listening | conflict`) and explicit layout density / leaf store reads.
- **`HudSnapshot` vehicle & boss sentinels:** Replace `vehicleHealth: 100` / `vehicleGear: 'FORWARD'` / `bossHealthPct: 0` with nullable `activeVehicle: VehicleHudState | null` and `activeBoss: BossHudState | null`.

---

## 10. GoF Pattern Usage & Misuse Summary

*(Complete 23-pattern evaluation matrix and placement rules live in [`ARCHITECTURE_MODERNIZATION_ROADMAP.md` §8](./ARCHITECTURE_MODERNIZATION_ROADMAP.md#8-complete-pattern-decision-matrix-23-gof--systemsai-patterns).)*

- **Working Well Today:** `ObjectPool<T>` (`VFXPool`, `ProjectileManager`), `Flyweight` geometries/materials (`EnemyRigPool`, `VehicleRigBuilder`, `ScopedVisualPalette`), `Blackboard` (`BattlefieldIntelligenceBoard`), `Memento` (`MissionCheckpointSnapshot`), `Proxy` (`SquadVehicleSeatView`, `WorkerBridge`), and bounded `Mediator` (`CombatEngagementCoordinator` `563` LOC).
- **Misused / Incomplete Today:**
  - **Command / Flyweight naming without semantics:** `SquadIntentRouter` claims Command without executable commands; weapon intrinsic specs are split across 5 files (`weapons.ts`, `WeaponViewModels.ts`, `FirstPersonAnimationGraph.ts`, `CombatFeedbackDirector.ts`, `WeaponSilhouette.tsx`) instead of unified Type Objects.
  - **Singleton / Ambient Global Leakage:** `WeaponSystem.defaultProgressionPort`, `CombatFeedbackDirector.default*`, `TacticalGuidanceSystem.defaultDismissalQuery` leak test stores silently.
  - **Missing State / Strategy / Template Function / Bridge / Bounded Mediator:** `EnemyManager.stepEnemyAI` (`847` LOC, CC `287`) lacks stateless `State` handlers; `WeaponSystem` lacks `Bridge` (`IWeaponViewPresenter`) and capability `Strategy` handlers; `EnemyManager`/`VehicleManager`/`AirCombatManager` duplicate a 6-step ranged AI loop (`~450` LOC) solvable via a compositional Template Function (`stepRangedCombatantCycle`); `ExplosiveManager` passes 5 sibling managers instead of a bounded damage mediator.
- **Confirmed Non-Fits (Explicitly Rejected):** `Visitor` (`IDamageableTarget` + discriminated unions beat double-dispatch in TS), `Decorator` (breaks hyperbolic diminishing returns in `AttachmentCompositionEngine`), `Abstract Factory` (typed descriptor records replace class factories), `Interpreter` (typed predicates suffice), full `Composite` mission trees, and custom `Iterator` objects in 60 Hz loops.

---

## 11. Architecture-Style Assessment

No single textbook style governs every VANGUARD layer cleanly:
- **Core Game Runtime:** **Modular Monolith** with `GameLoop` fixed-step orchestration works well for single-player WebGL, **except** `GameEngine` became an unseparated monolith and Batch 4 bolted `SimulationSession` beside it rather than replacing its inline loop.
- **Simulation vs. Presentation:** Should be **Headless Deterministic Kernel + Functional Core / Imperative Shell + Ports & Adapters**, rather than letting simulation managers call `THREE.Scene`, `AudioManager`, and `stores/*` mid-tick.
- **AI & Gameplay Entities:** **Hybrid OOP + Selective DOD** beats full ECS (1 player, <=4 squadmates, <40 ground enemies, deep Three.js rig/CSM ownership would suffer ECS boilerplate), while `navigationCore`, `SpatialHash`, `VFXPool`, and `SurfaceDecalManager` rightfully stay pure `TypedArray` DOD.
- **Frontend UI:** Should be **Feature-Sliced React 19 UI + Thin Reactive Zustand 5 Stores + Imperative DOM Refs** for 60–120 Hz touch inputs, cleanly separating Meta-Campaign/Armory domain logic (`src/campaign/`) from real-time 60 Hz simulation (`src/gameplay/`).

---

## 12. DOD, CPU, Heap, GC, GPU & Worker Resource Analysis

*(Strict separation: **Static Confirmed** in code vs. **Hypothesized Runtime Impact** requiring Chrome DevTools Allocation Sampling, Heap Snapshots, Performance traces, and `renderer.info` / WebGL captures.)*

### 12.1 Allocation Churn (Static Confirmed -> Minor GC Hypothesis)
- `FriendlySquadManager.ts:1127,1405` builds `this.buildHudSummary()` (`operators.map(...)`) and spread-clones 4 arrays (`1111-1118`) plus `new Set(navBatch)` (`824`) on every AI tick, even though HUD only publishes at `18 Hz`.
- `PerformanceMonitor.ts:145,174,182` and `RenderingQualityDirector.ts:252,260` execute `Array.shift()` and `[...samples].sort()` **every frame** under `auto_adaptive` (unlike `PerformanceGovernor`, which already uses `Float32Array`).
- `CollisionWorld.ts:388-398` (`resolveVehicleMovement`) allocates a fresh `{ newYaw, newSpeed, ... }` object literal every call, **discarding** `CollisionResponseSystem.ts:953-956`'s `vehicleMoveReturnScratch`.
- `PlayerController.ts:760-800,1214,1224` (`stepAnalyticalSpring`) allocates 2× `[nx, nv]` tuples per fixed step (`120` allocs/s).
- `HudSnapshotPublisher.ts:331-533` only pools `blips` (`_blipsPoolA/B`); every `18 Hz` publish still allocates `HudSnapshot`, `getObjectiveStatuses()` (even when discarded by `objectivesMatch`), `getOrdnanceHud().map(...)`, `getLockOnState()`, `getPlayerInteractionContext()`, and `evaluateTier1Hint({...})`.

### 12.2 Retained Heap & V8 Hidden Classes (Static Confirmed -> Growth / Deopt Hypothesis)
- **Uncompacted Dead `EnemyUnit`s (`EnemyManager.ts:605-606,782-801,978-987,2100`):** Dead enemies remain in `this.enemies` and `this.enemyById` for the entire mission even after `rigRecycled = true`, inflating every alive scan.
- **V8 Shape Transitions (`EnemyTypes.ts:66-71,127-129`):** `EnemyManager.ts:492-603` omits 6 optional properties at spawn and attaches them later (`729,734,745,1101,1115`), risking polymorphic ICs in `stepEnemyAI` *(Needs V8 IC/trace confirmation)*.
- *(Positive DOD note: `EnemySeparationGrid.unitToIndex` dead Map rebuild WAS successfully removed; `EnemySeparationGrid`, `SurfaceDecalManager`, and `ProjectileManager` proximity grid are clean `Int32Array` DOD structures.)*

### 12.3 CPU Hotspots & Physics Math Drift (Static Confirmed)
- **Broadphase `queryAABB` & Unthrottled Vehicle/Air LOS:** `CollisionSystem.sweptCast` (`390-397`) queries the full `[minX..maxX, minZ..maxZ]` bounding box instead of 2D DDA grid traversal and duplicates slab intersection math (`236-358`, `1e-8`) instead of calling `rayMath.ts` (`1e-9`). Meanwhile, `VehicleManager.ts:1070-1083` (`60 Hz`) and `AirCombatManager.ts:535-547` run 5-ray `ballistics.checkLineOfSight` **every tick with zero cooldown** (unlike `EnemyManager.ts:1101-1123`).

### 12.4 GPU Resource Ownership & Draw Calls (Static Confirmed)
- **Soldier Rig Draw Calls & Checkpoint Eviction:** `EnemyRigBuilder.ts:77-274` creates `~19–22` separate meshes per enemy; `CheckpointCoordinator:140,154` calls `enemies.clear()` + unloads `entityScope`, flushing `EnemyRigPool` and `EnemyArchetypeVisualPalette` (`EnemyRigPool.ts:147-157`) on every in-place checkpoint restart.
- **`AssetManager` & Duplicate Caches:** `AssetManager.ts:87,382-392` `MAX_RESIDENT_PBR_BUNDLES = 16` only evicts matching pattern prefixes, not distinct patterns beyond 16, and `PbrMaterialLibrary.ts:614-738` maintains a second parallel `CanvasTexture`/`HTMLCanvasElement` cache under `'pool:pbr'`.
- **Unadopted GPU Consolidations:** `TacticalLightBudgetManager.registerSearchlightCone` (`TacticalLightBudgetManager.ts:119-126`) has **0 callers** in world builders/enhancers, leaving `maxSearchlightCones` tier caps unwired; `VFXPool.ts:309-320` creates 8 unshared nuke materials and has no `dispose()` method; `AirRigBuilder.ts:10-27` allocates unpooled geos/mats per unit; `DestructionSystem` & `VehicleManager` skip `getOrCreateSharedCharredMaterial`.
- **`Renderer` Query Leak on Exception:** `Renderer.ts:817-896` cleans normal queries cleanly, but leaks `activeQuery` / `pendingGpuQueries` on exception/error paths (`836-838,893-895`).
- **Wheel-Spin Sign Mismatch (`VehicleManager.ts:861 vs 1255`) + Redundant Matrix Update (`923`):** Player vehicle spins wheels `+=` (`861`) and AI loop runs `-=` (`1255`, though guarded by `!v.occupiedByPlayer`); line `923` forces `updateMatrixWorld(true)` alongside `matrixAutoUpdate = true`.

### 12.5 Web Workers & Data Transfer Overhead (Static Confirmed)
- `navigationCore.ts` uses zero-alloc TypedArrays and transfers `ArrayBuffer`s (`WorkerBridge.ts:263,335,...`), **but** `WorkerBridge` runs Zod `.parse()` on every outgoing job (`252,435,...`), `.safeParse()` on every response (`841`), structured-clones elevated surface & portal metadata (`450-451`), and allocates `PathWaypoint3D[]` objects on decode (`865-881`).
- `prewarmPatternsOffThread` (`AssetManager.ts:204-219`) queues all missing patterns onto a single PBR worker concurrently; `MusicSynthWorkerClient` (`audioSynth.worker.ts`) is not registered with `ResourceManager`.
- **Unmeasured Question (`Requires Profiling`):** Net frame-time gain of off-thread A* batching + Zod marshaling vs. direct main-thread `NavigationSolver` budget for <=40 agents.

---

## 13. Lifecycle, Persistence, Security & Reliability Analysis

1. **`[PERSIST-01 | High | P0 | Confirmed]` Partial Unknown-ID Quarantine Still Wipes Saves:** `SaveManager.ts` retains strong two-phase `STAGING_KEY -> BACKUP_KEY -> SAVE_KEY` FNV-1a verification and serialized `idbQueue` (`68,82-86`). **However**, `saveMigrationPipeline.ts:145-235` only quarantines `weaponUpgrades`, `weaponMasteryKills`, `weaponAttachments`, `missionRecords` (`1..5`), `activeModifiers`, and `selectedLoadout`. Future/mod weapon IDs, mission IDs > 5, or new roles/grades in `activeMissionLoadout`, `loadoutPresets[].config`, `savedWeaponBuilds[].weaponId`, `campaignLedger.events[]`, `squadRoster[]`, `playerCustomization`, or out-of-range `weaponUpgrades` (>5) **fail `ProgressionSaveSchema.safeParse(sanitized)` (`line 263`) and trigger `SaveManager` to overwrite the user's profile with defaults (`SaveManager.ts:142-143`)**. Also `saveBenchmarkSnapshot` (`239-248`) writes unvalidated `Record<string, unknown>` to IDB without size caps.
2. **`[PERSIST-02 | Medium | P1 | Confirmed]` Settings Store vs. `SettingsDraftBuffer` Clobber Race:** `settingsStore.ts:88-96` buffers via 180ms `defaultSettingsDraftBuffer` (holding a snapshot `pendingBundle` from `SettingsManager.load()`), while `audioSettingsStore.ts:15-17` writes immediately via `SettingsManager.patchAndSave({ audio })`. Concurrent edits lose audio updates when the draft buffer flushes; "Save Snapshot" (`SettingsPanel.tsx:240-243`) omits `flushSettingsDraft()`.
3. **`[LIFE-01 | Critical | P0 | Confirmed]` WebGL Context Loss Recovery Gaps (`GameLoop.pollSync`, `Renderer`, `ShadowCascadeController`, `ArmoryWeaponStage3D`):**
   - `GameLoop.pollSync()` (`122-140`) runs inside `setTimeout(8ms)` without checking `gl.isContextLost()` or wrapping `gl.clientWaitSync` in `try/catch`—an error permanently deadlocks the render loop.
   - `ArmoryWeaponStage3D.tsx:295-303,356-391` keeps calling `renderer?.render()` inside `animate()` during context loss, and leaves the canvas blank after `webglcontextrestored` if `reducedMotion && isSettled`.
   - `Renderer.ts:508-515` does not re-query `gpuTimerExt` on restore; `ShadowCascadeController.forceUpdateAllCascades()` does not verify/reset invalidated `shadow.map` targets; `GameEngine.resumeMission()` (`1578`) does not check `contextLost`.
4. **`[LIFE-02 | High | P0 | Confirmed]` `visibilitychange` / `pageshow` Permanently Suspends Menu/Paused Audio:** `GameEngine.ts:907-914` calls `audio.suspend()` unconditionally on hide across all screens, whereas `visibilitychange`/`pageshow` (`922-936`) only call `audio.resume()` when `screen === 'playing'`. Tabbing out while on Title, Campaign, Armory, Settings, or Paused locks audio muted/paused indefinitely.
5. **`[LIFE-03 | High | P1 | Confirmed]` `WorkerBridge` Recovery, Validation & Hung-Worker Leaks:** `WorkerBridge.ts:691-696,769-774` deletes timed-out (`250 ms`) resolvers without marking `healthy = false` or restarting hung workers; `tryRecoverWorker()` (`210-217`) is called only by `uploadNavigationSurfaces()`, not `requestPaths()`/`requestPaths3D()`/`uploadCollisionGrid()`; `onerror` terminates without calling `resourceManager.release(workerKey)`; `handleMessage` (`841-866`) iterates `raw.resultCount` without bounds checks against `ArrayBuffer` lengths; `navigation.worker.ts:28-59` omits schema validation on `ev.data`.
6. **`[LIFE-04 | Medium | P1 | Confirmed]` Audio Eviction Order, Recursive Retry & Worker Recovery:** `AudioManager.ts:613-618,706-712` evicts an active voice via `ensureVoiceSlot()` *before* validating `getOrCreateBuffer()`; `playOperatorRadioVoice` (`327-336`) increments counters & ducks music *before* checking `muted`; `MusicPlayerController.ts:259` still uses recursive `this.play(...)` on track load fallback; `MusicSynthWorkerClient.ts:46-99` permanently latches `workerFailed = true` after 1 failure and omits `ev.data` validation.
7. **`[SEC-01 | Medium | P1 | Confirmed]` Missing Runtime Bounds on External JSON Boundaries & Dev Default:** `ProgressionSaveSchema` lacks collection max lengths (`events`, `missionRecords`, `unknownArchiveFields`); `InputCommandLog.deserializeJson` (`87-97`) and `DiagnosticExporter` (`49`) run unvalidated `JSON.parse`; `DeveloperSettingsSchema.devModeEnabled` defaults to `true` (`settings.schema.ts:467`, safely gated at runtime only by `resolveEnvDevModeAllowed()`).
8. **`[TEST-01 | High | P0 | Confirmed]` Test Blind Spots & Brittle Verification:** `0%` Vitest `GameEngine` integration coverage; `e2e/responsive-and-gameplay.spec.ts` covers onboarding, touch gesture movement, portrait gate, and desktop HUD/TAB, with **0 coverage** of Missions 2–5, combat kills, checkpoint restarts, vehicles, or `abortToMenu()`; `ReplayRunner` + `InputCommandLog` have stale action bitmasks (`melee`, `aim` vs actual `c4`, `bombStrike`, `fireMode`) and alias `wasActionPressed` to `isActionHeld`; `adaptiveGraphicsAndLifecycle.test.ts:209` keeps a no-op `THREE.REVISION` assertion + `Object.assign` private-field mocks; `vitest.config.ts` forces 7 `.test.ts` files through `jsdom` unnecessarily; `Rule F` does not scan `src/engine/` (`GameEngine.ts:959,1324` `Math.random()` / `Date.now()`).

---

## 14. Agent-Context & Tool-Efficiency Assessment

### 14.1 Statically Verified Drivers of Context & Exploration Cost
1. **Multi-Chunk Read Amplification on Monoliths:** Inspecting `GameEngine.ts` (`3,500` LOC / `85` imports), `EnemyManager.ts` (`2,131` LOC), `HudSlices.tsx` (`2,096` LOC), `MobileTouchControls.tsx` (`1,934` LOC), `SettingsPanel.tsx` (`1,857` LOC), or `PlayerController.ts` (`1,710` LOC) forces repeated `800`-line windowed reads and cross-file jumps because unrelated responsibilities share one file.
2. **Missing Root Agent Navigation & Short Architecture Docs:** `AGENTS.md`, `CLAUDE.md`, `README.md`, and `docs/adr/` are **absent** from the repository root. Agents must read this audit or grep across 255 files to discover module boundaries and verified invariants.
3. **Misleading Parallel Dead-End Code (`Batch 4`):** Leaving `SimulationSession`, `ScenePresentationAdapter`, `UiTelemetryAdapter`, and `MissionSessionCoordinator` alongside a green `"Batch 4 Result: DOWN TO 0 VIOLATIONS!"` comment (`architectureFitness.test.ts:104`) actively misleads coding agents into editing dead code paths unless they trace callers back to `GameEngine.ts`.
4. **Flat & Split-Brain Directory Discovery Tax:** `57` flat files in `src/tests/`, `24` flat root files beside 9 subdirs in `src/gameplay/`, `19` flat root files beside 3 partial subdirs in `src/engine/`, four 1-file `src/ui/*` folders, and lack of domain-scoped npm scripts (`test:arch`, `test:sim`, `test:physics`) force broad workspace searches and full-suite runs (`43s` noisy stdout).
5. **Lack of `noUnusedLocals` / `strict` in `tsconfig.json`:** Unused adapter wiring and stale hooks remain invisible to `tsc --noEmit`, requiring manual graph tracing.

### 14.2 External Runtime Telemetry vs. Static Repo Metrics
- *Confirmed Static:* File sizes, import fan-out, missing root `AGENTS.md`/ADRs, `52`-file Vitest stdout noise, `19× jsdom` overhead (`36%` of test time), and `dist/` chunk sizes (`GameEngine` `867 kB`, `CampaignScreen` `102 kB`).
- *Unmeasured (`Requires Harness Instrumentation` — do not invent savings):* Exact per-task input/output token counts in Antigravity (`/context`, `/compact`, `/btw`, `/swarm` subagent overhead), Claude Code (skill lazy-load vs subagent context savings), and Codex (`AGENTS.md` scoped inheritance). Verified against official behavior: Antigravity uses `/context` / `/compact` / `/btw` / `/swarm` with on-demand subagent isolation; Claude Code isolates noisy searches inside subagents and lazy-loads skills; Codex inherits directory-scoped `AGENTS.md`.

---

## 15. Existing Architecture Strengths Worth Preserving

1. **Scoped GPU/Worker Lifecycle (`src/core/ResourceManager.ts`):** Explicit `'shared' | 'mission:...' | 'pool:...'` reference-tracked scopes + post-unload transition leak auditing.
2. **Pure TypedArray Off-Thread Navigation (`src/workers/navigationCore.ts`):** Zero-alloc 2D/3D A* + binary heap + portal graph with generation counters (`WorkerBridge.ts` transferable buffers).
3. **Instanced GPU Batching & Thermal/Render Guards (`VFXPool`, `SurfaceDecalManager`, `StaticChunkGeometryMerger`, `WorldChunkManager`, `ShadowCascadeController`, `PerformanceGovernor`, `TacticalLightBudgetManager` 8-light pool):** `Int16Array` decal FIFO, `48 m` chunk culling, static batch merging by `(material, castShadow, receiveShadow)`, staggered CSM, WebGL2 `fenceSync` pacing, and pre-allocated lights preventing runtime shader recompiles.
4. **Shadow DOM Dev Telemetry (`VanguardPerfPanel.ts`):** Bypasses React reconciliation completely for real-time F3 FPS/frame telemetry.
5. **Atomic Two-Phase Save Envelope (`SaveManager.ts`) & Event-Sourced Campaign Ledger (`CampaignEventLedger.ts`):** `STAGING -> BACKUP -> SAVE` FNV-1a envelope integrity, serialized IDB queue, and deterministic hash-chained campaign history rebase.
6. **Pure Extracted Batch 4 Domain Services & Leaf Ports:** `CampaignProgressionService`, `ArmoryService`, `LoadoutValidationService`, `AttachmentCompositionEngine`, `CombatEngagementCoordinator` (`563` LOC bounded attack-lease arbiter), `EngineLifecycle` transition table, and `GameplayPorts.ts` (`InputQueryPort`, `WeaponProgressionPort`, `MotionScaleSettings`).

---

## 16. Prioritized Findings Summary

*(P0 = Blocking Pre-Release Correctness/Architecture Foundation; P1 = High-Value Decomposition, Boundary, or Reliability Fix; P2 = Polish, Cleanup, or Measurement-Gated Optimization.)*

| ID | Sev | Pri | Conf | Title & Location | Root Cause -> Consequence | Proposed Direction |
|---|---|---|---|---|---|---|
| `ARCH-01` | Crit | P0 | High | **Parallel Batch 4 Dead-End & `GameEngine` God Monolith** (`GameEngine.ts:1-3500`, `SimulationSession.ts:59-342`) | Batch 4 added parallel simulation/adapter classes without wiring them or decomposing `GameEngine`; `+143` LOC added | Converge live `GameEngine` loop onto fixed-step `SimulationWorld` + `MissionSessionController` (`GameEngine < 500` LOC); delete hollow wrappers (`EncounterCoordinator`, `MissionSessionCoordinator`, `UiTelemetryAdapter`) |
| `ARCH-02` | High | P0 | High | **Incomplete Layer Boundaries, `schemas->data` & Static Global Shims** (`architectureFitness.test.ts:76-165`, `save.schema.ts:2-3`, `setup.ts:46-66`) | Merged `'leaf'` hides `schemas->data`; `Rule A` skips `engine->stores`/`stores->gameplay`; static `default*` globals leak test stores | Split `schemas` vs `data` in `Rule A`; extract `src/campaign/` domain below `stores/`; enforce strict `engine/presentation` / `engine/stores` adapter isolation; delete 4 `default*` globals |
| `TIME-01` | High | P0 | High | **`HudSnapshotPublisher` Mutates Wave Cooldown + `onRender` Steals Look Deltas** (`HudSnapshotPublisher.ts:442`, `MissionDirector.ts:432`, `GameEngine.ts:3146`) | Query mixes state mutation at 18 Hz; camera smoothing consumes simulation input delta on `substeps===0` frames | Make `MissionDirector.getWaveStatus()` strictly read-only; sample `PlayerInputFrame` once per fixed tick without draining `onRender` deltas |
| `SIM-01` | High | P0 | High | **`SimulationSession` Inverted Clock, Temporal Bugs & `FirstPersonAnimationGraph` Lock** (`SimulationSession.ts:97,244-274`, `FirstPersonAnimationGraph.ts:276`) | Arg swap (`fixedDt=0`), vehicles stepped before target gather, `isAds` read before update, `equipProgress01 > 0.05` stays true at `1.0` | Fix clock ctor/step order (`collectTargets` -> `weapons` -> `player` -> `vehicles`), fix `equipProgress01 < 0.99 && isEquipping`, wire full fixed-step AI strides |
| `PERSIST-01` | High | P0 | High | **Save Migration Still Wipes Profiles on Unknown Loadout/Roster/Build/Ledger IDs** (`saveMigrationPipeline.ts:145-263`, `SaveManager.ts:142`) | Quarantine omits 6 sub-schemas containing closed enums / `missionId.max(5)` | Expand `sanitizeAndQuarantine()` to every save branch + clamp upgrades + open branded IDs + cap collection sizes |
| `LIFE-01` | Crit | P0 | High | **WebGL Context-Loss Deadlock & Menu/Pause Audio Suspension Trap** (`GameLoop.ts:122-140`, `GameEngine.ts:907-936`, `ArmoryWeaponStage3D.tsx:295-391`) | Missing `isContextLost()`/`try-catch` in `pollSync()`; `resume()` gated strictly on `screen==='playing'`; `ArmoryWeaponStage3D` renders dead context / skips restore under `reducedMotion` | Pause `GameLoop` + wrap `pollSync`, restore `gpuTimerExt` & `shadow.map`, clear stuck audio suspension across all screens, pause/fallback `ArmoryWeaponStage3D` |
| `REACT-01` | High | P0 | High | **`GameEngine.music` Per-Read Allocation Loop + `60–120Hz` Touch/Editor Churn** (`GameEngine.ts:1502`, `MusicPlayerPanel.tsx:69`, `MobileTouchControls.tsx`, `MobileHudEditorModal.tsx`) | Getter recreates `MusicCommandPort` every render; pointer gestures use React `useState` / `settingsStore`; `setDownedState` pushes 60 Hz; `MusicPlayerPanel` resets interval every `500 ms` | Memoize `MusicCommandPort`; move stick/wheel drags to DOM refs + HUD editor draft-on-`pointerup`; guard `setDownedState` (`<=10 Hz`); strip `hud` bag prop + whole-store subs; fix StrictMode impure updater |
| `PERSIST-02` | Med | P1 | High | **Settings Draft Buffer Clobbers Immediate `audioSettingsStore` Writes** (`settingsStore.ts:88`, `SettingsDraftBuffer.ts:34`, `audioSettingsStore.ts:15`) | Two uncoordinated persistence writers share one settings blob key | Route audio persistence through unified draft/merge manager; flush before Settings baseline snapshots |
| `OOP-01` | High | P1 | High | **Shotgun Surgery (`9–12` Files/Weapon, `8–11`/Enemy, `6–8`/Mission) & 3× AI Loop Copy-Paste** (`WeaponSystem`, `EnemyManager`, `VehicleManager`, `AirCombatManager`) | Closed enums + ID `switch` logic scattered across data, rigs, VFX, audio, UI; duplicated AI perception/lease/burst loop | Consolidate unified capability Type Objects (`WeaponArchetype`, `EnemyArchetypeConfig`, `MissionPack`) + stateless Strategy/State handlers + compositional `stepRangedCombatantCycle` |
| `LIFE-02` | High | P1 | High | **`WorkerBridge` Timeout/Recovery Gaps & Unbounded Worker Payloads** (`WorkerBridge.ts:194,210,691,841`, `MusicSynthWorkerClient.ts:46-99`) | Timeouts don't restart hung workers; `tryRecoverWorker` only wired on `uploadNavigationSurfaces`; `resultCount` unchecked against buffer length; `AudioSynth` latches failure | Wire timeout/recovery across all worker ops, release `ResourceManager` in `onerror`, bound response decoding against `worker.schema`, validate `InputCommandLog`/`DiagnosticExporter` JSON |
| `ORG-01` | Med | P1 | High | **Split-Brain Folders, `*Shared.ts` Catch-All & Agent Context Tax** (`src/gameplay/`, `src/engine/`, `src/world/MapBuilderShared.ts`, `src/ui/`, `src/tests/`) | Partial migrations left 24-file/19-file roots beside new subdirs, 4× 1-file UI dirs, 57 flat test files, zero `AGENTS.md`/ADRs | Execute pure move-only Phase 1 consolidation (`rendering/`, domain subdirs, feature-sliced `ui/`, categorized `tests/`) + concise root `AGENTS.md` + `MapAssemblyPipeline` |
| `DOD-01` | Med-High | P1 | High (Static) | **Dead `EnemyUnit` Retention, Broadphase `queryAABB`, Missing LOS Cooldowns & Unwired GPU Pools** (`EnemyManager`, `CollisionSystem`, `Vehicle/AirCombat`, `TacticalLightBudgetManager`, `AssetManager`) | Dead entities stay in active array; `sweptCast` uses box scan; vehicles/air run 5-ray LOS at 60 Hz; `registerSearchlightCone` has 0 callers; `pbrBundles` cap bypassed | Swap-remove dead units, merge soldier sub-parts (~22 -> ~9 meshes) + `>70 m` bone culling, 2D DDA `sweptCast`, vehicle/air LOS cooldown, wire searchlights + shared `charredMaterial` + LRU caps *(Verify with Chrome profiler)* |
| `TEST-01` | High | P1 | High | **Missing `GameEngine` / Multi-Stage Load / Replay Parity & Disabled TS Strictness** (`tsconfig.json`, `vitest.config.ts`, `InputCommandLog.ts`) | `0` `GameEngine` Vitest integration tests; E2E lacks Missions 2–5/combat/vehicles; `InputCommandLog` stale bitmasks; `tsconfig` lacks `strictNullChecks` | Add headless `SimulationWorld` integration & deterministic replay tests; align `InputCommandLog` actions to `ExtendedInputAction`; expand E2E; enable `strictNullChecks` & `noUnusedLocals` |

---

## 17. Evidence Gaps & Measurements Required Before Pre-Release Sign-Off

1. **Live Chrome DevTools Performance & Memory Baseline *(Not Yet Captured)*:** Exact per-subsystem CPU ms (`onFixedStep`, `stepEnemyAI`, `sweptCast`, `WorkerBridge` Zod marshaling), young-gen allocation rate (MB/s), GC pause p95/p99, Wave 1 -> Wave 10 retained heap delta, and `renderer.info.render.calls` / shader compile timings across all 5 theaters.
2. **React Profiler Flamegraphs *(Not Yet Captured)*:** Measured component commit rate during `MobileTouchControls` stick/wheel drag and `SettingsPanel` slider drag before and after DOM-ref/tab decomposition.
3. **Playwright E2E Execution & Physical Android Verification:** `e2e/responsive-and-gameplay.spec.ts` was not run in this read-only pass and currently omits Missions 2–5, combat kills, checkpoint reloads, vehicles, and `abortToMenu()`. Physical Android device testing remains mandatory separately from desktop/emulated Chrome for true hardware multitouch, notches/safe areas, audio unlock, and low-RAM dual-WebGL stability (`ArmoryWeaponStage3D`).
4. **Dead Export Global Symbol Verification:** Any automated removal of exported helpers across `src/` + `src/tests/` must first verify zero external/test references via full static symbol sweep (note TypeScript `7.0.2` in `package.json` uses native `tsc`; use `noUnusedLocals` / symbol graph check).
5. **Agent Context Telemetry:** Actual token/compaction savings from root `AGENTS.md`, ADRs, and monolith splits cannot be claimed until measured in live Antigravity `/context`, Claude Code, or Codex workflows.
