# VANGUARD: ZERO HOUR — Architecture & System Design

> **Status:** Canonical Architecture Specification  
> **Last Updated:** 2026-11-25  
> **Frameworks:** React 19, Three.js 0.187.0, Zustand 5, TypeScript 7.0.2, Vite 8.3.8

---

## 1. System Overview

`VANGUARD: ZERO HOUR` is a browser-first 3D tactical FPS featuring:
- Authoritative 60 Hz deterministic fixed-step simulation.
- Off-thread Web Workers for audio synthesis, procedural PBR texture synthesis, and A* navigation pathfinding.
- Dual mobile/desktop input architecture with adaptive HUD presentation.
- Decoupled React 19 UI running at 18 Hz or on-demand without interfering with simulation performance.

```mermaid
graph TD
    UI[React 19 UI Layer - src/ui] -->|Subscribes| Stores[Zustand Stores - src/stores]
    Stores -->|Command Dispatch| Ports[Gameplay Contracts & Ports - src/gameplay/contracts]
    Engine[GameEngine Composition Root - src/engine] -->|Orchestrates| Sim[Simulation & Gameplay - src/gameplay]
    Engine -->|Orchestrates| Render[Renderer & PostFX - src/rendering]
    Engine -->|Pushes Snapshots| Stores
    Sim -->|Physics Queries| Phys[Collision & Slopes - src/physics]
    Sim -->|Nav Queries| Nav[A* Grid & Off-thread Worker - src/navigation]
    Sim -->|World Queries| World[Map Builders & Geometry - src/world]
    Sim -->|Generates Audio Events| Audio[Audio Engine & Synth Worker - src/audio]
    Sim -->|Requests Textures| Core[Asset Manager & Cache - src/core]
```

---

## 2. Module Ownership Directory Table

| Directory | Layer | Core Responsibilities | Inbound Boundary Rules |
|---|---|---|---|
| `src/schemas/` | Layer 0 (Leaf) | Zod schema validation for saves, campaign, settings, replays, weapon balance | Pure types/schemas; zero external project dependencies |
| `src/types/` | Layer 0 (Leaf) | Canonical TypeScript domain types, weapon IDs, mission contracts | Pure declarations; zero project imports |
| `src/config/` | Layer 0 (Leaf) | Static tuning constants, difficulty modifiers, physics parameters | Pure constants |
| `src/core/` | Layer 1 (Foundations) | `AssetManager`, texture pooling, LRU caches, memory diagnostics | May import Leaf |
| `src/storage/` | Layer 1 (Foundations) | IndexedDB / LocalStorage adapters, `saveMigrationPipeline`, safe serialization | May import Leaf, Core |
| `src/audio/` | Layer 1 (Foundations) | WebAudio pipeline, music synthesis worker client, sound spatialization | May import Leaf, Core |
| `src/effects/` | Layer 1 (Foundations) | Particle pool, tactical light budgets, screen shakes, muzzle flashes | May import Leaf, Core |
| `src/physics/` | Layer 2 (Environment) | `CollisionWorld`, raycast/sphere queries, oriented slopes, projectile balistics | May import Leaf, Core; No Three.js Scene |
| `src/navigation/` | Layer 2 (Environment) | 3D A* navigation grids, waypoint clustering, `navigation.worker` client | Pure spatial math; deterministic |
| `src/world/` | Layer 2 (Environment) | Procedural map generators, vertical structures, landmark geometry, cover placement | Asynchronous builders returning `BuiltWorldData` |
| `src/gameplay/` | Layer 3 (Simulation) | Authoritative simulation actors (Player, AI, Weapons, Vehicles, Projectiles, Squad) | **MUST NOT import `engine`, `rendering`, or `stores`** |
| `src/rendering/` | Layer 4 (Rendering) | Three.js WebGL/WebGPU render passes, CSM cascaded shadow maps, filmic ACES post-processing | Consumes simulation state snapshots |
| `src/engine/` | Layer 5 (Composition) | `GameEngine`, fixed-step loop, pause/resume lifecycle, adapter publishers | Composition root wiring all subsystems |
| `src/stores/` | Layer 6 (Reactive State) | Zustand stores (`gameSessionStore`, `progressionStore`, `settingsStore`, `uiStore`) | Reactive client state bridges |
| `src/ui/` | Layer 7 (Presentation) | React 19 HUD, Campaign wizard, Armory workbench, Settings modal, touch controls | Presentation only; zero simulation loops |

---

## 3. Runtime Tick Execution Model

```mermaid
sequenceDiagram
    participant Loop as GameLoop (RAF)
    participant Eng as GameEngine
    participant Sim as SimulationWorld
    participant Render as Renderer
    participant Stores as Zustand Stores
    participant UI as React 19 UI

    Loop->>Eng: tick(timestamp)
    loop Fixed-Step Substeps (60 Hz)
        Eng->>Sim: fixedStep(1/60s, input)
        Sim->>Sim: Update Player, Enemies, Squad
        Sim->>Sim: Update Projectiles & Explosives
        Sim->>Sim: Step Physics & Vehicle Dynamics
        Sim->>Sim: Advance Mission Objectives
    end
    Eng->>Render: render(alphaInterpolation)
    Note over Eng,Stores: Throttle to 18 Hz
    Eng->>Stores: publishHudSnapshot(telemetry)
    Stores-->>UI: Re-render HUD components
```

---

## 4. Key Architectural Invariants

1. **Deterministic Fixed-Step Simulation:**
   - 60 Hz simulation step (`fixedDt = 1 / 60`).
   - Clock advancement driven strictly by `SimulationClock`.
   - Seeded, repeatable pseudorandom streams via `SimulationRng`. No bare `Math.random()` in simulation or physics.

2. **Strict Layer Decoupling:**
   - Enforcement via `src/tests/architecture/architectureFitness.test.ts` (Rules A through H).
   - Inbound gameplay interactions routed through explicit ports in `src/gameplay/contracts/`.

3. **Zero Allocation Hot Paths:**
   - Pre-allocated object pools for bullets, particles, damage events, and math scratch structures (`Vector3`, `Quaternion`, `Raycaster`).
   - Garbage collector pressure minimized to avoid micro-stutter during intense firefights.

4. **Persistence Safety & Zero Data Loss:**
   - All disk-persisted data validated via Zod schemas.
   - Migrations apply safe fallback schemas without wiping legacy save progress.
