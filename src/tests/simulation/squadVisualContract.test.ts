import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ResourceManager } from '@/src/core/ResourceManager';
import {
  createDefaultCoreRoster,
  SQUAD_ARCHETYPE_FLYWEIGHTS,
} from '@/src/data/squadRoster';
import { FriendlySquadManager } from '@/src/gameplay/squad/FriendlySquadManager';
import type { SquadIntentValidationContext } from '@/src/gameplay/squad/SquadIntentRouter';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { wireSquadVisuals } from '@/src/tests/harnesses/wireSquadVisuals';

const PREFERRED_IDS = ['vanguard_2', 'bulwark_3', 'lifeline_6'];
const SCOPE = 'mission:squad_visual_contract' as const;

function intentCtx(pos: THREE.Vector3): SquadIntentValidationContext {
  return {
    playerPos: { x: pos.x, y: pos.y, z: pos.z },
    isEnemyAlive: () => false,
    getEnemyPos: () => null,
    isVehicleBoardable: () => false,
    isVehicleBoardingTargetValid: () => false,
    getVehiclePos: () => null,
  };
}

function makeWorld(): CollisionWorld {
  const world = new CollisionWorld();
  world.addStaticBox({
    id: 'ground',
    minX: -60,
    maxX: 60,
    minY: -1,
    maxY: 0,
    minZ: -60,
    maxZ: 60,
    layer: 1,
  });
  return world;
}

function deploy(
  squad: FriendlySquadManager,
  scene: THREE.Scene | null,
  resourceManager: ResourceManager | null,
  scope: typeof SCOPE | null
): void {
  squad.initializeForMission({
    scene,
    resourceManager,
    scope,
    roster: createDefaultCoreRoster(),
    preferredSquadIds: PREFERRED_IDS,
    spawnOrigin: { x: 0, y: 0, z: 0 },
    difficulty: 'normal',
  });
}

const PLAYER = new THREE.Vector3(0, 0, 0);
const FORWARD = new THREE.Vector3(0, 0, -1);

function tick(squad: FriendlySquadManager, world: CollisionWorld, dt: number): void {
  squad.update({
    dt,
    playerPos: PLAYER,
    playerForward: FORWARD,
    playerAlive: true,
    collision: world,
    enemies: [],
    vehicles: [],
    intentValidationCtx: intentCtx(PLAYER),
  });
}

describe('FriendlySquadManager -> ISquadVisualFactory handoff', () => {
  it('builds every operator rig through the injected factory with the same node structure', () => {
    const scene = new THREE.Scene();
    const resources = new ResourceManager();
    const squad = new FriendlySquadManager();
    wireSquadVisuals(squad);
    deploy(squad, scene, resources, SCOPE);

    const squadRoot = scene.getObjectByName('FriendlySquadRoot');
    expect(squadRoot).toBeDefined();

    const operators = squad.getOperators();
    expect(operators).toHaveLength(3);
    // 3 operator rigs plus the pooled 3 command beacons, all parented into the one squad root.
    expect(squadRoot?.children).toHaveLength(operators.length + 3);

    for (const op of operators) {
      const rig = op.rig;
      expect(rig).not.toBeNull();
      if (!rig) return;

      expect(rig.root).toBeInstanceOf(THREE.Group);
      expect(rig.root.parent).toBe(squadRoot);
      expect(rig.bodyGroup.parent).toBe(rig.root);
      expect(rig.head.parent).toBe(rig.bodyGroup);
      expect(rig.rifle.parent).toBe(rig.bodyGroup);
      expect(rig.leftArm.parent).toBe(rig.bodyGroup);
      expect(rig.rightArm.parent).toBe(rig.bodyGroup);
      expect(rig.leftLeg.parent).toBe(rig.bodyGroup);
      expect(rig.rightLeg.parent).toBe(rig.bodyGroup);
      expect(rig.muzzleFlash.parent).toBe(rig.rifle);
      expect(rig.statusHalo.parent).toBe(rig.root);
      expect(rig.statusHalo.material).toBe(rig.statusHaloMat);
      expect(rig.baseHaloColorHex).toBe(SQUAD_ARCHETYPE_FLYWEIGHTS[op.role].rigAccentHex);
      expect(rig.statusHaloMat.color.getHex()).toBe(rig.baseHaloColorHex);
    }

    // Visual nodes stay inside the mission scope that unloads them: same keys, same lifetime.
    expect(resources.getSnapshot().byCategory.geometry).toBeGreaterThan(0);
    expect(resources.getSnapshot().byCategory.material).toBeGreaterThan(0);

    squad.dispose(scene);
    resources.unloadScope(SCOPE);
    const afterUnload = resources.getSnapshot();
    expect(afterUnload.byCategory.geometry).toBe(0);
    expect(afterUnload.byCategory.material).toBe(0);
    expect(scene.children).toHaveLength(0);
  });

  it('spawns and simulates identically with no factory: no rig, no throw', () => {
    const world = makeWorld();
    const headless = new FriendlySquadManager();
    deploy(headless, null, null, null);

    // Render deps but no provider is the test-side equivalent of a headless engine: the manager
    // must still advance squad state without building anything.
    const scene = new THREE.Scene();
    const resources = new ResourceManager();
    const unwired = new FriendlySquadManager();
    deploy(unwired, scene, resources, SCOPE);

    expect(scene.children).toHaveLength(0);
    expect(headless.getOperators()).toHaveLength(3);
    expect(unwired.getOperators()).toHaveLength(3);
    expect(unwired.getOperators().every((op) => op.rig === null)).toBe(true);

    for (let step = 0; step < 60; step++) {
      tick(headless, world, 1 / 60);
      tick(unwired, world, 1 / 60);
    }

    const headlessOps = headless.getOperators();
    const unwiredOps = unwired.getOperators();
    for (let i = 0; i < headlessOps.length; i++) {
      expect(unwiredOps[i].id).toBe(headlessOps[i].id);
      expect(unwiredOps[i].position.equals(headlessOps[i].position)).toBe(true);
      expect(unwiredOps[i].state).toBe(headlessOps[i].state);
    }

    unwired.dispose(scene);
    resources.unloadScope(SCOPE);
  });
});
