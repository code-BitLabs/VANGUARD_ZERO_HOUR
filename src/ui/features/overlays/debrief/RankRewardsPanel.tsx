import { Award } from 'lucide-react';
import { TACTICAL_CHALLENGES } from '@/src/data/challenges';
import { ACHIEVEMENT_DEFINITIONS, getRankForXp } from '@/src/data/ranks';
import { WEAPON_BY_ID } from '@/src/data/weapons';
import { DebriefSummary } from '@/src/stores/gameSessionStore';
import { ProgressBar } from '@/src/ui/primitives/Controls';

interface RankRewardsPanelProps {
  debrief: DebriefSummary;
  xp: number;
}

export function RankRewardsPanel({ debrief, xp }: RankRewardsPanelProps) {
  const rank = getRankForXp(xp);

  return (
    <>
      <div className="bg-[#0B0E11] border border-zinc-800 p-3 rounded-sm space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
          <span className="text-zinc-300 flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-400" />
            {rank.current.insignia} {rank.current.title}
          </span>
          <span className="text-amber-400 tabular-nums">
            +{debrief.xpEarned + (debrief.challengeXpBonus ?? 0)} XP • +
            {debrief.requisitionEarned +
              (debrief.challengeReqBonus ?? 0) +
              (debrief.modifierReqBonus ?? 0)}{' '}
            REQ
          </span>
        </div>
        {(debrief.modifierReqBonus || debrief.optionalObjectivesCompleted) ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] text-zinc-400 tabular-nums">
            {debrief.optionalObjectivesCompleted ? (
              <span className="text-cyan-300">
                OPTIONAL OBJECTIVES: {debrief.optionalObjectivesCompleted} COMPLETED
              </span>
            ) : null}
            {debrief.modifierReqBonus ? (
              <span className="text-amber-300">MODIFIER BONUS: +{debrief.modifierReqBonus} REQ</span>
            ) : null}
          </div>
        ) : null}
        <ProgressBar value={rank.progressPct} className="h-2" />
      </div>

      {((debrief.newChallenges && debrief.newChallenges.length > 0) ||
        (debrief.masteryTierUps && debrief.masteryTierUps.length > 0)) && (
        <div
          data-testid="debrief-stage6-rewards"
          className="bg-cyan-950/25 border border-cyan-500/40 p-2.5 rounded-sm space-y-1.5"
        >
          {debrief.newChallenges && debrief.newChallenges.length > 0 && (
            <div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-cyan-300 mb-1">
                Tactical Challenges Completed (+{debrief.challengeXpBonus ?? 0} XP / +
                {debrief.challengeReqBonus ?? 0} REQ)
              </div>
              <div className="space-y-1">
                {debrief.newChallenges.map((cid) => {
                  const ch = TACTICAL_CHALLENGES.find((c) => c.id === cid);
                  return (
                    <div key={cid} className="text-xs font-mono text-zinc-100">
                      ✓ {ch?.title ?? cid}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {debrief.masteryTierUps && debrief.masteryTierUps.length > 0 && (
            <div className="pt-1 border-t border-cyan-500/25">
              <div className="font-mono text-[10px] uppercase tracking-wider text-amber-300 mb-1">
                Weapon Mastery Promotions
              </div>
              <div className="space-y-0.5 text-xs font-mono text-zinc-100">
                {debrief.masteryTierUps.map((m, i) => {
                  const w = WEAPON_BY_ID[m.weaponId as keyof typeof WEAPON_BY_ID];
                  return (
                    <div key={`${m.weaponId}-${i}`}>
                      {w?.shortName ?? m.weaponId} → {m.tier}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {debrief.newAchievements.length > 0 && (
        <div className="bg-amber-500/10 border border-amber-500/40 p-2.5 rounded-sm">
          <div className="font-mono text-[11px] uppercase text-amber-400 mb-1">
            Commendations Unlocked
          </div>
          <div className="flex flex-wrap gap-2">
            {debrief.newAchievements.map((id) => {
              const def = ACHIEVEMENT_DEFINITIONS.find((a) => a.id === id);
              return (
                <span
                  key={id}
                  className="text-xs bg-[#0B0E11] border border-amber-500/50 px-2.5 py-1 rounded-sm text-zinc-100"
                >
                  {def?.title ?? id}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
