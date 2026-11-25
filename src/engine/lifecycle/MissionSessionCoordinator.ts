import type { IResettable } from '@/src/core/contracts/IResettable';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import type { WeaponId } from '@/src/schemas/weapon.schema';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { PlayerController } from '@/src/gameplay/player/PlayerController';

export interface MissionSessionConfig {
  missionId: number;
  difficulty: Difficulty;
  deploymentMode: DeploymentMode;
  carriedSlots?: readonly WeaponId[];
}

export class MissionSessionCoordinator implements IResettable {
  private resettables: IResettable[] = [];

  public registerResettable(resettable: IResettable): void {
    if (!this.resettables.includes(resettable)) {
      this.resettables.push(resettable);
    }
  }

  public resetAll(): void {
    for (let i = 0; i < this.resettables.length; i++) {
      this.resettables[i].reset();
    }
  }

  public reset(): void {
    this.resetAll();
  }

  public configureSession(
    missionDirector: MissionDirector,
    weapons: WeaponSystem,
    player: PlayerController,
    config: MissionSessionConfig
  ): void {
    this.resetAll();
    weapons.resetLoadout(
      config.carriedSlots?.[0] ?? 'assault_rifle',
      config.carriedSlots
    );
  }
}
