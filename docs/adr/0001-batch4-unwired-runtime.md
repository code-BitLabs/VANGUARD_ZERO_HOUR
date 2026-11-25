# ADR 0001: Batch 4 Unintegrated Runtime Stubs & Convergence Strategy

## Context
During Batch 4 modernization, parallel abstractions were introduced to separate headless simulation from presentation:
- `SimulationSession.ts`
- `ScenePresentationAdapter.ts`
- `UiTelemetryAdapter.ts`
- `MissionSessionCoordinator.ts`
- `EncounterCoordinator.ts`
- `PresentationCueBuffer.ts`

An investigation during the pre-release architectural audit revealed that these classes were never wired into `GameEngine.ts`. The live game engine remained the monolithic 3,501-line runtime orchestrator. Furthermore, `SimulationSession` contained inverted constructor arguments (`SimulationClock(0, 1/60)`), incorrect target evaluation ordering, and unresolved dependencies on `THREE.Scene`, `AudioManager`, and `VFXPool`.

## Decision
1. **Acknowledge WIP Status:** Do not delete these files or attempt premature integration in Phase 0–1. Mark them explicitly as unwired stubs so agents and developers do not assume they execute in production.
2. **Retain Valid Domain Services:** Keep the clean, verified services created during Batch 4 that have no runtime cycles:
   - `CampaignProgressionService`
   - `ArmoryService`
   - `LoadoutValidationService`
   - `GameCommandPort`
   - `AudioPresentationAdapter.createMusicCommandPort()`
3. **Execute Clean Convergence in Phase 3–4:**
   - In Phase 3, extract a truly headless `SimulationWorld` (`1/60s`) that owns entities, kinematics, weapons, AI, and mission triggers.
   - Route simulation outputs through a decoupled `SimEventBuffer` (replacing direct callbacks and hollow wrappers).
   - In Phase 4, reduce `GameEngine.ts` to a presentation coordinator (`<1,200` LOC) that drives rendering, audio, and UI updates from `SimEventBuffer`.
