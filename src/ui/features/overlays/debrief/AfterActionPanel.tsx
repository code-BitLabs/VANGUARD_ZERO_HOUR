import { Users } from 'lucide-react';
import { evaluateOperatorCommendations } from '@/src/data/squadDialogue';
import { DebriefSummary } from '@/src/stores/gameSessionStore';

export function AfterActionPanel({ debrief }: { debrief: DebriefSummary }) {
  return (
    <>
      {/* Safe HQ Recovery Status Summary (when resting Fireteam operators progressed during Solo/Fireteam op) */}
      {((debrief.recoveredOperatorCallsigns && debrief.recoveredOperatorCallsigns.length > 0) ||
        (debrief.hqRecoveryProgressedCount && debrief.hqRecoveryProgressedCount > 0)) && (
        <div
          data-testid="debrief-hq-recovery-summary"
          className="bg-emerald-950/25 border border-emerald-500/45 p-3 rounded-sm font-mono text-xs space-y-1"
        >
          <div className="text-[10px] uppercase tracking-wider text-emerald-300 font-bold">
            Safe HQ Recovery Report
          </div>
          {debrief.recoveredOperatorCallsigns && debrief.recoveredOperatorCallsigns.length > 0 ? (
            <div className="text-zinc-100">
              Returned to Active Duty: {debrief.recoveredOperatorCallsigns.join(', ')}
            </div>
          ) : (
            <div className="text-zinc-200">
              {debrief.hqRecoveryProgressedCount} resting Fireteam operator
              {debrief.hqRecoveryProgressedCount === 1 ? '' : 's'} advanced HQ recovery safely
              with zero combat risk.
            </div>
          )}
        </div>
      )}

      {/* Stage 7 TRN-37 Fireteam After-Action Report */}
      {debrief.deploymentMode !== 'solo' && debrief.squadReports && debrief.squadReports.length > 0 && (
        <div
          data-testid="debrief-squad-report"
          className="bg-[#0B0E11] border border-zinc-800 p-3 rounded-sm space-y-2"
        >
          <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-cyan-400">
            <span className="flex items-center gap-1.5 font-bold">
              <Users className="w-3.5 h-3.5" /> Fireteam Performance
            </span>
            <span className="text-zinc-400">
              MODE: {(debrief.replayMode ?? 'canonical').replace('_', ' ').toUpperCase()}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[10.5px]">
            {debrief.squadReports.map((rep) => {
              const awards = evaluateOperatorCommendations(rep);
              return (
                <div
                  key={rep.operatorId}
                  className="bg-[#141920] border border-zinc-800 px-2.5 py-1.5 rounded-xs space-y-0.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-zinc-100">{rep.callsign}</span>
                    <span
                      className={
                        rep.becameMia
                          ? 'text-red-400 font-bold'
                          : rep.severeInjury
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }
                    >
                      {rep.becameMia ? 'MIA' : rep.severeInjury ? 'INJURED' : 'READY'}
                    </span>
                  </div>
                  <div className="text-[9.5px] text-zinc-400 tabular-nums">
                    {rep.kills} KILLS · {rep.revivesPerformed} REV · {rep.timesDowned} DOWNED
                  </div>
                  {awards.length > 0 && (
                    <div
                      data-testid={`debrief-commendation-${rep.operatorId}`}
                      className="text-[9.5px] text-amber-300 truncate pt-0.5 border-t border-zinc-800/80"
                      title={awards.map((a) => `${a.title}: ${a.summary}`).join(' | ')}
                    >
                      ★ {awards.map((a) => a.title).join(' · ')}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
