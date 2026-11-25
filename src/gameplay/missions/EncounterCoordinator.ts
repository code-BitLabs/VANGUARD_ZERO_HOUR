import type { IResettable } from '@/src/core/contracts/IResettable';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import { EncounterDirector } from '@/src/gameplay/missions/EncounterDirector';
import { SoloEncounterDirector } from '@/src/gameplay/missions/SoloEncounterDirector';

export interface EncounterUpdateParams {
  elapsedSec: number;
  dt: number;
  activeEnemyCount: number;
  playerPos: { x: number; y: number; z: number };
  playerHealthPct: number;
  hasLineOfSight: boolean;
}

/**
 * High-level coordinator delegating between team-based EncounterDirector
 * and solo tactical SoloEncounterDirector based on deployment mode.
 */
export class EncounterCoordinator implements IResettable {
  public readonly teamDirector = new EncounterDirector();
  public readonly soloDirector = new SoloEncounterDirector();
  private activeMode: DeploymentMode = 'fireteam';

  public resetMode(
    missionId: number,
    difficulty: Difficulty,
    deploymentMode: DeploymentMode
  ): void {
    this.activeMode = deploymentMode;
    this.teamDirector.reset(missionId, null, deploymentMode);
    this.soloDirector.reset(deploymentMode === 'solo', missionId, difficulty);
  }

  public reset(): void {
    this.teamDirector.reset(1, null, 'fireteam');
    this.soloDirector.reset(false, 1, 'normal');
  }

  public markSearchlightDestroyed(id: string): boolean {
    return this.teamDirector.markSearchlightDestroyed(id);
  }

  public recordOptionalObjectiveCompleted(id: string): boolean {
    return this.teamDirector.recordOptionalObjectiveCompleted(id);
  }

  public areAllSearchlightsDisabled(): boolean {
    return this.teamDirector.areAllSearchlightsDisabled();
  }

  public getOptionalObjectivesCompletedCount(): number {
    return this.teamDirector.getOptionalObjectivesCompletedCount();
  }

  public getCompletedOptionalObjectiveIds(): readonly string[] {
    return this.teamDirector.getCompletedOptionalObjectiveIds();
  }

  public getPhase(): string {
    return this.activeMode === 'solo'
      ? this.soloDirector.getPressureState()
      : this.teamDirector.getPhase();
  }

  public get mode(): DeploymentMode {
    return this.activeMode;
  }
}
