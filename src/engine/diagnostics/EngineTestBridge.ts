import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import type { Difficulty } from '@/src/schemas/common.schema';

/**
 * Browser-level E2E bridge for the assembled game.
 *
 * Unit tests construct subsystems directly, which is exactly how ten features shipped dead: every
 * test exercised its own component and none exercised the composition. The Node composition harness
 * covers part of that gap; this bridge lets Playwright deploy a real mission in a real browser, step
 * authoritative fixed ticks, and assert that the seams tick.
 *
 * Gating: the bridge is registered on `window` only for an `?e2e=1` URL **and** only where the build
 * is a developer build or the page is served from loopback. A player session on a deployed origin
 * satisfies neither. See `shouldExposeEngineTestBridge` for why dev-mode alone is not enough.
 */

export interface EngineProbeSnapshot {
  screen: string;
  tickIndex: number;
  elapsedSec: number;
  deploymentMode: string | undefined;
  soloDirectorTickCount: number;
  droneSpawnCount: number;
  proximityEntityCount: number;
  activeProjectiles: number;
  aliveEnemies: number;
  playerAlive: boolean;
  renderCamera: { x: number; y: number; z: number };
  simCamera: { x: number; y: number; z: number };
}

export interface EngineTestBridge {
  startMission(missionId: number, difficulty: Difficulty, mode: DeploymentMode): Promise<void>;
  stepTicks(count: number): void;
  hash(): number;
  probe(): EngineProbeSnapshot;
}

interface PointRead {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Structural read surface of the assembled simulation world. Declared here rather than importing
 * `SimulationWorld` so the bridge stays a leaf: it reads primitives, it does not own or mutate state.
 */
export interface EngineProbeWorldPort {
  readonly clock: { readonly tickIndex: number; readonly elapsedSec: number };
  readonly config: { readonly deploymentMode?: DeploymentMode };
  readonly camera: { readonly position: PointRead };
  readonly player: { readonly alive: boolean };
  readonly enemies: { getActiveCount(): number };
  readonly projectiles: { getActiveCount(): number };
  readonly combatDamage: { collectProximityPositions(): readonly unknown[] };
  readonly probeCounters: { readonly soloDirectorTicks: number; readonly droneSpawns: number };
  computeStateHash(): number;
}

export interface EngineTestBridgeDeps {
  readonly world: EngineProbeWorldPort;
  /** Live renderer camera position; read by reference so the probe never allocates engine objects. */
  readonly renderCameraPosition: PointRead;
  readonly fixedDt: number;
  /** The frame orchestrator's fixed step, including its screen/mission guards. */
  readonly stepFixedTick: (dt: number) => void;
  readonly getScreen: () => string;
  readonly startMission: (
    missionId: number,
    difficulty: Difficulty,
    mode: DeploymentMode
  ) => Promise<void>;
}

export function createEngineTestBridge(deps: EngineTestBridgeDeps): EngineTestBridge {
  const { world } = deps;
  return {
    startMission: (missionId, difficulty, mode) => deps.startMission(missionId, difficulty, mode),

    stepTicks(count: number): void {
      const ticks = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
      for (let i = 0; i < ticks; i++) {
        deps.stepFixedTick(deps.fixedDt);
      }
    },

    hash: () => world.computeStateHash(),

    probe: () => ({
      screen: deps.getScreen(),
      tickIndex: world.clock.tickIndex,
      elapsedSec: world.clock.elapsedSec,
      deploymentMode: world.config.deploymentMode,
      soloDirectorTickCount: world.probeCounters.soloDirectorTicks,
      droneSpawnCount: world.probeCounters.droneSpawns,
      proximityEntityCount: world.combatDamage.collectProximityPositions().length,
      activeProjectiles: world.projectiles.getActiveCount(),
      aliveEnemies: world.enemies.getActiveCount(),
      playerAlive: world.player.alive,
      renderCamera: readPoint(deps.renderCameraPosition),
      simCamera: readPoint(world.camera.position),
    }),
  };
}

function readPoint(point: PointRead): { x: number; y: number; z: number } {
  return { x: point.x, y: point.y, z: point.z };
}

export const ENGINE_TEST_BRIDGE_QUERY_FLAG = 'e2e';

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export interface EngineTestBridgeGate {
  readonly search: string | undefined;
  readonly hostname: string | undefined;
  readonly devModeAllowed: boolean;
}

/**
 * Registration gate.
 *
 * `?e2e=1` selects the bridge; the second condition keeps it out of player sessions.
 *
 * `isEnvDevModeAllowed()` is the repo's dev-mode helper (the perf probe's gate) and it is `false` in
 * the built app Playwright serves through `vite preview`, because `import.meta.env.DEV` is false there.
 * Gating on dev-mode alone would therefore never expose the bridge to the e2e run. Accepting a
 * loopback hostname is the narrowest substitute that still cannot reach a player: a deployed origin
 * is never `localhost`/`127.0.0.1`, so a real session satisfies neither branch even with the flag.
 */
export function shouldExposeEngineTestBridge(gate: EngineTestBridgeGate): boolean {
  const searchParams = new URLSearchParams(gate.search ?? '');
  if (searchParams.get(ENGINE_TEST_BRIDGE_QUERY_FLAG) !== '1') return false;
  return gate.devModeAllowed || isLoopbackHostname(gate.hostname);
}

export function isLoopbackHostname(hostname: string | undefined): boolean {
  return typeof hostname === 'string' && LOOPBACK_HOSTNAMES.has(hostname.toLowerCase());
}

export function registerEngineTestBridge(bridge: EngineTestBridge): void {
  if (typeof window === 'undefined') return;
  window.__VANGUARD_E2E__ = bridge;
}

/** Removes the bridge so a disposed engine never leaves a callable handle into freed state. */
export function unregisterEngineTestBridge(): void {
  if (typeof window === 'undefined') return;
  delete window.__VANGUARD_E2E__;
}

declare global {
  interface Window {
    __VANGUARD_E2E__?: EngineTestBridge;
  }
}
