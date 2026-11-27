import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager, type ResourceScope } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { createSimulationStack } from '@/src/engine/composition/createSimulationStack';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { wireSquadVisuals } from '@/src/tests/harnesses/wireSquadVisuals';
import type { Difficulty } from '@/src/schemas/common.schema';

/**
 * Builds the exact ownership shape `GameEngine` uses: the world borrows the engine-owned scene,
 * view-model scene, resource manager, audio and VFX, and constructs every simulation system itself.
 */
interface EngineOwnedStack {
  readonly resources: ResourceManager;
  readonly scene: THREE.Scene;
  readonly viewModelScene: THREE.Scene;
  readonly audio: AudioManager;
  readonly vfx: VFXPool;
  readonly world: SimulationWorld;
}

const MISSION_SCOPE: ResourceScope = 'mission:1';

function buildEngineOwnedStack(): EngineOwnedStack {
  const resources = new ResourceManager();
  const scene = new THREE.Scene();
  const viewModelScene = new THREE.Scene();
  const audio = new AudioManager(resources, {});
  const vfx = new VFXPool(scene, resources);
  const world = createSimulationStack({ resources, scene, viewModelScene, audio, vfx });

  // An engine-owned scene node and a shared resource that the engine owns. Neither may be destroyed
  // by the world: the engine disposes them after the world is gone.
  const engineMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  engineMesh.name = 'engine_owned_static_world';
  scene.add(engineMesh);

  return { resources, scene, viewModelScene, audio, vfx, world };
}

function deploy(stack: EngineOwnedStack, difficulty: Difficulty = 'normal'): void {
  stack.world.configureMission({
    deploymentMode: 'fireteam',
    difficulty,
    baseFov: 75,
    coverNodes: [],
    roadWaypoints: [],
    workerBridge: null,
    onSpawnDrone: null,
    reinforcementSpawner: null,
    sustainmentContext: null,
  });
  wireSquadVisuals(stack.world.friendlySquad);
  stack.world.friendlySquad.initializeForMission({
    scene: stack.scene,
    resourceManager: stack.resources,
    scope: MISSION_SCOPE,
    roster: createDefaultCoreRoster(),
    preferredSquadIds: [],
    spawnOrigin: { x: 0, y: 0, z: 0 },
    difficulty,
  });
}

function expectLiveSquad(world: SimulationWorld): void {
  const operators = world.friendlySquad.getOperators();
  expect(operators.length).toBeGreaterThan(0);
  expect(operators.some((operator) => operator.alive)).toBe(true);
}

/** The simulation half of `GameEngine.dispose()`: the world disposes itself, then its owners do. */
function disposeEngineOwnedStack(stack: EngineOwnedStack): void {
  stack.world.dispose();
  stack.vfx.dispose();
  stack.audio.dispose();
  stack.resources.disposeAll();
}

describe('SimulationWorld disposal ownership', () => {
  it('disposes only what it owns and leaves borrowed engine deps for their owner', () => {
    const stack = buildEngineOwnedStack();
    const sharedResourceDispose = vi.fn();
    stack.resources.register(
      'geometry',
      'shared',
      sharedResourceDispose,
      'engine_owned_shared_geometry'
    );
    deploy(stack);

    const squadRoot = stack.scene.getObjectByName('FriendlySquadRoot');
    expect(squadRoot).toBeDefined();

    stack.world.dispose();

    // Borrowed deps: not destroyed, still usable.
    expect(sharedResourceDispose).not.toHaveBeenCalled();
    expect(stack.scene.getObjectByName('engine_owned_static_world')).toBeDefined();
    expect(stack.scene.getObjectByName('FriendlySquadRoot')).toBeUndefined();
    // Owned systems: torn down.
    expect(stack.world.friendlySquad.getOperators()).toHaveLength(0);

    // The owner still disposes what it owns afterwards, without interference.
    stack.resources.disposeAll();
    expect(sharedResourceDispose).toHaveBeenCalledTimes(1);
  });

  it('is idempotent so engine teardown can run twice without throwing', () => {
    const stack = buildEngineOwnedStack();
    deploy(stack);

    expect(() => {
      disposeEngineOwnedStack(stack);
      disposeEngineOwnedStack(stack);
    }).not.toThrow();
  });

  it('deploys again after an engine-shaped dispose with a live squad and a live world', () => {
    const first = buildEngineOwnedStack();
    deploy(first);
    expectLiveSquad(first.world);
    disposeEngineOwnedStack(first);

    const second = buildEngineOwnedStack();
    deploy(second);

    expectLiveSquad(second.world);
    expect(second.world.config.deploymentMode).toBe('fireteam');
    second.world.stepFixedTick();
    expect(second.world.clock.tickIndex).toBe(1);

    disposeEngineOwnedStack(second);
  });

  it('keeps the squad re-initialisable across a mission unload and the next deploy', () => {
    const stack = buildEngineOwnedStack();
    deploy(stack);
    expectLiveSquad(stack.world);

    // Mission unload path: `MissionSession.clearSession` resets the world. The manager is
    // application-lifetime, so this must not leave it permanently poisoned.
    stack.world.reset();
    expect(stack.world.friendlySquad.getOperators()).toHaveLength(0);
    expect(stack.scene.getObjectByName('FriendlySquadRoot')).toBeUndefined();

    deploy(stack);
    expectLiveSquad(stack.world);
    expect(stack.scene.getObjectByName('FriendlySquadRoot')).toBeDefined();

    disposeEngineOwnedStack(stack);
  });
});
