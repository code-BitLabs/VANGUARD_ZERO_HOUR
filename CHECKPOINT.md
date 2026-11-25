# VANGUARD: ZERO HOUR — Pre-Release Restructuring Checkpoint

**Last Updated:** 2026-11-25
**Current Phase:** Phase 2 Complete (Ready for Phase 3: Core Simulation Contracts & Mathematical Invariants)

---

## Restructuring Progress Summary

| Phase | Description | Status | Verification Evidence |
|---|---|---|---|
| **Phase 0** | Baseline, Triage & 5 Live Bugfixes | **100% COMPLETE** | 52/52 test files, 392 tests pass, build clean |
| **Phase 1** | Move-Only Domain Consolidation & Strict Layer Fitness Gates | **100% COMPLETE** | 144 files relocated, 632 imports updated, 6/6 architecture rules pass |
| **Phase 2** | Leaf Schema Purity, Persistence Hardening & Reliability | **100% COMPLETE** | Schema allowlist = 0, 7/7 arch rules, 52/52 test files, 396/396 tests pass, build clean |
| **Phase 3** | Core Simulation Contracts & Mathematical Invariants | *Pending* | - |
| **Phase 4** | Subsystem Decomposition (Physics, AI, World, Combat, Weapons) | *Pending* | - |
| **Phase 5** | Engine Host Modularization (GameEngine & GameLoop Retirement) | *Pending* | - |
| **Phase 6** | React 19 Component Decomposition & Store Unification | *Pending* | - |
| **Phase 7** | Dead Code Removal, Tree Shaking & Final Bundle Optimization | *Pending* | - |
| **Phase 8** | Release Candidate Gate, Full Soak & Multi-Platform Sign-off | *Pending* | - |

---

## Phase 2 Completed Work & Architectural Enhancements

### 1. Leaf Schema Purification (`Rule A` Allowlist: 2 -> 0)
- Created `src/data/defaultProgressionSave.ts`: extracted factory `createDefaultProgressionSave()` and `DEFAULT_PROGRESSION_SAVE`, importing core squad roster and default role presets into data layer.
- Purified `src/schemas/save.schema.ts`: removed all cross-layer imports from `src/data/*`. Changed `squadRoster` and `loadoutPresets` defaults to structural `[]`.
- Created `src/schemas/replay.schema.ts`: formalized `CompactInputFrameSchema` and `ReplayLogSchema`.
- Emptied `SCHEMA_TO_DATA_ALLOWLIST = new Set<string>([])` in `architectureFitness.test.ts`.

### 2. Persistence Hardening & Defensive Quarantine (`PERSIST-01`, `PERSIST-02`)
- Extended `sanitizeAndQuarantine()` in `src/storage/migrations/saveMigrationPipeline.ts`:
  - Upgrades: clamped all weapon upgrade levels strictly `0..5`. Unknown weapon upgrade keys quarantined.
  - Active Loadout: validated against `MissionLoadoutConfigSchema`; malformed configs quarantined with fallback.
  - Presets: validated against `NamedLoadoutPresetSchema`; invalid presets quarantined with fallback.
  - Saved Builds: validated against `SavedWeaponBuildSchema`; capped at 30 items.
  - Campaign Ledger: validated against `CampaignLedgerSchema`; events capped at 200 items.
  - Squad Roster: validated against `SquadOperatorRecordSchema`; invalid operators quarantined, minimum 5 core operators preserved.
  - Customization: validated against `OperatorCustomizationSchema` with clean default fallback.
  - Archive Bound: capped `unknownArchiveFields` keys to 64 to prevent unbounded payload expansion.
- Debounce Buffer Race Fix: overhauled `src/storage/SettingsDraftBuffer.ts` to accumulate partial category patches and merge them onto `SettingsManager.getCachedOrLoad()` at flush time. Preserved synchronous audio changes from trailing draft overwrites.
- Synchronous UI Flush: added `defaultSettingsDraftBuffer.flushNow()` to `SettingsPanel.tsx:handleApplyAndSave()`.
- Benchmark Size Limit: enforced 64 KB maximum payload limit on `SaveManager.saveBenchmarkSnapshot()`.

### 3. Ambient Test Shim Removal (`ARCH-02`) & Rule G Fitness Gate
- Deleted 4 global static backdoors in `src/gameplay/`:
  - `WeaponSystem.defaultProgressionPort`
  - `CombatFeedbackDirector.defaultSettingsQuery`
  - `CombatFeedbackDirector.defaultOnHitTrigger`
  - `TacticalGuidanceSystem.defaultDismissalQuery`
- Removed all static assignments from `src/tests/setup.ts`.
- Wired ports explicitly in production host (`GameEngine.ts`) and tests (`auditGapClosureVerification.test.ts`, `stage4bCampaignAndProgression.test.ts`, `tacticalCombatAndEngineMilestone.test.ts`).
- Added **Rule G** to `architectureFitness.test.ts`: strictly prohibits `static default*` fields across `src/gameplay/**`.

### 4. Store Isolation & Cycle Elimination
- Removed module-level `settingsStore.subscribe(...)` listeners from `src/stores/uiStore.ts`.
- Wired explicit `uiStore.getState().syncDevModePolicy()` call to `SettingsPanel.tsx` master developer toggle.

### 5. WebGL Context Loss, Audio & Worker Reliability
- Context Loss:
  - Added `!gl.isContextLost()` guard and `try/catch` around `gl.clientWaitSync` in `GameLoop.ts`.
  - Re-queried `gpuTimerExt` on `webglcontextrestored` and exposed `isContextLost()` in `Renderer.ts`.
  - Disposed and nulled stale `light.shadow.map` in `ShadowCascadeController.ts:forceUpdateAllCascades()`.
  - Added `markAllTexturesNeedsUpdate()` in `AssetManager.ts`.
  - Guarded 3D render loops in `ArmoryWeaponStage3D.tsx` against lost context and re-rendered immediately on restore.
- Audio Lifecycle:
  - Removed `screen === 'playing'` guard around `audio.resume()` in `GameEngine.ts` visibility handlers so audio resumes cleanly across title/armory/campaign screens.
  - Resolved buffer before `ensureVoiceSlot` in `AudioManager.ts` to prevent evicting active voices on missing sound assets.
  - Added `!this.settings.muted` check before radio ducking in `AudioManager.ts:playOperatorRadioVoice()`.
  - Converted recursive track retry in `MusicPlayerController.ts` into a bounded iterative loop.
  - Added input validation and seamless fallback to synchronous synthesis on worker error in `MusicSynthWorkerClient.ts`.
- Workers:
  - Added buffer-size-bounded `safeCount` checks to `WorkerBridge.ts` and `navigation.worker.ts` preventing out-of-bounds reads.
  - Implemented 3-strike watchdog timeout recovery in `WorkerBridge.ts`.

---

## Verification State
- `bun run lint`: **PASS (0 errors)**
- `bun run test:arch`: **PASS (7/7 rules in 520ms)**
- `bun run test:physics`: **PASS (5/5 files, 36/36 tests in 10.49s)**
- `bun run test:sim`: **PASS (11/11 files, 87/87 tests in 4.51s)**
- `bun run test:lifecycle`: **PASS (5/5 files, 22/22 tests in 2.55s)**
- `bun run test:ui`: **PASS (10/10 files, 61/61 tests in 7.67s)**
- `bun run test`: **PASS (52/52 test files, 396/396 tests in 37.29s)**
- `bun run build`: **PASS (Vite production bundle built in 1.12s)**
