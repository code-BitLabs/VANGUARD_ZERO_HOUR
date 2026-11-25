import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '../../..');
const SRC_ROOT = path.join(ROOT, 'src');

function toRel(p: string): string {
  return path.relative(ROOT, p).replace(/\\/g, '/');
}

function walkSourceFiles(dir: string): string[] {
  let results: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'dist' && entry.name !== '.git') {
        results = results.concat(walkSourceFiles(full));
      }
    } else if (/\.(tsx?|jsx?)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function resolveImport(srcAbs: string, spec: string, fileSet: Set<string>): string | null {
  const cleanSpec = spec.replace(/^[a-z]+:/, '');
  let base: string;
  if (cleanSpec.startsWith('@/')) {
    base = path.resolve(ROOT, cleanSpec.slice(2));
  } else if (cleanSpec.startsWith('.')) {
    base = path.resolve(path.dirname(srcAbs), cleanSpec);
  } else {
    return null;
  }

  for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx']) {
    const candidate = base + ext;
    if (fileSet.has(candidate)) return toRel(candidate);
  }
  return null;
}

const IMPORT_EXPORT_RE =
  /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
const WORKER_IMPORT_RE = /new\s+Worker\s*\(\s*new\s+URL\s*\(\s*['"]([^'"]+)['"]/g;

function extractModuleSpecifiers(absPath: string): string[] {
  const raw = fs.readFileSync(absPath, 'utf8');
  // Strip block and line comments so commented-out imports do not trigger false positives
  const stripped = raw.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  const specs: string[] = [];
  for (const match of stripped.matchAll(IMPORT_EXPORT_RE)) {
    if (match[1]) specs.push(match[1]);
  }
  for (const match of stripped.matchAll(DYNAMIC_IMPORT_RE)) {
    if (match[1]) specs.push(match[1]);
  }
  for (const match of stripped.matchAll(WORKER_IMPORT_RE)) {
    if (match[1]) specs.push(match[1]);
  }
  return specs;
}

type Layer =
  | 'schemas'
  | 'data'
  | 'core'
  | 'assets'
  | 'effects'
  | 'audio'
  | 'campaign'
  | 'physics'
  | 'gameplay'
  | 'world'
  | 'navigation'
  | 'engine'
  | 'rendering'
  | 'storage'
  | 'stores'
  | 'ui'
  | 'workers'
  | 'root';

function getLayer(relPath: string): Layer {
  const parts = relPath.split('/');
  const top = parts[1];

  if (top === 'schemas') return 'schemas';
  if (top === 'data') return 'data';
  if (top === 'core') return 'core';
  if (top === 'assets') return 'assets';
  if (top === 'effects') return 'effects';
  if (top === 'audio') return 'audio';
  if (top === 'campaign') return 'campaign';
  if (top === 'physics') return 'physics';
  if (top === 'gameplay') return 'gameplay';
  if (top === 'world') return 'world';
  if (top === 'navigation') return 'navigation';
  if (top === 'engine') return 'engine';
  if (top === 'rendering') return 'rendering';
  if (top === 'storage') return 'storage';
  if (top === 'stores') return 'stores';
  if (top === 'ui') return 'ui';
  if (top === 'workers') return 'workers';
  return 'root';
}

/**
 * Phase 0/1 Baseline cross-layer violations.
 * Monotonic ratchet allowlist: each item will be retired in its designated modernization phase.
 */
const SCHEMA_TO_DATA_ALLOWLIST = new Set<string>([]);

const STORES_TO_GAMEPLAY_ALLOWLIST = new Set<string>([
  'src/stores/gameSessionStore.ts -> src/gameplay/combat/CombatTelemetryRecorder.ts',
  'src/stores/gameSessionStore.ts -> src/gameplay/diagnostics/PlaytestTelemetrySummary.ts',
]);

const RENDERING_TO_ENGINE_ALLOWLIST = new Set<string>([
  'src/rendering/GraphicsAdaptiveCoordinator.ts -> src/engine/GameLoop.ts',
  'src/rendering/GraphicsAdaptiveCoordinator.ts -> src/engine/telemetry/PerformanceGovernor.ts',
  'src/rendering/GraphicsAdaptiveCoordinator.ts -> src/engine/telemetry/PerformanceMonitor.ts',
  'src/rendering/Renderer.ts -> src/engine/telemetry/PerformanceGovernor.ts',
]);

const ENGINE_TO_STORES_ALLOWLIST = new Set<string>([
  'src/engine/GameEngine.ts -> src/stores/audioSettingsStore.ts',
  'src/engine/GameEngine.ts -> src/stores/gameSessionStore.ts',
  'src/engine/GameEngine.ts -> src/stores/missionSelectionStore.ts',
  'src/engine/GameEngine.ts -> src/stores/progressionStore.ts',
  'src/engine/GameEngine.ts -> src/stores/settingsStore.ts',
  'src/engine/GameEngine.ts -> src/stores/uiStore.ts',
  'src/engine/lifecycle/MissionLifecycleLoader.ts -> src/stores/gameSessionStore.ts',
  'src/engine/lifecycle/MissionLifecycleLoader.ts -> src/stores/settingsStore.ts',
  'src/engine/telemetry/PerformanceMonitor.ts -> src/stores/gameSessionStore.ts',
  'src/rendering/GraphicsAdaptiveCoordinator.ts -> src/stores/settingsStore.ts',
  'src/rendering/GraphicsAdaptiveCoordinator.ts -> src/stores/uiStore.ts',
]);

const UI_BOUNDARY_ALLOWLIST = new Set<string>([
  'src/ui/features/debug/CombatDebugOverlay.tsx -> src/gameplay/combat/CombatTelemetryRecorder.ts',
  'src/ui/features/debug/CombatDebugOverlay.tsx -> src/gameplay/diagnostics/DiagnosticExporter.ts',
  'src/ui/features/debug/CombatDebugTabs.tsx -> src/gameplay/combat/CombatTelemetryRecorder.ts',
  'src/ui/features/debug/CombatDebugTabs.tsx -> src/gameplay/diagnostics/DiagnosticExporter.ts',
  'src/ui/features/hud/GameHUD.tsx -> src/gameplay/squad/SquadIntentRouter.ts',
  'src/ui/features/hud/HudSlices.tsx -> src/gameplay/vehicles/VehicleCameraRig.ts',
  'src/ui/features/hud/HudSlices.tsx -> src/gameplay/squad/SquadIntentRouter.ts',
  'src/ui/features/hud/MobileSquadCommandStrip.tsx -> src/gameplay/squad/SquadIntentRouter.ts',
  'src/ui/features/hud/SquadCommandHud.tsx -> src/gameplay/squad/SquadIntentRouter.ts',
  'src/ui/features/overlays/HowToPlayModal.tsx -> src/gameplay/interactables/TacticalGuidanceSystem.ts',
  'src/ui/features/overlays/Overlays.tsx -> src/gameplay/squad/SquadDialogueDirector.ts',
  'src/ui/features/settings/HardwareQaModal.tsx -> src/gameplay/diagnostics/HardwareReadinessHarness.ts',
  'src/ui/features/touch/MobileTouchControls.tsx -> src/gameplay/squad/SquadIntentRouter.ts',
]);

describe('Architecture Fitness Gates (Rules A, A2, B, C, E, F)', () => {
  const absFiles = walkSourceFiles(SRC_ROOT);
  const fileSet = new Set(absFiles);
  const graph = new Map<string, string[]>();
  const rawSpecifiers = new Map<string, string[]>();

  for (const abs of absFiles) {
    const rel = toRel(abs);
    const specs = extractModuleSpecifiers(abs);
    rawSpecifiers.set(rel, specs);
    const resolved: string[] = [];
    for (const s of specs) {
      const target = resolveImport(abs, s, fileSet);
      if (target) resolved.push(target);
    }
    graph.set(rel, resolved);
  }

  it('Rule A: enforces strict layer dependency direction and isolates schemas/campaign/rendering', () => {
    const violations: string[] = [];

    for (const [src, targets] of graph.entries()) {
      const srcLayer = getLayer(src);
      for (const dst of targets) {
        const dstLayer = getLayer(dst);
        let isViolation = false;

        // Schemas: can only import schemas
        if (srcLayer === 'schemas' && dstLayer !== 'schemas') {
          const edge = `${src} -> ${dst}`;
          if (!SCHEMA_TO_DATA_ALLOWLIST.has(edge)) {
            isViolation = true;
          }
        }
        // Data: can only import schemas and data
        else if (srcLayer === 'data' && (dstLayer !== 'schemas' && dstLayer !== 'data')) {
          isViolation = true;
        }
        // Campaign (Layer 2B): can only import schemas, data, core, assets, campaign (0 three, physics, gameplay, stores, ui)
        else if (
          srcLayer === 'campaign' &&
          (dstLayer === 'gameplay' ||
            dstLayer === 'physics' ||
            dstLayer === 'world' ||
            dstLayer === 'engine' ||
            dstLayer === 'rendering' ||
            dstLayer === 'stores' ||
            dstLayer === 'ui')
        ) {
          isViolation = true;
        }
        // Core, Assets, Audio, Effects: cannot import upper gameplay/engine/stores/ui layers
        else if (
          (srcLayer === 'core' || srcLayer === 'assets' || srcLayer === 'audio' || srcLayer === 'effects') &&
          (dstLayer === 'gameplay' ||
            dstLayer === 'engine' ||
            dstLayer === 'rendering' ||
            dstLayer === 'stores' ||
            dstLayer === 'ui')
        ) {
          // Dedicated Web Worker entrypoints (*.worker.ts) may be imported by audio/core bridges
          if (!(srcLayer === 'audio' && dst.endsWith('.worker.ts'))) {
            isViolation = true;
          }
        }
        // Physics: cannot import gameplay/engine/stores/ui
        else if (
          srcLayer === 'physics' &&
          (dstLayer === 'gameplay' ||
            dstLayer === 'engine' ||
            dstLayer === 'rendering' ||
            dstLayer === 'stores' ||
            dstLayer === 'ui')
        ) {
          isViolation = true;
        }
        // Gameplay: cannot import engine/rendering/stores/ui
        else if (
          srcLayer === 'gameplay' &&
          (dstLayer === 'engine' || dstLayer === 'rendering' || dstLayer === 'stores' || dstLayer === 'ui')
        ) {
          isViolation = true;
        }
        // Stores: cannot import gameplay (except explicit ratchet allowlist)
        else if (srcLayer === 'stores' && dstLayer === 'gameplay') {
          const edge = `${src} -> ${dst}`;
          if (!STORES_TO_GAMEPLAY_ALLOWLIST.has(edge)) {
            isViolation = true;
          }
        }
        // Rendering: cannot import engine host (except Phase 4 ratchet allowlist), or ui
        else if (srcLayer === 'rendering' && (dstLayer === 'engine' || dstLayer === 'ui')) {
          const edge = `${src} -> ${dst}`;
          if (!RENDERING_TO_ENGINE_ALLOWLIST.has(edge)) {
            isViolation = true;
          }
        }
        // Storage: cannot import gameplay/world/engine/rendering/stores/ui
        else if (
          srcLayer === 'storage' &&
          (dstLayer === 'gameplay' ||
            dstLayer === 'world' ||
            dstLayer === 'engine' ||
            dstLayer === 'rendering' ||
            dstLayer === 'stores' ||
            dstLayer === 'ui')
        ) {
          isViolation = true;
        }
        // Navigation: cannot import gameplay/world/engine/rendering/stores/ui
        else if (
          srcLayer === 'navigation' &&
          (dstLayer === 'gameplay' ||
            dstLayer === 'world' ||
            dstLayer === 'engine' ||
            dstLayer === 'rendering' ||
            dstLayer === 'stores' ||
            dstLayer === 'ui')
        ) {
          isViolation = true;
        }
        // World: cannot import gameplay/engine/stores/ui
        else if (
          srcLayer === 'world' &&
          (dstLayer === 'gameplay' ||
            dstLayer === 'engine' ||
            dstLayer === 'stores' ||
            dstLayer === 'ui')
        ) {
          isViolation = true;
        }
        // Engine: cannot import UI
        else if (srcLayer === 'engine' && dstLayer === 'ui') {
          isViolation = true;
        }

        if (isViolation) {
          violations.push(`${src} -> ${dst}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('Rule A2: enforces engine->stores adapter boundary and ui->gameplay intent boundary', () => {
    const engineStoreViolations: string[] = [];
    const uiGameplayViolations: string[] = [];

    for (const [src, targets] of graph.entries()) {
      const srcLayer = getLayer(src);

      for (const dst of targets) {
        const dstLayer = getLayer(dst);
        if ((srcLayer === 'engine' || srcLayer === 'rendering') && !src.includes('/adapters/')) {
          if (dstLayer === 'stores') {
            const edge = `${src} -> ${dst}`;
            if (!ENGINE_TO_STORES_ALLOWLIST.has(edge)) {
              engineStoreViolations.push(edge);
            }
          }
        } else if (srcLayer === 'ui' && dstLayer === 'gameplay') {
          const edge = `${src} -> ${dst}`;
          if (!UI_BOUNDARY_ALLOWLIST.has(edge)) {
            uiGameplayViolations.push(edge);
          }
        }
      }
    }

    expect(engineStoreViolations).toEqual([]);
    expect(uiGameplayViolations).toEqual([]);
  });

  it('Rule B: maintains strictly zero static circular dependencies (value & import type)', () => {
    let index = 0;
    const indices = new Map<string, number>();
    const lowlink = new Map<string, number>();
    const stack: string[] = [];
    const onStack = new Set<string>();
    const cycles: string[][] = [];

    const strongConnect = (v: string) => {
      indices.set(v, index);
      lowlink.set(v, index);
      index += 1;
      stack.push(v);
      onStack.add(v);

      for (const w of graph.get(v) ?? []) {
        if (!indices.has(w)) {
          strongConnect(w);
          lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
        } else if (onStack.has(w)) {
          lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
        }
      }

      if (lowlink.get(v) === indices.get(v)) {
        const scc: string[] = [];
        while (true) {
          const w = stack.pop()!;
          onStack.delete(w);
          scc.push(w);
          if (w === v) break;
        }
        if (scc.length > 1) {
          cycles.push(scc.sort());
        }
      }
    };

    for (const node of graph.keys()) {
      if (!indices.has(node)) {
        strongConnect(node);
      }
    }

    expect(cycles).toEqual([]);
  });

  it('Rule C: keeps src/workers/* isolated from three, react, zustand, and src/stores/*', () => {
    const workerViolations: string[] = [];
    for (const [src, specs] of rawSpecifiers.entries()) {
      if (!src.startsWith('src/workers/')) continue;
      for (const spec of specs) {
        if (
          spec === 'three' ||
          spec.startsWith('three/') ||
          spec === 'react' ||
          spec.startsWith('react/') ||
          spec === 'zustand' ||
          spec.startsWith('zustand/') ||
          spec.includes('/stores/')
        ) {
          workerViolations.push(`${src} imports forbidden module "${spec}"`);
        }
      }
    }
    expect(workerViolations).toEqual([]);
  });

  it('Rule E: ensures no files reside in generic anti-pattern dumping grounds or use *Shared.ts anti-patterns', () => {
    const dumpViolations: string[] = [];
    const forbiddenPattern = /^src\/(utils|helpers|common|shared)\//i;
    for (const file of absFiles) {
      const rel = toRel(file);
      if (forbiddenPattern.test(rel)) {
        dumpViolations.push(`File ${rel} is inside a forbidden generic dumping ground directory`);
      }
      if (rel.endsWith('Shared.ts') && rel !== 'src/world/MapBuilderShared.ts') {
        dumpViolations.push(`File ${rel} violates anti-dumping naming (*Shared.ts prohibited; use domain-specific naming)`);
      }
    }
    expect(dumpViolations).toEqual([]);
  });

  it('Rule F: enforces simulation determinism (zero Math.random in gameplay/physics/navigation, zero Date.now/performance.now in simulation engine)', () => {
    const simulationFiles = absFiles.filter((f) => {
      const rel = toRel(f);
      return (
        rel.startsWith('src/gameplay/') ||
        rel.startsWith('src/physics/') ||
        rel.startsWith('src/navigation/')
      );
    });
    const mathRandomViolations: string[] = [];
    const clockViolations: string[] = [];

    const simulationEngineFiles = simulationFiles.filter((f) => {
      const rel = toRel(f);
      return (
        !rel.endsWith('SimulationClock.ts') &&
        !rel.endsWith('SimulationRng.ts')
      );
    });

    for (const file of simulationFiles) {
      const rel = toRel(file);
      const content = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      if (/\bMath\.random\s*\(/.test(content)) {
        mathRandomViolations.push(`${rel} contains non-deterministic call to Math.random()`);
      }
    }

    for (const file of simulationEngineFiles) {
      const rel = toRel(file);
      const content = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      if (/\bDate\.now\s*\(/.test(content)) {
        clockViolations.push(`${rel} contains non-deterministic call to Date.now()`);
      }
      if (/\bperformance\.now\s*\(/.test(content)) {
        clockViolations.push(`${rel} contains non-deterministic call to performance.now()`);
      }
    }

    expect(mathRandomViolations).toEqual([]);
    expect(clockViolations).toEqual([]);
  });

  it('Rule G: prohibits ambient static default* backdoors and global test shims in src/gameplay/**', () => {
    const gameplayFiles = absFiles.filter((f) => toRel(f).startsWith('src/gameplay/'));
    const shimViolations: string[] = [];
    const staticDefaultPattern = /static\s+default[A-Za-z0-9_]*\s*[:?=]/;

    for (const file of gameplayFiles) {
      const rel = toRel(file);
      const content = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      if (staticDefaultPattern.test(content)) {
        shimViolations.push(`${rel} contains prohibited static default backdoor`);
      }
    }
    expect(shimViolations).toEqual([]);
  });

  it('Rule H: enforces zero orphan source files (every production source file is reachable from entrypoints or tests)', () => {
    const reachable = new Set<string>();
    for (const targets of graph.values()) {
      for (const t of targets) reachable.add(t);
    }
    // Also include test imports
    const testFiles = absFiles.filter((f) => toRel(f).includes('/tests/'));
    for (const tf of testFiles) {
      for (const s of rawSpecifiers.get(toRel(tf)) ?? []) {
        const t = resolveImport(tf, s, fileSet);
        if (t) reachable.add(t);
      }
    }

    const ENTRYPOINTS = new Set([
      'src/main.tsx',
      'src/App.tsx',
      'src/index.css',
      'src/vite-env.d.ts',
    ]);

    const orphanFiles: string[] = [];
    for (const f of absFiles) {
      const rel = toRel(f);
      if (rel.includes('/tests/')) continue;
      if (rel.startsWith('src/workers/')) continue;
      if (ENTRYPOINTS.has(rel)) continue;
      if (!reachable.has(rel)) {
        orphanFiles.push(rel);
      }
    }

    expect(orphanFiles).toEqual([]);
  });
});
