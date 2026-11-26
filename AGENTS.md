# VANGUARD: ZERO HOUR — Project-Specific Engineering Playbook

> **Project:** VANGUARD: ZERO HOUR — browser-based 3D tactical squad FPS.
> **Purpose:** These rules govern how AI agents investigate, design, implement, test, and improve this game. They supplement the already-loaded universal engineering constitution and engineering standards; they do not replace or repeat them.
> **Authority:** Follow the canonical engineering constitution and engineering standards for universal engineering behaviour. This file adds VANGUARD-specific architecture, gameplay, simulation, performance, quality, and design-pattern requirements.
> **Source of truth:** Verify the current repository, package versions, scripts, architecture, and actual code before relying on examples or assumptions in this document.
> **Normative Documents:** Canonical engineering constitution lives in `~/.gemini/config/AGENTS.md` and engineering standards in `~/.gemini/engineering/ENGINEERING_STANDARD.md`. This file contains project-specific architecture rules and build instructions.

---

## 1. Mission: Build a Reliable, Extensible Tactical FPS

Every change must improve the actual game, not merely make the code look architecturally sophisticated.

Preserve and improve:
- Responsive and predictable player controls across supported input devices.
- Correct weapon handling: firing, reload, recoil, ADS, switching, ammunition, attachments, and damage.
- Credible enemy perception, decision-making, navigation, combat, coordination, and recovery.
- Reliable squad orders, formations, member behaviour, and command feedback.
- Correct vehicle entry, exit, movement, combat, damage, and destruction.
- Reliable mission loading, deployment, objectives, checkpoints, restart, completion, abort, and unload.
- Deterministic simulation where determinism is required.
- Stable physics, collision, projectiles, explosions, destruction, and interactions.
- Correct audio, animation, camera, VFX, HUD, and presentation feedback.
- Consistent behaviour across frame rates, desktop/mobile devices, low-end hardware, and interrupted browser lifecycles.
- Predictable resource ownership and cleanup across repeated mission transitions.

A refactor is not successful merely because files become smaller, classes are renamed, interfaces are added, or a design pattern appears. It is successful when responsibilities become clearer, behaviour remains correct, failure modes are handled, and the game becomes safer to change.

## 2. Required Investigation Before Significant Changes

Do not edit first and understand later. Inspect the relevant implementation and its neighbours. Follow real call graphs rather than judging code by filename or line count.

### 2.1 Repository and behaviour reconnaissance

Establish:
1. Actual entry point and runtime construction path.
2. Which systems create, own, update, reset, and dispose relevant objects.
3. Which systems read or mutate relevant state.
4. Which callbacks, events, ports, stores, workers, and external APIs participate.
5. Which tests exercise the behaviour and which important behaviours have no tests.
6. Duplicate, obsolete, disconnected, or partially migrated implementations.
7. Whether code is on a hot path, mission transition path, browser lifecycle path, or user-facing critical path.
8. Whether architecture fitness rules accurately cover the area being changed.

Inspect callers and consumers before changing public methods, events, data shapes, lifecycle contracts, or ownership boundaries.

### 2.2 File-by-file audit for large or risky modules

For every large file, God Object, subsystem, or architecture workstream, create a responsibility inventory. For each relevant class/module record:
- Actual responsibilities and public API.
- Important internal operations and collaborators.
- Dependency direction and concrete implementation leakage.
- State it owns, observes, and mutates.
- Construction and initialization order.
- Runtime update frequency and execution context.
- Resource ownership and disposal responsibilities.
- Failure paths and recovery behaviour.
- Tests, coverage gaps, and unverified assumptions.
- Concrete bugs, smells, architectural risks, and proposed actions.

Do not infer that every long file is a God Object. A cohesive algorithm or data definition can legitimately be long. A short class can still have excessive coupling or unclear ownership.

### 2.3 Evidence-based findings

Classify findings as:
- **Confirmed bug:** Reproducible or directly demonstrated by code/test evidence.
- **Critical risk:** Credible failure path with severe gameplay, data, lifecycle, or runtime impact.
- **Design weakness:** Responsibility, dependency, or ownership problem that makes defects likely or changes unsafe.
- **Code smell:** Warning sign requiring investigation, not automatic proof of a defect.
- **Unknown:** Insufficient evidence; state what inspection or experiment is needed.

For important findings, record affected code, triggering scenario, expected behaviour, actual/plausible failure, severity, evidence, and recommended fix. Never present an unverified suspicion as a confirmed bug.

## 3. Mandatory Gameplay Edge-Case Thinking

Happy-path-only implementation is unacceptable for gameplay-critical work. Identify relevant normal, boundary, interruption, concurrency, recovery, and adversarial scenarios before implementing or approving significant changes.

### 3.1 Player, input, and camera

Consider:
- Input pressed and released in the same frame; multiple inputs arriving in one frame or across fixed ticks.
- Input held while paused, losing focus, losing pointer lock, or changing screen.
- User-initiated versus unexpected pointer-lock loss.
- Focus loss, tab visibility changes, resize, rotation, context loss, and browser lifecycle changes.
- Touch gesture overlap, multi-touch, cancellation, fingers leaving control surfaces, and touch/mouse mode changes.
- Input remapping or settings changes while an action is held.
- Player death, downed state, vehicle occupancy, menus, and debug overlays changing input availability.
- Camera state during spawn, teleport, checkpoint restore, vehicle entry/exit, pause/resume, and frame-rate changes.
- Stale input after restart, unload, or disposal.

### 3.2 Weapons and combat

Consider:
- Firing with zero ammunition, one remaining round, or an empty magazine.
- Reload during firing, switching, vehicle entry, downed state, or mission transition.
- Reload interruption, cancellation, duplicate requests, and completion after a state transition.
- Weapon switching during reload, ADS, firing, death, or blocked actions.
- Fire-rate boundaries and irregular frame deltas.
- Projectile lifetime, owner/target destruction, and collision at spawn.
- Multiple hits in one tick, simultaneous damage, hit classification, and modifier composition.
- Friendly fire, self-damage, invulnerability, armour depletion, and overkill.
- Explosions near multiple entities, chain reactions, line-of-sight obstruction, and repeated detonation.
- Attachment combinations, missing definitions, invalid saved loadouts, and removed content identifiers.
- Audio/VFX feedback when the gameplay action is rejected or cancelled.

### 3.3 Enemy AI and navigation

Consider:
- Target disappears, dies, changes faction, becomes unreachable, or enters a vehicle.
- Target acquisition/loss at perception-range boundaries.
- Occlusion, partial cover, moving obstacles, and stale visibility results.
- Navigation worker delay, error, termination, malformed response, and stale response from an earlier mission.
- No valid path, blocked/changing path, unreachable destination, and recovery after obstruction.
- Multiple enemies selecting the same target, choke point, cover, or squad role.
- Spawn inside geometry, near hazards, outside navigable areas, or overlapping another entity.
- State transitions during attack, reload, movement, or investigation.
- Large time steps, low frame rate, pause, and resume.
- Entity removal during AI update or while a worker result is pending.
- Seeded random decisions and reproducibility where required.

### 3.4 Squad and command behaviour

Consider:
- Orders issued rapidly, repeated, superseded, or contradicted.
- Order target removed, invalid, out of range, or unreachable.
- Squad member dies, becomes incapacitated, enters a vehicle, or is unavailable.
- Squad composition changes during an order.
- Formation cannot fit through narrow or obstructed spaces.
- Leader changes, no leader exists, or selected operator disappears.
- Solo mode versus fireteam mode.
- Command acknowledgement, dialogue, HUD indicator, and actual squad state becoming inconsistent.
- Mission restart/unload while an order is pending.

### 3.5 Vehicles and interactables

Consider:
- Enter/exit while moving, damaged, destroyed, occupied, or obstructed.
- Player dies or mission ends while inside a vehicle.
- Vehicle destruction while occupied or carrying passengers.
- Invalid seat, missing driver, duplicate occupancy, and simultaneous interactions.
- Vehicle collision with world geometry, entities, and destructibles.
- Cargo lift activation, travel, cancellation, state changes, and checkpoint restoration.
- Interactable removed/unloaded while in use.
- Interaction range boundary, line of sight, and competing interactables.

### 3.6 Missions, checkpoints, and progression

Consider:
- Mission load succeeds, fails, is cancelled, or superseded by a newer request.
- Overlapping mission loads; only the intended request becomes active.
- Loading finishes after returning to menu or disposing the engine.
- Checkpoint capture races with objective completion, player death, or mission end.
- Snapshot missing, stale, malformed, or referencing removed content.
- Restore after enemies, vehicles, destructibles, supply stations, or world resources changed.
- Repeated checkpoint restart and full mission restart.
- In-place reset versus full reconstruction.
- Mission abort during asynchronous world construction.
- Completion or defeat triggered more than once.
- Rewards, campaign consequences, and telemetry duplicated by retries.
- Save migration, invalid save data, partial persistence failure, and unavailable browser storage.

### 3.7 Physics, world, and destruction

Consider:
- Fast objects tunnelling through thin geometry.
- Initial overlap, grazing/corner contact, and simultaneous contacts.
- Degenerate vectors, zero-length directions, invalid normals, NaN, and Infinity.
- Collision layer/mask mismatch and stale broadphase data.
- Dynamic world changes while navigation/collision workers use old data.
- Destruction more than once or removal during collision processing.
- Explosion chain reactions, recursion limits, and bounded work.
- Large coordinates, floating-point precision, terrain and height boundaries.
- Missing, malformed, or extreme world-generation definitions.
- Chunk unload while objects, workers, or renderers still reference chunk data.

### 3.8 Browser, rendering, audio, and resource lifecycle

Consider:
- WebGL context loss/restoration.
- Renderer/audio initialization failure.
- Asset load failure, timeout, cancellation, and duplicate requests.
- Audio autoplay restrictions, suspended context, missing buffers, and voice exhaustion.
- Resource disposed twice, not disposed, or disposed while referenced.
- Event listener, worker, animation frame, timer, and subscription leaks.
- Repeated mission load/unload.
- Browser tab hidden, restored, frozen, or discarded.
- Device capability changes and low-memory pressure.
- Partial construction failure: release resources created before failure.
- Disposal while asynchronous work is pending.

### 3.9 Edge-case selection rule

Do not mechanically test every scenario for every change. Select relevant scenarios and explain exclusions for critical paths. For gameplay-critical systems, include at least:
- One normal scenario.
- One boundary scenario.
- One interruption/cancellation scenario.
- One invalid/stale-state scenario.
- One lifecycle/repeated-operation scenario.
- One regression scenario for existing gameplay.

Expand where risk demands it.

## 4. Architecture and Design Pattern Evaluation Is Mandatory

For every substantial architecture change, God Object decomposition, new subsystem, or major refactor, explicitly evaluate suitable patterns and architectural approaches before choosing a design.

Do not force patterns into code. Do not ignore patterns without considering whether they solve a real problem.

### 4.1 Pattern evaluation checklist

Consider relevant GoF patterns, architectural patterns, and simpler alternatives. This is a decision checklist, not a mandate to use every pattern.

| Pattern / approach | Evaluate when |
|---|---|
| Facade | A subsystem needs a small stable public API hiding internal collaboration. |
| Factory Method / Abstract Factory | Construction varies or related implementations must be created consistently. |
| Builder | Complex configuration is assembled incrementally and validation/defaults matter. |
| Strategy | An algorithm or policy varies independently at runtime or by configuration. |
| State | Behaviour and valid operations depend on explicit lifecycle states/transitions. |
| Command | Actions need identity, queuing, replay, remapping, validation, or deferred execution. |
| Observer | Multiple independent consumers react to a meaningful state change/event. |
| Mediator | A focused workflow coordinates peers that should not know each other directly. |
| Adapter | An external/concrete API must satisfy an internal contract. |
| Bridge | Two independent dimensions of implementation must vary without combinatorial subclasses. |
| Decorator | Behaviour needs composable wrapping without modifying the underlying implementation. |
| Composite | Individual objects and groups should be treated uniformly. |
| Flyweight | Many entities share immutable intrinsic data while retaining separate mutable state. |
| Object Pool | Repeated allocation/destruction is measured to be costly and reuse is safe. |
| Prototype | Cloning configured instances is genuinely simpler and correct. |
| Memento | A well-defined state snapshot must be captured and restored. |
| Template Method | A stable algorithm has controlled variation in specific steps. |
| Chain of Responsibility | Requests pass through ordered handlers with clear stopping/continuation rules. |
| Visitor | Operations over stable element types vary independently; account for type-extension cost. |
| Iterator | Traversal needs a separate abstraction or multiple traversal policies. |
| Proxy | Access, lazy loading, caching, or remote/resource boundaries need controlled indirection. |
| Singleton | Shared lifetime is truly required; compare explicit ownership/injection first. |
| Hexagonal Architecture / Ports and Adapters | Gameplay/domain logic must be isolated from rendering, audio, browser, storage, or infrastructure. |
| Modular Monolith | Subsystems need explicit boundaries while remaining in one deployable application. |
| Composition Root | Concrete implementations must be assembled in one deliberate place. |
| ECS / Data-Oriented Design | Entity count, iteration cost, memory layout, or workload justify the change. |
| Event-driven architecture | Asynchronous/independent consumers benefit from event communication and its ordering/ownership rules. |
| Functional Core / Imperative Shell | Deterministic rules can be separated from side effects and runtime orchestration. |

### 4.2 Required decision record

For each significant design decision, document:
1. Concrete problem and current evidence.
2. Patterns considered.
3. Chosen pattern or simpler alternative.
4. Why it fits this game subsystem.
5. Why the closest alternatives were rejected.
6. New coupling, indirection, allocation, memory, or runtime costs.
7. State ownership and lifecycle implications.
8. Testing and debugging implications.
9. Conditions under which the decision should be revisited.

A pattern decision is about solving a problem, not collecting patterns.

### 4.3 Required trade-off thinking

- **Object Pool:** Do not pool everything. Measure allocation/GC pressure. Define reset completeness, owner, capacity, exhaustion, and stale-reference protection.
- **Flyweight:** Share immutable definitions such as weapon/enemy/archetype data. Never share mutable per-entity state.
- **Observer/Event Bus:** Use for meaningful decoupled notifications. Prefer direct calls for simple synchronous operations. Define ordering, duplicate delivery, subscription disposal, and error handling.
- **Mediator:** Use focused workflow coordination. Never create a global mediator that becomes a God Object.
- **Strategy:** Use when policies genuinely vary. Avoid interfaces around one stable branch without independent variation.
- **State:** Make valid transitions explicit. Avoid duplicated boolean flags encoding an implicit state machine.
- **Factory:** Centralize meaningful construction. Do not relocate a God Object into a giant factory.
- **ECS/DOD:** Use only when workload and memory-layout evidence justify it. Do not rewrite the whole game into ECS as a fashion.
- **Singleton:** Prefer explicit lifetime ownership and injection unless global uniqueness is a real domain constraint.

## 5. Architecture Boundaries for This Game

Treat these as design responsibilities. Verify current modules and dependency rules before changing paths or enforcing new rules.

### 5.1 Gameplay and simulation

Gameplay rules must not depend directly on React, Zustand, DOM, Three.js rendering objects, browser audio implementations, or UI components.

Gameplay exposes the minimum required contracts and state. Presentation consumes state snapshots or presentation cues.

Simulation systems must not use UI stores as authoritative state. Avoid multiple writable copies of player, weapon, enemy, mission, or world state.

### 5.2 Simulation/presentation boundary

Aim for this flow:
1. Input is sampled and translated into gameplay commands.
2. The authoritative simulation processes commands on its defined update schedule.
3. Simulation systems update authoritative gameplay state.
4. Simulation emits typed presentation cues or publishes read-only snapshots.
5. Presentation consumes cues/snapshots and updates rendering, audio, VFX, camera, and HUD.
6. UI observes published state; it does not drive simulation timing.

Audit every direct reference from gameplay to rendering/audio/VFX infrastructure. Do not mechanically remove dependencies: trace behaviour and move each responsibility to the correct side.

### 5.3 Composition root and runtime construction

Concrete construction must be deliberate and discoverable.

Keep the public engine facade focused on the external engine contract. Put subsystem construction in a composition root and cohesive factories where useful.

Avoid:
- One constructor that builds the entire game.
- One giant factory that becomes another God Object.
- A global context/service locator exposing every subsystem.
- Circular construction dependencies.
- Callbacks that can run before dependencies are initialized.
- Hidden registration without matching cleanup.

### 5.4 Lifetime boundaries

Distinguish these lifetime categories where applicable:

- **Application/engine lifetime:** renderer, audio/input infrastructure, long-lived stores, shared resource services, diagnostics infrastructure.
- **Mission lifetime:** mission context, world data, mission director, mission workers/resources/entities, checkpoint state.
- **Entity/effect lifetime:** enemies, projectiles, temporary effects, interactables, and other transient objects.

For each resource, identify exactly one disposal owner. Consumers may borrow references but must not silently assume ownership.

Repeated start, cancel, restart, unload, and dispose operations must be safe and well-defined.

### 5.5 Workers and asynchronous operations

Worker messages and asynchronous results must be validated and associated with the correct request/session.

Consider:
- Request IDs or generation tokens.
- Mission/session identity.
- Stale response rejection.
- Cancellation and termination.
- Worker crash and recovery.
- Message schema validation.
- Bounded queues and backpressure.
- Duplicate/out-of-order responses.
- Cleanup after partial failure.

A worker result from a previous mission must never mutate the current mission.

### 5.6 Determinism and update schedules

Respect the project's authoritative simulation clock and fixed-step design.

- Separate simulation-time decisions from wall-clock/browser-time decisions.
- Use the project's deterministic RNG for simulation decisions that must be reproducible.
- Do not put frame-rate-dependent gameplay logic in render callbacks.
- Define how commands are sampled, buffered, ordered, and consumed across fixed ticks.
- Handle large frame deltas, catch-up limits, pause/resume, and dropped frames explicitly.
- Keep interpolation/presentation smoothing from mutating authoritative simulation state.

Verify current timing rules in code before changing them.

## 6. Code Quality: Smells, Anti-Patterns, and Complexity

Actively search for smells and anti-patterns in touched subsystems. Explain the concrete maintenance or runtime risk each finding creates.

### 6.1 Structural smells

Look for:
- God Object / God Manager / God Factory.
- Long constructor mixing unrelated creation and wiring.
- Long method mixing orchestration, business rules, and infrastructure.
- Large parameter lists or parameter objects containing unrelated responsibilities.
- Primitive obsession for domain concepts and state transitions.
- Repeated data clumps.
- Feature envy and inappropriate intimacy.
- Shotgun surgery: one conceptual change requires edits across unrelated modules.
- Divergent change: one class changes for unrelated reasons.
- Duplicate or parallel sources of truth.
- Dead code, unreachable files, unused adapters, hollow wrappers, and shims without real consumers.
- Speculative abstractions and premature generalization.
- Excessive inheritance or deep inheritance trees.
- Excessive interfaces with one trivial implementation and no boundary value.
- Circular dependencies and hidden dependency direction.
- Service Locator and ambient global mutable state.
- Boolean combinations encoding implicit state machines.
- Stringly typed commands/events/states where useful types are warranted.
- Broad `any`, unsafe casts, swallowed errors, and unchecked external data.
- Comments preserving obsolete architecture or describing code that no longer exists.

### 6.2 SOLID and design-principle checks

For relevant code, inspect:
- **SRP:** Multiple unrelated reasons to change? Identify actual responsibilities and change axes.
- **OCP:** Can a genuine extension be added without editing unrelated stable logic? OCP does not mean never modify existing code or require an interface for every feature.
- **LSP:** Do implementations preserve behavioural contracts, including lifecycle, error, and state semantics?
- **ISP:** Are consumers forced to depend on unused methods? Split contracts only where real coupling is reduced.
- **DIP:** Do high-level gameplay rules depend on low-level rendering/browser implementations? Add ports where they protect a meaningful boundary.
- **Cohesion/coupling:** Are related state and behaviour together? Are dependencies explicit and narrow?
- **Information hiding:** Are internal collections and mutable state unnecessarily exposed?
- **Single source of truth:** Is each authoritative mutable state owned in one place?

Do not report a SOLID violation solely because a class is large or an interface is absent. Show the concrete responsibility, dependency, or substitution problem.

### 6.3 Small, focused code

Prefer small, cohesive functions and modules with clear names and contracts.

- Keep methods focused on one understandable operation.
- Extract functions when they create a meaningful name, isolate a rule, remove duplication, or clarify control flow.
- Avoid arbitrary line-count limits.
- Avoid splitting cohesive algorithms into tiny functions that make execution harder to follow.
- Avoid giant context objects that hide excessive dependencies.
- Avoid replacing one large class with many miniature classes sharing mutable state and calling each other constantly.
- Keep domain decisions close to the state and rules they govern.
- Separate orchestration from detailed algorithms where clarity improves.
- Remove obsolete code after verifying it has no required consumer.
- Do not preserve old implementations merely because they exist. Preserve required behaviour, data, and external contracts—not unnecessary legacy structure.

### 6.4 Error handling and invariants

- Validate untrusted data at boundaries: saves, worker messages, content definitions, browser APIs, and external inputs.
- Fail clearly when required invariants break.
- Do not silently convert impossible states into plausible gameplay state.
- Do not swallow errors without a recovery policy.
- Use explicit result/error contracts where callers distinguish expected failure from exceptional failure.
- Keep retries bounded and safe; do not repeat non-idempotent progression/resource operations blindly.
- Ensure cleanup runs after partial initialization failure.

## 7. Game Performance and Memory Requirements

Performance work must be grounded in measured workloads and actual runtime behaviour.

### 7.1 Hot-path discipline

Identify whether code runs per frame, fixed tick, entity, projectile, collision, or render.

For hot paths inspect:
- Temporary object and array creation.
- Closures/iterator allocations where material.
- Vector, quaternion, matrix, raycaster, and geometry reuse.
- Repeated lookups, sorting, filtering, and full collection scans.
- Cache locality and data layout for large entity populations.
- Branch-heavy loops and redundant calculations.
- Work repeated at render rate when fixed-step or lower-frequency scheduling is sufficient.
- Unbounded queues, event backlogs, and per-frame diagnostic work.

Do not impose blanket zero-allocation rules. Establish budgets for measured hot paths and verify improvements with profiling.

### 7.2 Pools and resource reuse

For every pool define:
- What is pooled and why.
- Capacity and exhaustion behaviour.
- Reset fields and invariants.
- Ownership and return conditions.
- Double-release and stale-reference protection.
- Whether pooled objects can escape their intended lifetime.
- Metrics for active, free, created, dropped, and peak objects.

A pool returning stale state is worse than a small allocation cost.

### 7.3 Bounded work

Set explicit bounds where input/entity counts can grow:
- Entities and projectiles.
- AI update scheduling and budgets.
- Navigation requests.
- Event queue capacity.
- VFX/audio voice limits.
- Worker message backlog.
- Explosion chain depth.
- Debug/telemetry sampling.
- World generation limits.

Define behaviour when a budget is exhausted. Do not silently drop critical gameplay operations without an intentional policy.

### 7.4 Performance verification

For hot-path or data-layout changes:
- Capture a baseline.
- Use representative entity counts and device conditions.
- Measure CPU time, allocations/GC, memory, and frame-time distribution as relevant.
- Compare equivalent workloads.
- Record results and trade-offs.
- Do not claim performance improvements from code appearance alone.

## 8. Gameplay Content and Extensibility

New weapons, enemies, vehicles, missions, attachments, squad roles, interactables, and modes should extend the system without unrelated rewrites.

Before adding an extension mechanism, identify:
- Which dimension actually varies.
- Whether content is data-driven, behaviour-driven, or both.
- Shared versus specific rules.
- Validation/default behaviour for incomplete definitions.
- Compatibility with saved data and existing content IDs.
- Handling of unsupported or removed content.
- Whether extension is internal code, configuration, or a genuine plugin boundary.

Prefer typed registries and immutable definitions where suitable. Keep per-instance mutable state separate from shared definitions.

Do not build a generic plugin framework without a concrete requirement.

## 9. Testing Strategy: Prove the Game Still Works

Tests must validate behaviour and invariants, not merely implementation details.

### 9.1 Test layers

Use the appropriate combination of:
- Unit tests for deterministic rules and algorithms.
- Contract tests for ports, adapters, workers, and data boundaries.
- Integration tests for collaboration and lifecycle workflows.
- Architecture fitness tests for dependency direction, cycles, ownership, and forbidden imports.
- Regression tests for previously fixed bugs and gameplay behaviour.
- End-to-end tests for actual user flows and responsive interaction.
- Performance tests for measured hot paths and scaling-sensitive systems.

### 9.2 Lifecycle test matrix

For each major runtime/mission subsystem consider:
- Construct and use.
- Construct and fail partway through.
- Start mission, cancel load, then start another.
- Start, complete, and unload.
- Start, pause, resume, and complete.
- Start, restart in place, and compare with full reconstruction.
- Repeated restart and unload cycles.
- Dispose while asynchronous work is pending.
- Dispose twice if the public contract promises idempotence.
- Verify listeners, workers, timers, animation frames, GPU resources, and subscriptions are released.

### 9.3 Regression quality

Assert externally meaningful behaviour where possible. Avoid tests that only assert a private helper was called or a class exists. Do not weaken/delete a failing test merely to make a refactor pass. If an old test encodes obsolete behaviour, document the replacement invariant and add a better test.

### 9.4 Architecture fitness

Tests must check real boundaries and dependency paths. Review allowlists and exceptions; each needs a reason, owner, and removal condition.

Do not hide imports behind broad barrels, dynamic imports, or service locators merely to pass architecture tests.

## 10. Refactoring and Migration Rules

### 10.1 Refactor by behaviour and ownership

For each extraction:
1. Identify existing behaviour and public contract.
2. Map callers, state mutations, and resource ownership.
3. Define target responsibility and dependency direction.
4. Add/improve tests around current behaviour.
5. Extract one coherent responsibility.
6. Update construction and ownership explicitly.
7. Remove the old path after all consumers migrate.
8. Verify repeated lifecycle and failure scenarios.
9. Review dependency graph and resulting smells.

### 10.2 No parallel architecture islands

Do not introduce a new simulation, lifecycle, event, rendering, or resource architecture that production code does not actually use.

A migration is incomplete if old and new paths are both authoritative, the new abstraction is only exercised by tests, production still calls the old implementation, state is copied between parallel managers without a clear owner, or a shim has no real consumer.

Use a deliberate cutover plan. Keep temporary adapters only for real staged migrations, with documented removal conditions.

### 10.3 Preserve behaviour, not accidental structure

Preserve required gameplay behaviour, save compatibility, public contracts, visual/audio expectations, and resource safety.

Do not retain dead code, old class boundaries, obsolete methods, or duplicated implementations merely to avoid change.

### 10.4 No arbitrary refactor targets

Do not optimize for fixed lines per file, fixed class count, fixed pattern count, target interface percentage, or a predetermined architecture diagram.

Optimize for cohesive responsibilities, explicit ownership, understandable dependencies, reliable behaviour, and measured runtime quality.

## 11. Required Architecture Audit Deliverables

For a major subsystem redesign or God Object decomposition, provide these deliverables before implementation unless the user explicitly requests immediate implementation:

1. **Current-state map:** Responsibilities, call graph, dependencies, mutable state, lifetimes, and update frequencies.
2. **File inventory:** Relevant files, purpose, consumers, and proposed action; include size where useful.
3. **Bug/risk register:** Confirmed bugs, critical risks, design weaknesses, smells, unknowns, severity, evidence, and reproduction scenarios.
4. **Gameplay edge-case matrix:** Relevant scenarios, expected outcomes, current behaviour, test coverage, and gaps.
5. **Pattern decision matrix:** Patterns considered, chosen/rejected, reasons, alternatives, and trade-offs.
6. **Architecture proposal:** Modules, ports, adapters, ownership, lifecycle, data flow, and dependency direction.
7. **SOLID/smell audit:** Concrete violations or risks and proposed corrections.
8. **Performance assessment:** Hot paths, memory/resource concerns, baseline evidence, and optimization hypotheses.
9. **Migration plan:** Ordered, reviewable batches with cutover and deletion steps.
10. **Verification plan:** Tests, architecture checks, build, E2E, lifecycle, and performance evidence.
11. **Open questions:** Unknowns requiring investigation or user/product decisions.

For each implementation batch report what changed and why, behaviours/edge cases covered, old code removed, tests and commands actually run, and remaining risks/gaps.

## 12. Severity and Prioritization

Prioritize by actual impact and likelihood, not file size or architectural fashion.

- **P0 — Critical:** Data/progression corruption, unrecoverable runtime failure, severe lifecycle leak, game-breaking exploit, or widespread crash/blocker.
- **P1 — High:** Major gameplay flow broken, repeated mission transition failure, core combat/input/AI/physics failure, or severe performance degradation.
- **P2 — Medium:** Subsystem defect, recoverable edge-case failure, significant maintainability risk, or limited device/platform issue.
- **P3 — Low:** Local smell, minor inconsistency, low-impact cleanup, or non-blocking maintainability improvement.

For each priority explain impact, reproduction conditions, affected users/gameplay, and confidence. Do not inflate priority to force a preferred refactor.

## 13. Definition of Done for Game Changes

A significant game change is not done until:
- Relevant code and callers were inspected.
- Intended gameplay behaviour and invariants are explicit.
- Relevant edge cases have been considered and tested.
- State ownership and object/resource lifetimes are clear.
- Pattern and architecture choices have reasoned justification where applicable.
- Relevant SOLID principles and code smells have been reviewed.
- No new God Object, parallel architecture island, unnecessary abstraction, or hidden service locator was introduced.
- Existing required behaviour and save/public contracts remain valid.
- Applicable tests, architecture checks, typecheck/lint, build, and E2E checks have run.
- Performance claims have evidence.
- Obsolete code and temporary migration paths are removed or have documented removal conditions.
- Remaining unknowns and risks are stated honestly.

## 14. Canonical Project Verification Commands

The repository's actual scripts are authoritative. Verify `package.json` before running or changing this list.

The currently documented project gates are:

```bash
bun run lint
bun run test:arch
bun run test
bun run build
bun run test:e2e
```

Run focused tests during development, then required full gates for the completed batch. Report failures accurately; do not hide, skip, or claim success for commands that did not run.

---

## Final Operating Principle

Think like a gameplay engineer, systems engineer, and software architect together.

For every important change ask:
1. What can go wrong during real gameplay?
2. Which state is authoritative, and who owns it?
3. What happens at boundaries, interruptions, retries, and lifecycle transitions?
4. Which pattern or simpler approach best solves this actual problem?
5. Why are the alternatives less suitable?
6. Does this improve cohesion and reduce coupling, or merely move complexity?
7. What are the CPU, memory, allocation, and resource-lifetime costs?
8. How will we prove the game still behaves correctly?

**Build the game first. Use architecture and patterns to protect gameplay, not to decorate the codebase.**
