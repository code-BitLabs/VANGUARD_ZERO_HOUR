import { describe, expect, it, vi } from 'vitest';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { getMissionById } from '@/src/data/missions';
import type {
  EncounterTickOutput,
  ReinforcementWaveSpec,
} from '@/src/gameplay/missions/EncounterDirector';
import type { UiFeedCue } from '@/src/gameplay/simulation/PresentationCueBuffer';

const probeMission = getMissionById(1);

const REINFORCEMENT_SPEC: ReinforcementWaveSpec = {
  archetype: 'infantry',
  count: 2,
  spawnPos: { x: 4, y: 0, z: -6 },
  radius: 2.5,
  radioCallout: 'Hostile boulevard rifle squad advancing through smoke.',
};

/** Minimal encounter output: only the fields `advanceMissionAndEncounter` consumes are meaningful. */
function makeEncounterOutput(spec: ReinforcementWaveSpec | null): EncounterTickOutput {
  return {
    phase: 'OPENING_PUSH',
    adaptiveMusicState: 'combat',
    recommendedMood: 'combat_intensity',
    alertText: null,
    subtitleText: null,
    triggeredSetPieceId: spec ? 'm1_aa_counterflank' : null,
    searchlightDetectedPlayer: false,
    environmentalHazardDamage: 0,
    environmentalHazardLabel: null,
    reinforcementSpec: spec,
    telegraphedCounter: null,
  };
}

function makeWorldWithDirector(): SimulationWorld {
  const world = createTestWorld({ fixedDt: 1 / 60 });
  world.activeMissionConfig = probeMission;
  world.missionDirector = new MissionDirector(probeMission, 'normal', {
    missionId: probeMission.id,
    difficulty: 'normal',
    cumulativeElapsedSec: 0,
    checkpointDeathsCount: 0,
  });
  return world;
}

describe('SimulationWorld scripted reinforcement waves', () => {
  it('routes a reinforcement spec emitted by the encounter director into the deployment spawner', () => {
    const world = makeWorldWithDirector();
    const spawner = vi.fn();
    world.configureMission({
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 75,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: null,
      onSpawnDrone: null,
      reinforcementSpawner: spawner,
      sustainmentContext: null,
    });
    vi.spyOn(world.encounterDirector, 'update').mockReturnValue(
      makeEncounterOutput(REINFORCEMENT_SPEC)
    );

    world.stepFixedTick(1 / 60);

    expect(spawner).toHaveBeenCalledTimes(1);
    expect(spawner).toHaveBeenCalledWith(REINFORCEMENT_SPEC);
    // Identity matters: the spawner must see the director's spec object, not a copy or re-derivation.
    expect(spawner.mock.calls[0]?.[0]).toBe(REINFORCEMENT_SPEC);

    const ui: UiFeedCue[] = [];
    world.cueBuffer.drainUi((cue) => ui.push({ ...cue }));
    expect(ui.some((cue) => cue.kind === 'alert' && cue.text === REINFORCEMENT_SPEC.radioCallout))
      .toBe(true);
  });

  it('does not call the spawner on ticks where the encounter emits no spec', () => {
    const world = makeWorldWithDirector();
    const spawner = vi.fn();
    world.configureMission({
      deploymentMode: 'fireteam',
      difficulty: 'normal',
      baseFov: 75,
      coverNodes: [],
      roadWaypoints: [],
      workerBridge: null,
      onSpawnDrone: null,
      reinforcementSpawner: spawner,
      sustainmentContext: null,
    });
    vi.spyOn(world.encounterDirector, 'update').mockReturnValue(makeEncounterOutput(null));

    world.stepFixedTick(1 / 60);

    expect(spawner).not.toHaveBeenCalled();
  });
});
