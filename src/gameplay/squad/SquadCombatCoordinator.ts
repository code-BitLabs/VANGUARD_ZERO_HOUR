import { SQUAD_ARCHETYPE_FLYWEIGHTS } from '@/src/data/squadRoster';
import {
  FriendlyFireRequest,
  FriendlyOperatorRuntime,
  SquadEnemyReadView,
} from './SquadTypes';
import { OperatorTacticalDirective } from './SquadTacticalPlanner';

export class SquadCombatCoordinator {
  public tryOperatorFire(
    op: FriendlyOperatorRuntime,
    directive: OperatorTacticalDirective,
    enemies: readonly SquadEnemyReadView[],
    enemyByIdMap: ReadonlyMap<string, SquadEnemyReadView>,
    fireRequestsScratch: FriendlyFireRequest[]
  ): boolean {
    if (op.fireCooldownSec > 0 || !directive.focusEnemyId) return false;
    const mapped = enemyByIdMap.get(directive.focusEnemyId);
    const target =
      mapped && mapped.alive
        ? mapped
        : enemies.find((e) => e.id === directive.focusEnemyId && e.alive);
    if (!target || !target.alive) return false;

    const arch = SQUAD_ARCHETYPE_FLYWEIGHTS[op.role];
    const dist = op.position.distanceTo(target.position);
    if (dist > arch.preferredRangeMax * 1.35) return false;

    // Modest field specialization bonus (+8%..+12%)
    const specMult =
      (op.role === 'assault' && op.record.unlockedSpecializations.includes('breach_specialist')) ||
      (op.role === 'anti_armor' && op.record.unlockedSpecializations.includes('ordnance_expert'))
        ? 1.09
        : 1.0;

    const baseDamage =
      op.role === 'anti_armor'
        ? target.isArmoredOrVehicle
          ? 42
          : 18
        : op.role === 'recon'
          ? 28
          : op.role === 'support'
            ? 14
            : 17;

    const cooldown =
      op.role === 'support'
        ? 0.45
        : op.role === 'anti_armor'
          ? 1.65
          : op.role === 'recon'
            ? 1.25
            : 0.65;

    op.fireCooldownSec = cooldown;
    op.muzzleFlashTimerSec = 0.08;
    if (directive.suppressFire || op.role === 'support') {
      op.suppressionAssistsThisOp++;
    }

    fireRequestsScratch.push({
      operatorId: op.id,
      role: op.role,
      enemyId: target.id,
      originX: op.position.x,
      originY: op.position.y + 1.4,
      originZ: op.position.z,
      damage: Math.round(baseDamage * specMult),
      isAntiArmor: op.role === 'anti_armor',
      suppressionPower: arch.suppressionPower,
    });

    return true;
  }
}
