import type { Difficulty, MissionGrade } from '@/src/schemas/common.schema';
import type { MissionConfig } from '@/src/schemas/mission.schema';

export interface MissionCombatMetricsInput {
  shotsFired?: number;
  shotsHit?: number;
  deathsCount?: number;
  damageReceived?: number;
  survivalTimeSec?: number;
}

export interface MissionRuntimeSummary {
  victory: boolean;
  score: number;
  grade: MissionGrade;
  xpEarned: number;
  requisitionEarned: number;
  kills: number;
  headshots: number;
  airKills: number;
  durationSec: number;
  shotsFired: number;
  shotsHit: number;
  accuracyPct: number;
  headshotPct: number;
  deathsCount: number;
  damageReceived: number;
  survivalTimeSec: number;
}

export interface SummaryCalculationContext {
  difficulty: Difficulty;
  config: MissionConfig;
  elapsedSec: number;
  score: number;
  kills: number;
  headshots: number;
  airKills: number;
  checkpointDeathsCount: number;
}

export class MissionSummaryCalculator {
  calculateSummary(
    victory: boolean,
    ctx: SummaryCalculationContext,
    combatStats?: MissionCombatMetricsInput
  ): MissionRuntimeSummary {
    const diffBonus: Record<Difficulty, number> = {
      easy: 0.85,
      normal: 1.0,
      hard: 1.35,
      extreme: 1.75,
    };

    const shotsFired = Math.max(0, Math.round(combatStats?.shotsFired ?? 0));
    const shotsHit = Math.max(
      0,
      Math.min(shotsFired, Math.round(combatStats?.shotsHit ?? 0))
    );
    const accuracyPct = shotsFired > 0 ? Math.round((shotsHit / shotsFired) * 100) : 0;
    const headshotPct =
      ctx.kills > 0 ? Math.round((ctx.headshots / ctx.kills) * 100) : 0;
    const deathsCount = Math.max(
      0,
      Math.round(combatStats?.deathsCount ?? ctx.checkpointDeathsCount)
    );
    const damageReceived = Math.max(0, Math.round(combatStats?.damageReceived ?? 0));
    const survivalTimeSec = Math.max(
      0,
      Math.round(combatStats?.survivalTimeSec ?? ctx.elapsedSec)
    );

    const timeBonus = victory
      ? Math.max(0, Math.round((ctx.config.parTimeSec - ctx.elapsedSec) * 6))
      : 0;
    const accuracyBonus = victory && shotsFired >= 5 ? Math.round(accuracyPct * 4) : 0;
    const deathPenalty = deathsCount * 350;
    const rawTotal = Math.max(0, ctx.score + timeBonus + accuracyBonus - deathPenalty);
    const totalScore = Math.round(rawTotal * diffBonus[ctx.difficulty]);

    let grade: MissionGrade = 'C';
    if (victory) {
      const meetsAccuracyForS = shotsFired === 0 || accuracyPct >= 20;
      if (
        totalScore >= 2600 &&
        ctx.elapsedSec <= ctx.config.parTimeSec * 1.15 &&
        deathsCount === 0 &&
        meetsAccuracyForS
      ) {
        grade = 'S';
      } else if (totalScore >= 1800 && deathsCount <= 1) {
        grade = 'A';
      } else if (totalScore >= 1100 && deathsCount <= 3) {
        grade = 'B';
      }
    }

    const xpEarned = victory
      ? Math.round(
          (ctx.config.baseXpReward + totalScore * 0.25) * diffBonus[ctx.difficulty]
        )
      : Math.round(ctx.kills * 22);
    const requisitionEarned = victory
      ? Math.round(140 + totalScore * 0.08)
      : Math.round(25 + ctx.kills * 4);

    return {
      victory,
      score: totalScore,
      grade,
      xpEarned,
      requisitionEarned,
      kills: ctx.kills,
      headshots: ctx.headshots,
      airKills: ctx.airKills,
      durationSec: Math.round(ctx.elapsedSec),
      shotsFired,
      shotsHit,
      accuracyPct,
      headshotPct,
      deathsCount,
      damageReceived,
      survivalTimeSec,
    };
  }
}
