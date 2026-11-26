import type { WorkerBridge } from '@/src/workers/WorkerBridge';
import type { CombinedModifierEffects, ReplayModifierId } from '@/src/data/challenges';
import { computeCombinedModifierEffects } from '@/src/data/challenges';
import type { MissionConsequenceModifiers } from '@/src/campaign/CampaignEventLedger';

/**
 * Mutable mission-run state that deployment writes and the frame/combat paths read.
 *
 * These five fields used to live as separate GameEngine members that the deployment step reassigned
 * one by one. Grouping them gives deployment a single owner to write, so the builder needs one
 * reference instead of a set of setters, and readers can see the whole run-state contract at once.
 *
 * Lifetime: reset per mission deployment; the object itself is engine-lifetime so nothing
 * reallocates in the hot path.
 */
export class MissionRuntimeState {
  /** Campaign consequences resolved for this run (null when no ledger entries apply). */
  public campaignConsequences: MissionConsequenceModifiers | null = null;

  /** Kill counts per weapon id for this run, restored from a checkpoint when applicable. */
  public weaponKills: Record<string, number> = {};

  /** Replay modifiers applied to this run. */
  public modifiers: ReplayModifierId[] = [];

  /** Resolved effect bundle derived from `modifiers`. */
  public modifierEffects: CombinedModifierEffects = computeCombinedModifierEffects([]);

  /** Navigation worker owning this mission's collision/nav upload. */
  public workerBridge: WorkerBridge | null = null;

  setModifiers(modifiers: ReplayModifierId[]): void {
    this.modifiers = modifiers;
    this.modifierEffects = computeCombinedModifierEffects(modifiers);
  }

  resetForMission(): void {
    this.campaignConsequences = null;
    this.weaponKills = {};
    this.modifiers = [];
    this.modifierEffects = computeCombinedModifierEffects([]);
  }

  recordWeaponKill(weaponId: string): void {
    this.weaponKills[weaponId] = (this.weaponKills[weaponId] ?? 0) + 1;
  }
}
