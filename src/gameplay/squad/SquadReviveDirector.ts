import * as THREE from 'three';
import {
  FriendlyOperatorRuntime,
  SquadTelemetryEventBatch,
} from './SquadTypes';
import { BoundedNavRequestScheduler } from './SquadTacticalPlanner';

export const PLAYER_REVIVE_CHANNEL_SEC = 2.6;
export const MEDIC_REVIVE_CHANNEL_SEC = 3.2;
export const STABILIZE_DURATION_SEC = 10.0;

export interface PlayerRescueResult {
  rescuedOperatorId: string | null;
  activeTargetId: string | null;
  progress: number;
  nextMedCharges: number;
}

export class SquadReviveDirector {
  public playerRevivingOperatorId: string | null = null;
  public playerReviveProgressSec = 0;

  public reset(): void {
    this.playerRevivingOperatorId = null;
    this.playerReviveProgressSec = 0;
  }

  public completeOperatorRevive(
    target: FriendlyOperatorRuntime,
    healthFraction: number,
    operators: FriendlyOperatorRuntime[],
    navScheduler: BoundedNavRequestScheduler
  ): void {
    target.state = 'EXECUTE_FORMATION';
    target.alive = true;
    target.health = Math.round(target.maxHealth * healthFraction);
    target.armor = Math.round(target.maxArmor * 0.25);
    target.suppressionLevel = 0.2;
    target.bleedoutRemainingSec = 0;
    target.stabilizedTimerSec = 0;
    target.morale = 'STEADY';
    target.lastDirective = null;
    navScheduler.enqueue(target.id);

    // Clear any competing rescue channel targeting this newly revived operator so medics pivot immediately
    for (let i = 0; i < operators.length; i++) {
      const other = operators[i];
      if (other.revivingTargetId === target.id || other.lastDirective?.rescueAllyId === target.id) {
        other.revivingTargetId = null;
        other.reviveChannelSec = 0;
        other.lastDirective = null;
        navScheduler.enqueue(other.id);
      }
    }
  }

  public updateMorale(op: FriendlyOperatorRuntime): void {
    const hasAnchorSpec = op.record.unlockedSpecializations.includes('suppressive_anchor');
    const shakenThreshold = hasAnchorSpec ? 0.88 : 0.78;
    const suppressedThreshold = hasAnchorSpec ? 0.45 : 0.35;

    if (op.suppressionLevel >= shakenThreshold && op.health / op.maxHealth < 0.6) {
      op.morale = 'SHAKEN';
    } else if (op.suppressionLevel >= suppressedThreshold) {
      op.morale = 'SUPPRESSED';
    } else {
      op.morale = 'STEADY';
    }
  }

  public stepPlayerRescue(
    dt: number,
    playerPos: THREE.Vector3,
    interactHeld: boolean,
    operators: FriendlyOperatorRuntime[],
    squadMedCharges: number,
    navScheduler: BoundedNavRequestScheduler,
    pendingTelemetry: SquadTelemetryEventBatch,
    emitCallout: (text: string, urgent?: boolean) => void
  ): PlayerRescueResult {
    const downedNearby = operators
      .filter((o) => o.state === 'DOWNED' && o.position.distanceTo(playerPos) <= 3.4)
      .sort((a, b) => a.bleedoutRemainingSec - b.bleedoutRemainingSec);

    if (!interactHeld || downedNearby.length === 0) {
      this.playerRevivingOperatorId = null;
      this.playerReviveProgressSec = 0;
      return { rescuedOperatorId: null, activeTargetId: null, progress: 0, nextMedCharges: squadMedCharges };
    }

    const target = downedNearby[0];
    if (this.playerRevivingOperatorId !== target.id) {
      this.playerRevivingOperatorId = target.id;
      this.playerReviveProgressSec = 0;
    }

    // Pause bleedout while commander is actively applying field trauma aid
    target.stabilizedTimerSec = Math.max(target.stabilizedTimerSec, 0.5);
    this.playerReviveProgressSec += dt;
    const progress = Math.min(1, this.playerReviveProgressSec / PLAYER_REVIVE_CHANNEL_SEC);

    let nextMedCharges = squadMedCharges;
    if (this.playerReviveProgressSec >= PLAYER_REVIVE_CHANNEL_SEC) {
      if (nextMedCharges > 0) {
        nextMedCharges--;
      }
      this.completeOperatorRevive(target, 0.55, operators, navScheduler);
      this.playerRevivingOperatorId = null;
      this.playerReviveProgressSec = 0;
      pendingTelemetry.playerRevivesThisTick += 1;
      pendingTelemetry.revivedEventsThisTick.push({
        operatorId: target.id,
        callsign: target.record.callsign,
        role: target.role,
        byMedic: false,
        rescuerCallsign: 'Commander',
      });
      emitCallout(`${target.record.callsign} back on their feet!`, true);
      return { rescuedOperatorId: target.id, activeTargetId: null, progress: 1, nextMedCharges };
    }

    return { rescuedOperatorId: null, activeTargetId: target.id, progress, nextMedCharges };
  }
}
