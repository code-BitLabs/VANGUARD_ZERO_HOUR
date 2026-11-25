import {
  computeCombinedModifierEffects,
  evaluateWeaponMastery,
  getChallengesForMission,
  ReplayModifierId,
} from '@/src/data/challenges';
import { getMissionById } from '@/src/data/missions';
import { evaluateOperatorSpecializations } from '@/src/data/squadRoster';
import {
  advanceRosterAfterOperation,
  CampaignEventDraft,
  CampaignRebaseDiff,
  commitCampaignEvents,
  previewCampaignRebaseDiff,
} from '@/src/campaign/CampaignEventLedger';
import {
  MissionProgressionOutcome,
  MissionResultPayload,
  ReplayMode,
} from '@/src/schemas/campaign.schema';
import { MissionGrade } from '@/src/schemas/common.schema';
import { CombatLogEntry, ProgressionSave } from '@/src/schemas/save.schema';
import { WeaponId } from '@/src/schemas/weapon.schema';

export const EXPEDITE_RECOVERY_REQ_COST = 150;

export type CombatLogPayload = CombatLogEntry;

export class CampaignProgressionService {
  public static toggleReplayModifier(
    current: ProgressionSave,
    modifierId: ReplayModifierId,
    nowMs: number = Date.now()
  ): ProgressionSave {
    const setMods = new Set<ReplayModifierId>(current.activeModifiers ?? []);
    if (setMods.has(modifierId)) {
      setMods.delete(modifierId);
    } else {
      setMods.add(modifierId);
    }
    return {
      ...current,
      activeModifiers: Array.from(setMods),
      updatedAt: nowMs,
    };
  }

  public static clearReplayModifiers(
    current: ProgressionSave,
    nowMs: number = Date.now()
  ): ProgressionSave {
    if ((current.activeModifiers ?? []).length === 0) return current;
    return {
      ...current,
      activeModifiers: [],
      updatedAt: nowMs,
    };
  }

  public static toggleIronmanMode(
    current: ProgressionSave,
    nowMs: number = Date.now()
  ): ProgressionSave {
    return {
      ...current,
      ironmanSquadEnabled: !current.ironmanSquadEnabled,
      updatedAt: nowMs,
    };
  }

  public static expediteOperatorRecoveryInSave(
    current: ProgressionSave,
    operatorId: string,
    nowMs: number = Date.now()
  ): { nextSave: ProgressionSave; ok: boolean } {
    const target = current.squadRoster.find((op) => op.id === operatorId);
    if (!target || target.status !== 'recovering' || target.recoveryOpsRemaining <= 0) {
      return { nextSave: current, ok: false };
    }
    if (current.requisitionPoints < EXPEDITE_RECOVERY_REQ_COST) {
      return { nextSave: current, ok: false };
    }
    const nextRoster = current.squadRoster.map((op) => {
      if (op.id !== operatorId) return op;
      const remaining = Math.max(0, op.recoveryOpsRemaining - 1);
      return {
        ...op,
        recoveryOpsRemaining: remaining,
        recoveryElapsedSec: remaining === 0 ? 0 : op.recoveryElapsedSec ?? 0,
        recoveryTargetSec: remaining === 0 ? 0 : remaining * 180,
        status: remaining === 0 ? ('active' as const) : ('recovering' as const),
        injurySeverity: remaining === 0 ? ('none' as const) : op.injurySeverity,
      };
    });
    return {
      nextSave: {
        ...current,
        requisitionPoints: current.requisitionPoints - EXPEDITE_RECOVERY_REQ_COST,
        squadRoster: nextRoster,
        updatedAt: nowMs,
      },
      ok: true,
    };
  }

  public static applyStagedCampaignRebase(
    current: ProgressionSave,
    missionId: number,
    drafts: CampaignEventDraft[],
    nowMs: number = Date.now()
  ): { nextSave: ProgressionSave; committedCount: number } {
    const completedMissionIds = Object.values(current.missionRecords)
      .filter((r) => r.completed)
      .map((r) => r.missionId);
    const commitRes = commitCampaignEvents(
      current.campaignLedger,
      missionId,
      drafts,
      'campaign_replay',
      completedMissionIds
    );
    if (commitRes.committedCount === 0) {
      return { nextSave: current, committedCount: 0 };
    }
    return {
      nextSave: {
        ...current,
        campaignLedger: commitRes.ledger,
        updatedAt: nowMs,
      },
      committedCount: commitRes.committedCount,
    };
  }

  public static computeMissionResultOutcome(
    current: ProgressionSave,
    result: MissionResultPayload,
    nowMs: number = Date.now()
  ): {
    nextSave: ProgressionSave;
    outcome: MissionProgressionOutcome;
    combatLog: CombatLogPayload;
  } {
    const key = String(result.missionId);
    const prevRec = current.missionRecords[key] ?? {
      missionId: result.missionId,
      completed: false,
      bestScore: 0,
      bestHeadshots: 0,
      bestAccuracyPct: 0,
      optionalObjectivesCompleted: 0,
    };

    const activeMods = result.activeModifiers ?? current.activeModifiers ?? [];
    const modEffects = computeCombinedModifierEffects(activeMods);
    const adjustedScore =
      result.victory && activeMods.length > 0
        ? Math.round(result.score * modEffects.scoreMultiplier)
        : result.score;
    const modifierReqBonus =
      result.victory && modEffects.requisitionBonusPct > 0
        ? Math.round(result.requisitionEarned * (modEffects.requisitionBonusPct / 100))
        : 0;

    const gradeRank: Record<MissionGrade, number> = { S: 4, A: 3, B: 2, C: 1 };
    const prevGradeRank = prevRec.bestGrade ? gradeRank[prevRec.bestGrade] : 0;
    const nextGrade =
      result.victory && gradeRank[result.grade] >= prevGradeRank ? result.grade : prevRec.bestGrade;

    const optCount = result.optionalObjectivesCompleted ?? 0;
    const accuracyPct = result.accuracyPct ?? 0;

    const nextRecords = {
      ...current.missionRecords,
      [key]: {
        missionId: result.missionId,
        completed: prevRec.completed || result.victory,
        bestScore: Math.max(prevRec.bestScore, adjustedScore),
        bestGrade: nextGrade,
        fastestTimeSec:
          result.victory && (!prevRec.fastestTimeSec || result.durationSec < prevRec.fastestTimeSec)
            ? result.durationSec
            : prevRec.fastestTimeSec,
        bestHeadshots: Math.max(prevRec.bestHeadshots, result.headshots),
        bestAccuracyPct: Math.max(prevRec.bestAccuracyPct ?? 0, accuracyPct),
        optionalObjectivesCompleted: Math.max(prevRec.optionalObjectivesCompleted ?? 0, optCount),
        highestDifficulty: result.victory ? result.difficulty : prevRec.highestDifficulty,
      },
    };

    // Update per-weapon mastery kills & detect tier-ups
    const nextMasteryKills: Record<string, number> = { ...(current.weaponMasteryKills ?? {}) };
    const masteryTierUps: Array<{ weaponId: WeaponId; tier: string }> = [];
    if (result.killsByWeapon) {
      for (const [wId, added] of Object.entries(result.killsByWeapon)) {
        if (added <= 0) continue;
        const prevKills = nextMasteryKills[wId] ?? 0;
        const newKills = prevKills + Math.round(added);
        nextMasteryKills[wId] = newKills;
        const beforeTier = evaluateWeaponMastery(wId as WeaponId, prevKills).tier;
        const afterTier = evaluateWeaponMastery(wId as WeaponId, newKills).tier;
        if (beforeTier !== afterTier) {
          masteryTierUps.push({ weaponId: wId as WeaponId, tier: afterTier });
        }
      }
    }

    // Evaluate mission tactical challenges
    const completedChallenges = new Set<string>(current.completedChallenges ?? []);
    const newChallenges: string[] = [];
    let challengeXpBonus = 0;
    let challengeReqBonus = 0;
    const missionCfg = getMissionById(result.missionId);
    const missionChallenges = getChallengesForMission(result.missionId);
    for (const ch of missionChallenges) {
      if (completedChallenges.has(ch.id)) continue;
      const passed = ch.evaluate({
        missionId: result.missionId,
        victory: result.victory,
        difficulty: result.difficulty,
        grade: result.grade,
        durationSec: result.durationSec,
        parTimeSec: missionCfg.parTimeSec,
        kills: result.kills,
        headshots: result.headshots,
        airKills: result.airKills,
        accuracyPct,
        deathsCount: result.deathsCount ?? 0,
        optionalObjectivesCompleted: optCount,
        activeModifiers: activeMods,
      });
      if (passed) {
        completedChallenges.add(ch.id);
        newChallenges.push(ch.id);
        challengeXpBonus += ch.xpBonus;
        challengeReqBonus += ch.requisitionBonus;
      }
    }

    const unlocked = new Set(current.achievements);
    const newAchievements: string[] = [];
    const unlock = (id: string) => {
      if (!unlocked.has(id)) {
        unlocked.add(id);
        newAchievements.push(id);
      }
    };

    if (result.victory) {
      unlock('first_blood');
      if (result.headshots >= 5) unlock('sharpshooter');
      if (result.airKills >= 3) unlock('sky_sweeper');
      if (result.missionId === 2) unlock('convoy_buster');
      if (result.grade === 'S') unlock('s_rank_elite');
      if (optCount >= 1) unlock('tactical_specialist');
      if (completedChallenges.size >= 3) unlock('challenge_master');
      if (activeMods.length > 0) unlock('iron_vanguard');
      const completedAll = [1, 2, 3, 4, 5].every((mId) => nextRecords[String(mId)]?.completed);
      if (completedAll) unlock('veteran_cleared');
    }

    if (Object.values(nextMasteryKills).some((k) => k >= 25)) {
      unlock('weapon_master');
    }

    // Stage 7: Campaign Event Ledger & Squad Roster Continuity
    const replayMode: ReplayMode =
      result.replayMode ?? (prevRec.completed ? 'campaign_replay' : 'canonical');
    const incomingDrafts = result.campaignEventDrafts ?? [];
    const completedMissionIds = Object.values(nextRecords)
      .filter((r) => r.completed)
      .map((r) => r.missionId);

    let nextLedger = current.campaignLedger;
    let committedCampaignEvents = 0;
    let stagedRebaseDiff: CampaignRebaseDiff | null = null;
    let pendingRebaseDrafts: CampaignEventDraft[] = [];

    if (result.victory && incomingDrafts.length > 0) {
      if (replayMode === 'canonical') {
        const commitRes = commitCampaignEvents(
          current.campaignLedger,
          result.missionId,
          incomingDrafts,
          'canonical',
          completedMissionIds
        );
        nextLedger = commitRes.ledger;
        committedCampaignEvents = commitRes.committedCount;
      } else if (replayMode === 'campaign_replay') {
        const diff = previewCampaignRebaseDiff(
          current.campaignLedger,
          result.missionId,
          incomingDrafts,
          completedMissionIds
        );
        if (diff.hasCanonicalDifference) {
          stagedRebaseDiff = diff;
          pendingRebaseDrafts = incomingDrafts.slice();
        }
      }
    }

    // Advance squad roster recovery & field specializations
    const prevCredited = current.creditedOperationRunIds ?? [];
    const nextRosterRaw = advanceRosterAfterOperation(current.squadRoster, {
      replayMode,
      victory: result.victory,
      difficulty: result.difficulty,
      ironmanActive: current.ironmanSquadEnabled,
      deploymentMode: result.deploymentMode ?? 'fireteam',
      missionElapsedSec: result.durationSec,
      operationRunId: result.operationRunId,
      creditedOperationRunIds: prevCredited,
      operatorReports: result.deploymentMode === 'solo' ? [] : (result.squadReports ?? []),
    });
    const nextRoster = nextRosterRaw.map((op) => ({
      ...op,
      unlockedSpecializations: evaluateOperatorSpecializations(op),
    }));

    // Track which recovering HQ operators advanced or returned to Active duty
    const recoveredOperatorCallsigns: string[] = [];
    let hqRecoveryProgressedCount = 0;
    for (const prevOp of current.squadRoster) {
      if (prevOp.status !== 'recovering') continue;
      const nextOp = nextRoster.find((o) => o.id === prevOp.id);
      if (!nextOp) continue;
      if (nextOp.status === 'active') {
        recoveredOperatorCallsigns.push(nextOp.callsign);
        hqRecoveryProgressedCount += 1;
      } else if (
        (nextOp.recoveryElapsedSec ?? 0) > (prevOp.recoveryElapsedSec ?? 0) ||
        nextOp.recoveryOpsRemaining < prevOp.recoveryOpsRemaining
      ) {
        hqRecoveryProgressedCount += 1;
      }
    }

    const shouldCreditRunId =
      replayMode !== 'clean_replay' &&
      Boolean(result.operationRunId) &&
      !prevCredited.includes(result.operationRunId!) &&
      (result.victory || result.durationSec >= 45);
    const nextCreditedRunIds = shouldCreditRunId
      ? [...prevCredited.slice(-39), result.operationRunId!]
      : prevCredited;

    // Unlock mission-earned camos automatically on first clear
    const unlockedCosmeticsSet = new Set(current.unlockedCosmetics ?? []);
    if (result.victory) {
      if (result.missionId === 2) unlockedCosmeticsSet.add('camo:desert_sandstorm');
      if (result.missionId === 3) unlockedCosmeticsSet.add('camo:nightfall_slate');
      if (result.missionId === 4) unlockedCosmeticsSet.add('camo:viper_canopy');
      if (result.grade === 'S') unlockedCosmeticsSet.add('camo:vanguard_carbon');
    }

    const nextSave: ProgressionSave = {
      ...current,
      xp: current.xp + result.xpEarned + challengeXpBonus,
      requisitionPoints:
        current.requisitionPoints + result.requisitionEarned + challengeReqBonus + modifierReqBonus,
      totalKills: current.totalKills + result.kills,
      totalHeadshots: current.totalHeadshots + result.headshots,
      missionRecords: nextRecords,
      weaponMasteryKills: nextMasteryKills,
      completedChallenges: Array.from(completedChallenges),
      achievements: Array.from(unlocked),
      campaignLedger: nextLedger,
      squadRoster: nextRoster,
      creditedOperationRunIds: nextCreditedRunIds,
      unlockedCosmetics: Array.from(unlockedCosmeticsSet),
      updatedAt: nowMs,
    };

    const combatLog: CombatLogPayload = {
      id: `${result.missionId}_${nowMs}`,
      missionId: result.missionId,
      difficulty: result.difficulty,
      victory: result.victory,
      score: adjustedScore,
      grade: result.grade,
      kills: result.kills,
      headshots: result.headshots,
      durationSec: result.durationSec,
      accuracyPct,
      optionalCompleted: optCount,
      activeModifiers: activeMods,
      timestamp: nowMs,
    };

    return {
      nextSave,
      outcome: {
        newAchievements,
        newChallenges,
        challengeXpBonus,
        challengeReqBonus,
        modifierReqBonus,
        masteryTierUps,
        committedCampaignEvents,
        stagedRebaseDiff,
        pendingRebaseDrafts,
        recoveredOperatorCallsigns,
        hqRecoveryProgressedCount,
      },
      combatLog,
    };
  }
}
