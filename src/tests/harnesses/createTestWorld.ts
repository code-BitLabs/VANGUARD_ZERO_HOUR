import * as THREE from 'three';
import type { SimulationWorldConfig } from '@/src/gameplay/contracts/SimulationContracts';
import {
  SimulationWorld,
  type SimulationWorldDeps,
} from '@/src/gameplay/simulation/SimulationWorld';

/**
 * Deps a test may override. The three presentation deps are excluded because this harness owns
 * them: a test that wants a different scene or camera should build its world explicitly.
 */
export type TestWorldDepOverrides = Omit<
  SimulationWorldDeps,
  'scene' | 'viewModelScene' | 'camera'
>;

/**
 * Builds a headless `SimulationWorld` with its own presentation deps.
 *
 * `SimulationWorld` requires an explicit scene, view-model scene and camera, because a world that
 * supplies its own is a hidden second composition root. Production gets them from
 * `createSimulationStack`; tests get them here so every simulation test keeps constructing a world
 * the same way while staying free of the renderer.
 *
 * The camera is the simulation's authoritative camera, not a render camera. Its pose is what
 * `cameraPose` publishes; nothing reads a renderer pose back into the simulation.
 */
export function createTestWorld(
  config: SimulationWorldConfig = {},
  overrides: TestWorldDepOverrides = {}
): SimulationWorld {
  const scene = new THREE.Scene();
  const viewModelScene = new THREE.Scene();
  // Same projection the world used to build for itself, so existing pose/FOV expectations hold.
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000);

  return new SimulationWorld(config, {
    ...overrides,
    scene,
    viewModelScene,
    camera,
  });
}
