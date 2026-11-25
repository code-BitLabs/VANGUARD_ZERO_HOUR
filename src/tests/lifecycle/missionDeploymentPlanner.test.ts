import { describe, expect, it } from 'vitest';
import { planMissionDeployment } from '@/src/engine/lifecycle/MissionDeploymentPlanner';
import type { MissionConfig } from '@/src/schemas/mission.schema';

function objective(
  id: string,
  type: MissionConfig['objectives'][number]['type'],
  markerX = 5,
  targetAirUnitTypes?: MissionConfig['objectives'][number]['targetAirUnitTypes']
): MissionConfig['objectives'][number] {
  return {
    id,
    title: id,
    description: id,
    type,
    targetCount: 1,
    markerPos: { x: markerX, y: 0, z: markerX },
    targetAirUnitTypes,
    isOptional: false,
    stageIndex: 1,
    stageTitle: 'STAGE 1',
    prerequisiteIds: [],
    demolitionPolicy: 'any_destruction',
    demolitionZoneRadius: 6.5,
    bonusScore: 350,
    bypassScore: 125,
  } as MissionConfig['objectives'][number];
}

function makeMission(overrides: Partial<MissionConfig> = {}): MissionConfig {
  return {
    id: 1,
    missionKey: 'mission_1',
    briefingVersion: 'v1.2',
    codeName: 'TEST',
    title: 'Test',
    subtitle: 'Test',
    mapId: 'warzone_city',
    mapName: 'City',
    lighting: 'storm_dusk',
    briefing: '',
    threatSummary: [],
    requiredActionsSummary: [],
    recommendedLoadout: ['Rifle'],
    playerSpawn: { x: 0, y: 0, z: 0 },
    playerYaw: 0,
    parTimeSec: 300,
    baseXpReward: 100,
    objectives: [objective('wave', 'eliminate_wave')],
    initialWaves: [
      { archetype: 'assault', count: 4, spawnArea: { x: 10, y: 0, z: 10 }, radius: 8 },
    ],
    airUnits: [{ type: 'helicopter', count: 2, altitude: 30, orbitRadius: 55 }],
    vehicles: [
      {
        type: 'military_jeep',
        position: { x: 2, y: 0, z: 2 },
        yaw: 0,
        hostile: false,
        isConvoyTarget: false,
      },
    ],
    ...overrides,
  } as MissionConfig;
}

describe('MissionDeploymentPlanner', () => {
  it('spawns the full initial deployment when nothing is completed', () => {
    const plan = planMissionDeployment({
      mission: makeMission(),
      completedObjectiveIds: new Set<string>(),
    });
    expect(plan.groundWaves).toHaveLength(1);
    expect(plan.groundWaves[0].count).toBe(4);
    expect(plan.vehicles).toHaveLength(1);
    expect(plan.airUnits).toHaveLength(2);
    expect(plan.airUnits[1].angle).toBeCloseTo(Math.PI, 5);
  });

  it('replaces the cleared wave with a single elite follow-up wave at the next objective', () => {
    const mission = makeMission({
      objectives: [objective('wave', 'eliminate_wave'), objective('relay', 'destroy_targets', 9)],
    });
    const plan = planMissionDeployment({
      mission,
      completedObjectiveIds: new Set(['wave']),
    });
    expect(plan.groundWaves).toHaveLength(1);
    expect(plan.groundWaves[0].archetype).toBe('elite_assault');
    expect(plan.groundWaves[0].spawnArea).toEqual({ x: 9, y: 0, z: 9 });
  });

  it('skips convoy vehicles and completed air types', () => {
    const mission = makeMission({
      objectives: [
        objective('convoy', 'convoy_intercept'),
        objective('air', 'air_defense', 3, ['helicopter']),
      ],
      vehicles: [
        {
          type: 'armored_truck',
          position: { x: 4, y: 0, z: 4 },
          yaw: 0,
          hostile: true,
          isConvoyTarget: true,
        },
      ],
    });
    const plan = planMissionDeployment({
      mission,
      completedObjectiveIds: new Set(['convoy', 'air']),
    });
    expect(plan.vehicles).toHaveLength(0);
    expect(plan.airUnits).toHaveLength(0);
  });

  it('keeps spawning a completed air type when an open air objective still needs it', () => {
    const mission = makeMission({
      objectives: [
        objective('air', 'air_defense', 3, ['helicopter']),
        objective('air_open', 'air_defense', 6),
      ],
    });
    const plan = planMissionDeployment({
      mission,
      completedObjectiveIds: new Set(['air']),
    });
    expect(plan.airUnits).toHaveLength(2);
  });
});
