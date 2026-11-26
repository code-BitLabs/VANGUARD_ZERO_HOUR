export interface OptionalObjectiveEncounterPort {
  markSearchlightDestroyed(id: string): boolean;
  areAllSearchlightsDisabled(): boolean;
  recordOptionalObjectiveCompleted(objectiveId: string): boolean;
}

export interface MissionOptionalObjectiveDeps {
  getActiveMissionId(): number | null;
  encounter: OptionalObjectiveEncounterPort;
  addScore(points: number): void;
  showAlert(message: string, durationSec: number): void;
  showSubtitle(message: string, durationSec: number): void;
}

export interface DestroyedVehicleView {
  id: string;
  isConvoyTarget: boolean;
}

const SEARCHLIGHT_TOWER_SCORE = 150;
const BLACKOUT_BONUS_SCORE = 350;
const URBAN_TECHNICAL_SCORE = 300;
const FOUNDRY_ARMOR_SCORE = 350;

interface VehicleObjectiveRule {
  missionId: number;
  objectiveId: string;
  points: number;
  message: string;
  durationSec: number;
}

const VEHICLE_OBJECTIVE_RULES: readonly VehicleObjectiveRule[] = [
  {
    missionId: 1,
    objectiveId: 'm1_urban_technical',
    points: URBAN_TECHNICAL_SCORE,
    message: 'OPTIONAL COMPLETE: URBAN TECHNICAL NEUTRALIZED (+300)',
    durationSec: 2.8,
  },
  {
    missionId: 5,
    objectiveId: 'm5_foundry_armor',
    points: FOUNDRY_ARMOR_SCORE,
    message: 'OPTIONAL COMPLETE: FOUNDRY ARMOR DESTROYED (+350)',
    durationSec: 2.8,
  },
];

/**
 * Optional-objective scoring rules for destructibles and hostile vehicles.
 *
 * These are game rules, not construction wiring: they encode which mission pays out for which
 * kill and whether a bonus is still claimable. They previously lived inline in the engine
 * constructor, where they could not be tested or changed without touching assembly code.
 */
export class MissionOptionalObjectiveReporter {
  constructor(private readonly deps: MissionOptionalObjectiveDeps) {}

  onNonObjectiveDestructibleDestroyed(id: string, kind: string): void {
    if (kind !== 'searchlight_tower') return;
    if (!this.deps.encounter.markSearchlightDestroyed(id)) return;

    this.deps.addScore(SEARCHLIGHT_TOWER_SCORE);

    if (!this.deps.encounter.areAllSearchlightsDisabled()) {
      this.deps.showAlert('SEARCHLIGHT TOWER DESTROYED (+150)', 2.0);
      return;
    }
    if (!this.deps.encounter.recordOptionalObjectiveCompleted('m3_blackout_searchlights')) {
      return;
    }
    this.deps.addScore(BLACKOUT_BONUS_SCORE);
    this.deps.showAlert('OPTIONAL COMPLETE: NIGHT SEARCHLIGHTS BLACKED OUT (+350)', 3.2);
    this.deps.showSubtitle(
      'OVERWATCH: Both searchlight towers neutralized — night cover secured.',
      3.4
    );
  }

  onHostileVehicleDestroyed(vehicle: DestroyedVehicleView): void {
    const missionId = this.deps.getActiveMissionId();
    if (missionId === null || vehicle.isConvoyTarget) return;

    for (let i = 0; i < VEHICLE_OBJECTIVE_RULES.length; i++) {
      const rule = VEHICLE_OBJECTIVE_RULES[i];
      if (rule.missionId !== missionId) continue;
      if (!this.deps.encounter.recordOptionalObjectiveCompleted(rule.objectiveId)) return;
      this.deps.addScore(rule.points);
      this.deps.showAlert(rule.message, rule.durationSec);
      return;
    }
  }
}
