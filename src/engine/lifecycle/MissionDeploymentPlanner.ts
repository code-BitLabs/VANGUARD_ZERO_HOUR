import type { AirUnitType, MissionConfig, VehicleType } from '@/src/schemas/mission.schema';

type Vec3 = { x: number; y: number; z: number };

export interface GroundWavePlan {
  archetype: MissionConfig['initialWaves'][number]['archetype'];
  count: number;
  spawnArea: Vec3;
  radius: number;
}

export interface VehicleSpawnPlan {
  type: VehicleType;
  position: Vec3;
  yaw: number;
  hostile: boolean;
  isConvoyTarget: boolean;
}

export interface AirUnitSpawnPlan {
  type: AirUnitType;
  altitude: number;
  orbitRadius: number;
  angle: number;
}

export interface DeploymentPlan {
  groundWaves: GroundWavePlan[];
  vehicles: VehicleSpawnPlan[];
  airUnits: AirUnitSpawnPlan[];
}

export interface DeploymentPlanInput {
  mission: MissionConfig;
  /** Objective ids already completed or bypassed (checkpoint resume / retry). */
  completedObjectiveIds: ReadonlySet<string>;
  /** Deterministic angular jitter in [0,1); defaults to 0 for replay-safe planning. */
  rollAirJitter?: () => number;
}

/**
 * Pure mission deployment planning: which waves, vehicles and air units a mission
 * attempt must spawn given already-completed objectives.
 *
 * Rules only — the caller applies the plan to the concrete managers. Extracted so
 * retry/checkpoint resume behaviour is testable without constructing a GameEngine.
 */
export function planMissionDeployment(input: DeploymentPlanInput): DeploymentPlan {
  const { mission, completedObjectiveIds } = input;
  const rollAirJitter = input.rollAirJitter ?? (() => 0);

  const completedObjectives = mission.objectives.filter((o) => completedObjectiveIds.has(o.id));
  const incompleteObjectives = mission.objectives.filter((o) => !completedObjectiveIds.has(o.id));

  const convoyCompleted = completedObjectives.some((o) => o.type === 'convoy_intercept');
  const waveCompleted = completedObjectives.some((o) => o.type === 'eliminate_wave');

  const groundWaves: GroundWavePlan[] = [];
  if (!waveCompleted) {
    for (const wave of mission.initialWaves) {
      groundWaves.push({
        archetype: wave.archetype,
        count: wave.count,
        spawnArea: wave.spawnArea,
        radius: wave.radius,
      });
    }
  } else if (incompleteObjectives.length > 0) {
    const nextGroundObjective =
      incompleteObjectives.find((o) => o.type !== 'air_defense') ?? incompleteObjectives[0];
    groundWaves.push({
      archetype: 'elite_assault',
      count: 2,
      spawnArea: {
        x: nextGroundObjective.markerPos.x,
        y: 0,
        z: nextGroundObjective.markerPos.z,
      },
      radius: 10,
    });
  }

  const vehicles: VehicleSpawnPlan[] = [];
  for (const vehicle of mission.vehicles) {
    if (convoyCompleted && vehicle.isConvoyTarget) continue;
    vehicles.push({
      type: vehicle.type,
      position: vehicle.position,
      yaw: vehicle.yaw,
      hostile: vehicle.hostile,
      isConvoyTarget: vehicle.isConvoyTarget,
    });
  }

  const neededAirTypes = new Set<AirUnitType>();
  let hasIncompleteOpenAirObjective = false;
  for (const objective of incompleteObjectives) {
    if (objective.type !== 'air_defense') continue;
    if (objective.targetAirUnitTypes && objective.targetAirUnitTypes.length > 0) {
      for (const type of objective.targetAirUnitTypes) neededAirTypes.add(type);
    } else {
      hasIncompleteOpenAirObjective = true;
    }
  }

  const completedAirTypes = new Set<AirUnitType>();
  for (const objective of completedObjectives) {
    if (objective.type === 'air_defense' && objective.targetAirUnitTypes) {
      for (const type of objective.targetAirUnitTypes) completedAirTypes.add(type);
    }
  }

  const airUnits: AirUnitSpawnPlan[] = [];
  for (const group of mission.airUnits) {
    if (
      completedAirTypes.has(group.type) &&
      !hasIncompleteOpenAirObjective &&
      !neededAirTypes.has(group.type)
    ) {
      continue;
    }
    for (let index = 0; index < group.count; index++) {
      airUnits.push({
        type: group.type,
        altitude: group.altitude,
        orbitRadius: group.orbitRadius,
        angle: (index / Math.max(1, group.count)) * Math.PI * 2 + rollAirJitter() * 0.4,
      });
    }
  }

  return { groundWaves, vehicles, airUnits };
}
