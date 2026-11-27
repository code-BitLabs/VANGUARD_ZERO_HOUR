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

const SWALLOW_ONLY_CATCH_RE = /catch\s*(?:\([^)]*\))?\s*\{([^}]*)\}/g;

/** Counts catch blocks that discard the failure entirely; comments do not count as a handler. */
function countSwallowedCatches(rawSource: string): number {
  const stripped = rawSource.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  let swallowed = 0;
  for (const match of stripped.matchAll(SWALLOW_ONLY_CATCH_RE)) {
    if (match[1].trim() === '') swallowed++;
  }
  return swallowed;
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

const RENDERING_TO_ENGINE_ALLOWLIST = new Set<string>([]);

const UI_BOUNDARY_ALLOWLIST = new Set<string>([
  'src/ui/features/debug/CombatDebugOverlay.tsx -> src/gameplay/diagnostics/DiagnosticExporter.ts',
  'src/ui/features/debug/tabs/DebugExportTab.tsx -> src/gameplay/diagnostics/DiagnosticExporter.ts',
  'src/ui/features/settings/HardwareQaModal.tsx -> src/gameplay/diagnostics/HardwareReadinessHarness.ts',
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
        // Stores: cannot import gameplay
        else if (srcLayer === 'stores' && dstLayer === 'gameplay') {
          isViolation = true;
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
            engineStoreViolations.push(`${src} -> ${dst}`);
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
      if (rel.endsWith('Shared.ts')) {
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

  it('Rule I: gameplay must not construct render objects (ratchet allowlist)', () => {
    // These files still build meshes/materials/scenes inside gameplay. The count may only go
    // down. Removing an entry requires moving that construction into a rendering-side presenter.
    const RENDER_CONSTRUCTION_ALLOWLIST = new Set<string>([
      'src/gameplay/combat/ExplosiveManager.ts', // C4 preview/blast meshes + blast geometries + Group
      'src/gameplay/combat/ProjectileManager.ts', // projectile meshes + cylinder geometries + Group
      'src/gameplay/simulation/SimulationWorld.ts', // world Scene + view-model Scene + PerspectiveCamera
      'src/gameplay/squad/FriendlyOperatorRigBuilder.ts', // operator rig meshes + box/cylinder geometries + Groups + squad root Group
      'src/gameplay/vehicles/VehicleManager.ts', // vehicle/prewarm-probe Mesh + box geometry
    ]);
    const RENDER_CONSTRUCTION_PATTERN =
      /new\s+THREE\.(Mesh|Scene|PerspectiveCamera|OrthographicCamera|[A-Za-z]*Material|[A-Za-z]*Geometry|Group|Line|Points|Sprite|Texture)\b/;

    const offenders: string[] = [];
    for (const file of absFiles) {
      const rel = toRel(file);
      if (!rel.startsWith('src/gameplay/')) continue;
      const content = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      if (RENDER_CONSTRUCTION_PATTERN.test(content) && !RENDER_CONSTRUCTION_ALLOWLIST.has(rel)) {
        offenders.push(rel);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('Rule J: forbids upward edges from rendering into gameplay internals and from core into physics/effects', () => {
    // Rendering may only reach gameplay through src/gameplay/contracts/**. Core is a shared layer and
    // must not depend on physics or effects. The core clauses carry different policies:
    //   core->effects : zero tolerance
    //   core->physics : one deferred edge, pinned below; any second edge fails
    // Rule A only bans the reverse direction for these pairs, which is why the edges were invisible.
    //
    // workers->physics/navigation is deliberately NOT checked here (ruling R8): src/workers/ holds the
    // navigation solver implementation itself, so those imports are intra-subsystem, not upward
    // dependencies. Forbidding them would ban the module layout rather than a real violation. This is a
    // scoping decision, not an oversight - do not "restore" a worker clause.
    const RENDERING_TO_GAMEPLAY_ALLOWLIST = new Set<string>([
      // Pre-existing edges. The set may only shrink; each entry should move behind a gameplay contract.
      'src/rendering/viewmodels/WeaponViewModels.ts -> src/gameplay/player/FirstPersonAnimationGraph.ts', // per-weapon optic config table
      'src/rendering/viewmodels/WeaponViewModels.ts -> src/gameplay/weapons/WeaponAnimProfiles.ts', // weapon animation profile table
    ]);

    const CORE_TO_PHYSICS_ALLOWLIST = new Set<string>([
      // deferred (Phase 6): move PhysicsWorldDiagnosticsSnapshot into src/schemas so core stops
      // importing physics. Any SECOND core->physics edge must fail this rule.
      'src/core/contracts/telemetry.ts -> src/physics/contracts/PhysicsTypes.ts',
    ]);

    const violations: string[] = [];
    for (const [fromRel, targets] of graph.entries()) {
      for (const toRelPath of targets) {
        if (
          fromRel.startsWith('src/rendering/') &&
          toRelPath.startsWith('src/gameplay/') &&
          !toRelPath.startsWith('src/gameplay/contracts/')
        ) {
          const edge = `${fromRel} -> ${toRelPath}`;
          if (!RENDERING_TO_GAMEPLAY_ALLOWLIST.has(edge)) violations.push(edge);
        }
        if (fromRel.startsWith('src/core/') && /^src\/effects\//.test(toRelPath)) {
          violations.push(`${fromRel} -> ${toRelPath}`);
        }
        if (fromRel.startsWith('src/core/') && /^src\/physics\//.test(toRelPath)) {
          const edge = `${fromRel} -> ${toRelPath}`;
          if (!CORE_TO_PHYSICS_ALLOWLIST.has(edge)) violations.push(edge);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('Rule L: only applyMissionDeployment.ts may call SimulationWorld.configureMission', () => {
    // A second configuration path reintroduces the "forgot to wire X" class while the gate stays green.
    // If this fails, the listed file is a real second path - do not add it to an allowlist.
    const ALLOWED_CALLER = 'src/engine/composition/applyMissionDeployment.ts';
    const violations: string[] = [];

    for (const file of absFiles) {
      const rel = toRel(file);
      if (rel === ALLOWED_CALLER || rel.includes('/tests/')) continue;
      const content = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      if (/\.configureMission\s*\(/.test(content)) violations.push(rel);
    }
    expect(violations).toEqual([]);
  });

  it('Rule M: the count of gameplay methods with no non-test caller may not increase', () => {
    // Known limitation: destructured references and string-keyed dispatch are invisible to this scan.
    // The number is a proxy, not a verdict. It exists to stop the metric getting worse, which is all
    // it is used for. Do not "fix" a rise by raising BASELINE.
    const METHOD_DECL = /^\s+(?:public\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/gm;
    const SKIP = new Set(['constructor', 'if', 'for', 'while', 'switch', 'catch', 'return']);

    const productionSources: string[] = [];
    for (const file of absFiles) {
      const rel = toRel(file);
      if (rel.includes('/tests/')) continue;
      productionSources.push(
        fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      );
    }
    const allProduction = productionSources.join('\n');

    let zeroCaller = 0;
    for (const file of absFiles) {
      const rel = toRel(file);
      if (!rel.startsWith('src/gameplay/') || rel.includes('/tests/')) continue;
      const content = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      let m: RegExpExecArray | null;
      METHOD_DECL.lastIndex = 0;
      while ((m = METHOD_DECL.exec(content)) !== null) {
        const name = m[1];
        if (SKIP.has(name)) continue;
        if (new RegExp(`\\.${name}\\s*\\(`).test(allProduction)) continue;
        zeroCaller++;
      }
    }

    const BASELINE = 162; // measured 2026-11-26; may only decrease
    expect(zeroCaller).toBeLessThanOrEqual(BASELINE);
  });

  it('Rule N: swallow-only catch blocks may not increase (ratchet)', () => {
    // A catch whose body is empty (comments do not count) discards the failure: the player sees nothing and
    // the team cannot diagnose it. Every remaining site has been classified; the count may only go down.
    // Lowering it requires a real handler (log, rethrow, fallback, telemetry) - never deleting the catch
    // itself. Best-effort failures that are genuinely non-fatal go through `ignoreSafely`
    // (src/core/safeIgnore.ts), which counts them per scope and reports each scope once in a dev build.
    const BASELINE = 0; // measured at 2026-11-27; may only decrease
    let swallowed = 0;

    for (const file of absFiles) {
      const rel = toRel(file);
      if (rel.includes('/tests/')) continue;
      swallowed += countSwallowedCatches(fs.readFileSync(file, 'utf8'));
    }

    expect(swallowed).toBeLessThanOrEqual(BASELINE);
  });

  it('Rule N probe: the swallow detector still recognises an empty catch', () => {
    // At BASELINE 0 a silently-broken detector would look identical to a clean codebase. This probe keeps
    // the scanner honest for the three shapes that matter: truly empty, comment-only, and a real handler.
    expect(countSwallowedCatches('try { a(); } catch {}')).toBe(1);
    expect(countSwallowedCatches('try { a(); } catch (e) { /* ignored */ }')).toBe(1);
    expect(countSwallowedCatches('try { a(); } catch (e) { report(e); }')).toBe(0);
  });

  it('Rule O: only the composition root may construct SimulationWorld', () => {
    // SimulationWorld still supplies defaults for omitted deps (Scene, camera, audio, VFX, resources).
    // That is a hidden second composition root: any production caller using it would silently build a
    // parallel stack whose ownership nobody tracks. Tests may construct it bare on purpose; production
    // may not.
    const ALLOWED = 'src/engine/composition/createSimulationStack.ts';
    const violations: string[] = [];

    for (const file of absFiles) {
      const rel = toRel(file);
      if (rel.includes('/tests/') || rel === ALLOWED) continue;
      const content = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      if (/new\s+SimulationWorld\s*\(/.test(content)) violations.push(rel);
    }

    expect(violations).toEqual([]);
  });
});
