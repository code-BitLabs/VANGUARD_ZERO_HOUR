import { Check } from 'lucide-react';
import { SQUAD_ARCHETYPE_FLYWEIGHTS } from '@/src/data/squadRoster';
import { computeOperatorRecoverySummary } from '@/src/campaign/CampaignEventLedger';
import { SquadOperatorRecord } from '@/src/schemas/campaign.schema';
import { EXPEDITE_RECOVERY_REQ_COST } from '@/src/stores/progressionStore';

interface FireteamOperatorCardProps {
  operator: SquadOperatorRecord;
  isSelected: boolean;
  requisitionPoints: number;
  isCompactLandscape: boolean;
  onToggleOperator: (operatorId: string) => void;
  onExpediteOperator: (operatorId: string) => void;
}

export function FireteamOperatorCard({
  operator,
  isSelected,
  requisitionPoints,
  isCompactLandscape,
  onToggleOperator,
  onExpediteOperator,
}: FireteamOperatorCardProps) {
  const flyweight = SQUAD_ARCHETYPE_FLYWEIGHTS[operator.role];
  const isActive = operator.status === 'active';
  const isRecovering = operator.status === 'recovering';
  const isKia = operator.status === 'kia';
  const recovery = isRecovering ? computeOperatorRecoverySummary(operator) : null;

  return (
    <div
      data-testid={`roster-operator-${operator.id}`}
      className={`rounded-sm border ${
        isCompactLandscape ? 'p-2 gap-1.5' : 'p-3 gap-2.5'
      } flex flex-col justify-between transition-colors motion-reduce:transition-none ${
        isSelected && isActive
          ? 'bg-[#141E28] border-cyan-400'
          : isActive
            ? 'bg-[#141920] border-zinc-800 hover:border-zinc-600'
            : 'bg-[#0E1217] border-zinc-800/70 opacity-85'
      }`}
    >
      <div className={isCompactLandscape ? 'space-y-1' : 'space-y-1.5'}>
        <div className="flex items-center justify-between gap-1">
          <span className="font-mono text-[9px] sm:text-[10px] uppercase tracking-wider text-cyan-300">
            {flyweight.shortBadge}
          </span>
          <span
            className={`font-mono text-[8.5px] sm:text-[9px] uppercase px-1 py-0.5 rounded-xs ${
              isActive
                ? 'bg-emerald-500/15 text-emerald-300'
                : isRecovering
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-red-500/15 text-red-300'
            }`}
          >
            {isActive ? 'Active' : isRecovering ? 'HQ Rec' : 'KIA'}
          </span>
        </div>

        <div className="font-display text-xs sm:text-sm font-bold uppercase text-white leading-tight">
          {operator.callsign}
        </div>
        <div className="font-mono text-[9px] text-zinc-400">{flyweight.roleLabel}</div>
        <p className="text-[10px] text-zinc-400 leading-tight line-clamp-1 hidden sm:block">
          {flyweight.summary}
        </p>
      </div>

      {/* Recovery Progress Bar OR Toggle Button */}
      {isRecovering && recovery ? (
        <div className="space-y-1 pt-1.5 border-t border-zinc-800">
          <div className="flex items-center justify-between font-mono text-[9px] text-amber-300 tabular-nums">
            <span>{recovery.progressPct}%</span>
            <span>{recovery.remainingOps} op</span>
          </div>
          <div className="h-1.5 w-full bg-zinc-900 rounded-xs overflow-hidden">
            <div
              className="h-full bg-amber-400"
              style={{ width: `${Math.max(6, recovery.progressPct)}%` }}
            />
          </div>
          <button
            type="button"
            data-testid={`expedite-operator-${operator.id}`}
            disabled={requisitionPoints < EXPEDITE_RECOVERY_REQ_COST}
            onClick={() => onExpediteOperator(operator.id)}
            className="w-full min-h-[30px] sm:min-h-[32px] px-1.5 py-0.5 rounded-xs bg-amber-500/15 border border-amber-500/40 hover:bg-amber-500/25 disabled:opacity-40 disabled:cursor-not-allowed font-mono text-[9px] uppercase text-amber-200 cursor-pointer"
          >
            Expedite ({EXPEDITE_RECOVERY_REQ_COST} REQ)
          </button>
        </div>
      ) : isKia ? (
        <div className="pt-1.5 border-t border-zinc-800 font-mono text-[9px] text-red-300">
          Lost · Reserve replaces
        </div>
      ) : (
        <button
          type="button"
          data-testid={`toggle-operator-${operator.id}`}
          aria-pressed={isSelected}
          onClick={() => onToggleOperator(operator.id)}
          className={`w-full min-h-[32px] sm:min-h-[34px] px-2 py-1 rounded-xs border font-mono text-[9.5px] sm:text-[10.5px] uppercase font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors motion-reduce:transition-none ${
            isSelected
              ? 'bg-cyan-400 text-zinc-950 border-cyan-300'
              : 'bg-[#0B0E11] text-zinc-300 border-zinc-700 hover:border-zinc-500'
          }`}
        >
          {isSelected ? (
            <>
              <Check className="w-3 h-3" /> Assigned
            </>
          ) : (
            'Assign'
          )}
        </button>
      )}
    </div>
  );
}
