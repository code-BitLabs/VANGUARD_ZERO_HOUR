import { describe, expect, it } from 'vitest';
import { getMissionById } from '@/src/data/missions';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';

interface MarkerPos {
  x: number;
  y: number;
  z: number;
}

function markerOf(director: MissionDirector, objectiveId: string): MarkerPos {
  const status = director
    .getObjectiveStatuses()
    .find((objective) => objective.id === objectiveId);
  if (!status || !status.markerPos) {
    throw new Error(`objective ${objectiveId} has no marker position`);
  }
  return { x: status.markerPos.x, y: status.markerPos.y, z: status.markerPos.z };
}

function isCompleted(director: MissionDirector, objectiveId: string): boolean {
  const status = director
    .getObjectiveStatuses()
    .find((objective) => objective.id === objectiveId);
  if (!status) throw new Error(`objective ${objectiveId} not found`);
  return Boolean(status.completed);
}

function completeAllMission1Objectives(director: MissionDirector): void {
  for (let i = 0; i < 10; i++) {
    director.onEnemyKilled(false, 120);
  }
  director.onDestructibleTargetDestroyed(300, 'radar_relay');
  director.onDestructibleTargetDestroyed(300, 'radar_relay');
  director.onAirUnitKilled(350, 'helicopter');
}

describe('objective marker tracking by objective id', () => {
  it('moves only the named objective, leaving a same-type sibling marker untouched', () => {
    // Mission 3 declares two `air_defense` objectives, which is the case the type-keyed setter
    // cannot address: it would drag both markers onto one point.
    const director = new MissionDirector(getMissionById(3), 'normal');
    const siblingBefore = markerOf(director, 'obj_night_helis');

    director.updateObjectiveMarkerPositionById('obj_night_drones', 11, 20, -33);

    expect(markerOf(director, 'obj_night_drones')).toEqual({ x: 11, y: 20, z: -33 });
    expect(markerOf(director, 'obj_night_helis')).toEqual(siblingBefore);
  });

  it('does not move the marker of a completed objective', () => {
    const director = new MissionDirector(getMissionById(1), 'normal');
    const before = markerOf(director, 'obj_city_heli');
    completeAllMission1Objectives(director);
    expect(isCompleted(director, 'obj_city_heli')).toBe(true);

    director.updateObjectiveMarkerPositionById('obj_city_heli', 5, 30, 5);

    expect(markerOf(director, 'obj_city_heli')).toEqual(before);
  });

  it('follows a live helicopter while leaving a static objective marker where mission data put it', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    const mission = getMissionById(1);
    const director = new MissionDirector(mission, 'normal');
    world.missionDirector = director;
    world.activeMissionConfig = mission;
    world.airCombat.spawnUnit('helicopter', 27, 48, 0, 'mission:1');

    const heli = world.airCombat.getUnits().find((unit) => unit.type === 'helicopter');
    if (!heli) throw new Error('helicopter did not spawn');
    const staticMarkerBefore = markerOf(director, 'obj_city_squads');
    const heliMarkerBefore = markerOf(director, 'obj_city_heli');

    for (let tick = 0; tick < 10; tick++) {
      world.stepFixedTick(1 / 60);
    }

    const heliMarker = markerOf(director, 'obj_city_heli');
    expect(heliMarker).not.toEqual(heliMarkerBefore);
    expect(heliMarker.x).toBeCloseTo(heli.position.x, 5);
    expect(heliMarker.y).toBeCloseTo(heli.position.y, 5);
    expect(heliMarker.z).toBeCloseTo(heli.position.z, 5);
    expect(markerOf(director, 'obj_city_squads')).toEqual(staticMarkerBefore);
  });
});
