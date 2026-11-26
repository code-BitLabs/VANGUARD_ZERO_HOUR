import type * as THREE from 'three';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import type { WorkerBridge } from '@/src/workers/WorkerBridge';
import type { ResourceScope } from '@/src/core/ResourceManager';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { SustainmentContext } from '@/src/gameplay/interactables/SustainmentTypes';
import type { ReinforcementWaveSpec } from '@/src/gameplay/missions/EncounterDirector';

export interface MissionDeploymentWiring {
  readonly world: SimulationWorld;
  readonly deploymentMode: DeploymentMode;
  readonly difficulty: Difficulty;
  readonly baseFov: number;
  readonly coverNodes: THREE.Vector3[];
  readonly roadWaypoints: THREE.Vector3[];
  readonly workerBridge: WorkerBridge | null;
  readonly scope: ResourceScope;
  readonly onSpawnDrone: ((x: number, y: number, z: number) => void) | null;
  readonly reinforcementSpawner: ((spec: ReinforcementWaveSpec) => void) | null;
  readonly sustainmentContext: (() => SustainmentContext) | null;
}

/**
 * The only production caller of `SimulationWorld.configureMission`.
 *
 * Every mission-scoped dependency is funnelled through this one object so a missing wire is a type
 * error rather than a silently dead feature. `architectureFitness` Rule L enforces the single caller;
 * do not add a second one.
 */
export function applyMissionDeployment(w: MissionDeploymentWiring): void {
  w.world.configureMission({
    deploymentMode: w.deploymentMode,
    difficulty: w.difficulty,
    baseFov: w.baseFov,
    coverNodes: w.coverNodes,
    roadWaypoints: w.roadWaypoints,
    workerBridge: w.workerBridge,
    onSpawnDrone:
      w.onSpawnDrone ??
      ((x, y, z) => w.world.airCombat.spawnDynamicDrone(x, y, z, w.scope)),
    reinforcementSpawner:
      w.reinforcementSpawner ??
      ((spec) =>
        w.world.enemies.spawnWave(
          spec.archetype,
          spec.count,
          spec.spawnPos,
          spec.radius,
          w.world.collisionWorld,
          w.scope
        )),
    sustainmentContext: w.sustainmentContext,
  });
}
