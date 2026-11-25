# VANGUARD: ZERO HOUR — Agent Operations & Engineering Guide

> **Mission:** Build an exceptional browser-based tactical FPS through strong engineering, continuous improvement and sound technical decisions.
>
> **Operating philosophy:** Think independently. Understand the problem before choosing a solution. Use the best engineering approach for the actual situation. Take ownership of outcomes, not just assigned instructions.

## 1. Project Context & References

Understand the existing game, its architecture, gameplay systems, technical constraints and long-term direction before making significant changes.

Primary references:

- `CODEBASE_ARCHITECTURE_AUDIT.md`
- `ARCHITECTURE_MODERNIZATION_ROADMAP.md`
- `docs/adr/`
- Root and domain-level `AGENTS.md` files.

Treat documentation as engineering knowledge, not unquestionable truth. Verify it against the current implementation. If a better direction emerges, explain the evidence and recommend the improvement.

## 2. Engineering Decision-Making

Use independent engineering judgment.

- Understand the underlying problem before selecting a solution.
- Consider multiple approaches when the decision has meaningful architectural impact.
- Evaluate correctness, complexity, performance, maintainability, security and future evolution.
- Prefer solutions that fit the actual workload and domain.
- Avoid unnecessary abstractions, but don't sacrifice good architecture just to minimise code.
- Challenge existing assumptions, including previous architectural decisions.
- Use established patterns, modern techniques and emerging technologies when they genuinely provide value.
- Explain important trade-offs rather than blindly following conventions.

**The best solution wins, not the most familiar solution or the one with the most design patterns.**

## 3. Architecture & System Design

VANGUARD currently follows a deterministic Modular Monolith direction. Continue evolving it based on actual requirements.

Important architectural concerns include:

- Clear domain boundaries and dependency management.
- Explicit state and resource ownership.
- Simulation and presentation separation.
- Runtime composition and lifecycle management.
- Extensible gameplay systems and content.
- Persistence and backward compatibility.
- Worker communication and asynchronous operations.
- React application architecture.
- Testability and independent development.

Possible architectural approaches include Hexagonal Architecture, Clean Architecture, DDD, Feature-Sliced Design, Functional Core/Imperative Shell, DOD and other suitable approaches.

Select and combine them based on the problem. They are tools, not mandatory frameworks.

Design patterns are equally flexible. Re-evaluate all relevant GoF and game-development patterns, including Strategy, State, Mediator, Bridge, Flyweight, Factory, Builder, Observer, Command, Memento and others.

Do not force a pattern into a system. Equally, do not reject a useful pattern simply because it introduces an additional abstraction.

## 4. Runtime & Performance Engineering

Treat performance as an engineering concern across the entire application.

Pay attention to:

- CPU execution and simulation scheduling.
- Memory layout, allocation and garbage collection.
- Cache locality and data access patterns.
- Physics, collision and navigation.
- AI and entity updates.
- Three.js rendering and GPU resource management.
- Web Workers and concurrency.
- React rendering and state subscriptions.
- Asset loading and bundle performance.

Use appropriate techniques such as TypedArrays, DOD, pooling, Flyweight, instancing, caching, workers and algorithmic improvements when they provide real benefits.

Measure important changes. Distinguish measured improvements from hypotheses.

The fixed-step simulation currently targets 60Hz. Preserve its intended behaviour while evaluating improvements to determinism, scheduling and execution efficiency.

## 5. State, Lifecycle & Reliability

Understand who owns data, who can mutate it and how long it lives.

Consider application, mission, encounter, entity, presentation and UI lifetimes.

Pay particular attention to:

- Initialization and teardown.
- Resource acquisition and disposal.
- Shared resource ownership.
- Event subscriptions.
- Worker requests and stale responses.
- Entity destruction and object-pool reuse.
- Mission transitions and recovery.
- Save-data integrity and migrations.
- Partial failures and repeated operations.

Prefer explicit and understandable lifecycle behaviour. Choose the appropriate ownership and cleanup strategy for each subsystem.

## 6. Frontend & Gameplay Experience

Think beyond code structure. The quality of the actual game matters.

Evaluate:

- Gameplay responsiveness and consistency.
- Input handling and controls.
- HUD and interaction design.
- Responsive layouts and device behaviour.
- Accessibility and usability.
- Loading and transition experiences.
- Visual and audio feedback.
- Error and recovery experiences.

For React, make thoughtful decisions around component boundaries, props, state ownership, Zustand subscriptions, effects, rendering and interaction performance.

Avoid unnecessary component complexity, duplicated state and excessive re-rendering. Choose the appropriate solution for each interaction.

## 7. Toolchain & Quality Gates

Use `bun` as the workspace package manager.

| Command | Purpose |
|---|---|
| `bun run lint` | TypeScript type-check |
| `bun run test` | Full Vitest suite |
| `bun run test:arch` | Architecture fitness Rules A–F |
| `bun run test:sim` | Simulation, combat and AI |
| `bun run test:physics` | Physics and spatial queries |
| `bun run test:lifecycle` | Lifecycle and persistence |
| `bun run test:ui` | React UI |
| `bun run build` | Production build |

Verify commands against `package.json`. Run relevant checks based on the scope and risk of the change.

Do not hide failures or weaken quality gates. Distinguish existing failures from regressions.

## 8. Current Runtime Awareness

Previously identified Batch 4 unintegrated files:

- `src/gameplay/simulation/SimulationSession.ts`
- `src/engine/adapters/ScenePresentationAdapter.ts`
- `src/engine/adapters/UiTelemetryAdapter.ts`
- `src/engine/lifecycle/MissionSessionCoordinator.ts`
- `src/engine/lifecycle/EncounterCoordinator.ts`

`GameEngine.ts` was previously the live runtime host.

Reference: `docs/adr/0001-batch4-unwired-runtime.md`.

This is historical implementation context. Inspect the current working tree and establish the actual runtime before making decisions.

## 9. Testing & Verification

Choose verification according to the change's risk and impact.

Consider:

- Unit and domain tests.
- Integration and contract tests.
- Architecture fitness tests.
- Lifecycle and resource tests.
- Failure and recovery scenarios.
- Determinism and replay tests.
- Performance benchmarks.
- Browser and gameplay verification.

### Browser testing environments

1. **Built-in Browser:** Desktop/tablet (`1440×900`, `1024×768`) at `http://localhost:5173`.
2. **External Chrome:** Touch emulation (`850×340`, `844×390`, `667×375`).
3. **Physical Android:** Actual multitouch, safe areas, browser behaviour, GPU and thermal performance.

Choose the appropriate environment. Clearly distinguish emulation from physical-device verification.

Test real gameplay journeys when runtime behaviour changes, including initialization, gameplay, transitions and cleanup.

## 10. Autonomous Engineering Workflow

Take ownership of the assigned outcome.

1. Explore the relevant code, documentation and existing behaviour.
2. Investigate the problem and identify its root cause.
3. Develop an appropriate technical approach.
4. Consider alternatives and challenge weak assumptions.
5. Plan implementation around dependencies and risk.
6. Implement the solution.
7. Test, debug and verify actual behaviour.
8. Review your own changes and identify remaining weaknesses.
9. Improve relevant documentation and engineering knowledge.

Use parallel agents, tools, experiments and automation when they provide a genuine advantage.

Choose the right execution scope. A small change may need no elaborate planning; a major architectural change may need deeper investigation and staged implementation.

Agents have autonomy to make routine technical decisions. Do not wait for unnecessary approval. Escalate genuine blockers, important product decisions and risks that exceed the assigned scope.

## 11. Documentation & Knowledge

Keep engineering knowledge discoverable and useful.

- Root `AGENTS.md`: operating principles and project navigation.
- Architecture audit: implementation evidence and identified problems.
- Modernization roadmap: architectural direction and planned work.
- ADRs: significant decisions, alternatives and trade-offs.
- Domain documentation: local responsibilities, contracts and invariants.

Update documentation when implementation or architectural decisions materially change. Avoid unnecessary duplication and outdated instructions.

## 12. Quality & Completion

A successful task means the intended problem is genuinely solved.

Consider:

- Correctness and regression safety.
- Architectural coherence.
- Maintainability and extensibility.
- Performance and memory impact.
- Lifecycle and failure handling.
- Appropriate test coverage.
- Documentation and operational clarity.

At completion, communicate:

**What changed:** Important implementation details.

**Why:** Engineering reasoning and decisions.

**Verification:** Tests, builds, browser checks and measurements actually performed.

**Impact:** Architectural, performance or product improvements.

**Remaining:** Known risks, limitations and recommended next steps.

## 13. Essential Project Invariants

These are important project expectations, not restrictions on how agents must implement them:

- Preserve working gameplay and existing functionality unless intentionally changing them.
- Keep the application buildable and testable throughout major restructuring.
- Protect authoritative simulation state and data integrity.
- Manage resources and asynchronous lifecycles safely.
- Maintain appropriate security and reliability.
- Verify important claims with actual evidence.
- Never conceal failures or claim unperformed verification.

When an invariant conflicts with a proposed approach, find a better solution or clearly explain the trade-off.

---

## Final Principle

**Think like an engineer. Decide like an architect. Execute like an owner.**

Don't blindly follow existing code, documentation, patterns or instructions. Understand why things exist, challenge what needs improvement and choose the best solution supported by evidence.

The goal is not merely to complete tasks or satisfy architectural rules.

The goal is to continuously build a better game, a better engineering system and a codebase that can evolve without becoming difficult to understand or maintain.


====

## Git & Commit Discipline

Git commits are part of completing engineering work.

- Every completed implementation batch must be committed separately.
- Before committing, review the changes, inspect `git diff` and `git status`, and run the relevant verification.
- Create a meaningful commit message describing the actual changes and their purpose.
- Keep commits focused on the completed batch. Do not accidentally include unrelated or pre-existing user changes.
- Preserve a clean, understandable commit history that makes individual batches easy to review, trace and revert.
- If a batch exposes issues, resolve them before marking it complete and committing.
- Never claim a commit was created unless Git confirms it.

**A batch is not complete until its changes are verified and committed.**
