import { DebriefSummary } from '@/src/stores/gameSessionStore';

interface DebriefHeaderProps {
  codeName: string;
  title: string;
  debrief: DebriefSummary;
}

export function DebriefHeader({ codeName, title, debrief }: DebriefHeaderProps) {
  return (
    <div className="flex items-start justify-between border-b border-zinc-800 pb-3">
      <div>
        <p
          className={`font-mono text-xs uppercase tracking-[0.24em] ${
            debrief.victory ? 'text-emerald-400' : 'text-red-400'
          }`}
        >
          {debrief.victory ? 'Operation Accomplished' : 'Operator KIA // Mission Failed'}
        </p>
        <h2 className="font-display text-2xl sm:text-3xl font-bold uppercase text-white mt-0.5">
          {codeName}: {title}
        </h2>
        <p
          data-testid="debrief-deployment-mode"
          className="font-mono text-[11px] uppercase tracking-wider text-cyan-400 mt-1"
        >
          {debrief.deploymentMode === 'solo'
            ? 'SOLO OPERATOR · SINGLE-PLAYER'
            : 'FIRETEAM SQUAD · SINGLE-PLAYER'}
        </p>
      </div>

      <div className="text-center bg-[#0B0E11] border border-amber-500/60 px-3.5 py-1.5 rounded-sm shrink-0">
        <div className="font-mono text-[10px] text-zinc-400">RATING</div>
        <div
          data-testid="debrief-grade-badge"
          className="font-display text-2xl sm:text-3xl font-bold text-amber-400"
        >
          {debrief.victory ? debrief.grade : 'F'}
        </div>
      </div>
    </div>
  );
}
