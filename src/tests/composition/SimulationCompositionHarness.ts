import * as THREE from 'three';
import { ResourceManager } from '@/src/core/ResourceManager';
import { AudioManager } from '@/src/audio/AudioManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { createSimulationStack } from '@/src/engine/composition/createSimulationStack';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';

export interface ComposedWorld {
  readonly world: SimulationWorld;
  /**
   * Deliberately a different camera object from `world.camera`. The vehicle-camera defect was a
   * render camera that never received the simulation pose; a shared camera would hide that.
   */
  readonly rendererCamera: THREE.PerspectiveCamera;
  dispose(): void;
}

export function buildComposedWorld(_options: {
  deploymentMode: 'solo' | 'fireteam';
}): ComposedWorld {
  const resources = new ResourceManager();
  const scene = new THREE.Scene();
  const viewModelScene = new THREE.Scene();
  const audio = new AudioManager(resources, {});
  const vfx = new VFXPool(scene, resources);

  const world = createSimulationStack({ resources, scene, viewModelScene, audio, vfx });
  const rendererCamera = new THREE.PerspectiveCamera(78, 16 / 9, 0.15, 560);

  return {
    world,
    rendererCamera,
    dispose: () => {
      // The world owns the simulation systems it built; the harness owns the scene, VFX and resource
      // manager it passed in, so it disposes those after the world is gone.
      world.dispose();
      vfx.dispose();
      resources.disposeAll();
    },
  };
}
