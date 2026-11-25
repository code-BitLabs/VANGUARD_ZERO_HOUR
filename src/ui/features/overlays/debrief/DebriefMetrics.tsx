import { DebriefSummary } from '@/src/stores/gameSessionStore';

export function DebriefMetrics({ debrief }: { debrief: DebriefSummary }) {
  const durationMin = Math.floor(debrief.durationSec / 60);
  const durationRemSec = debrief.durationSec % 60;
  const durationLabel = `${durationMin}m ${String(durationRemSec).padStart(2, '0')}s`;
  const shotsLabel =
    debrief.shotsFired !== undefined && debrief.shotsHit !== undefined
      ? `${debrief.accuracyPct}% (${debrief.shotsHit}/${debrief.shotsFired})`
      : `${debrief.accuracyPct}%`;
  const headshotPctLabel =
    debrief.headshotPct !== undefined
      ? `${debrief.headshots} (${debrief.headshotPct}%)`
      : String(debrief.headshots);

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono">
      <MetricBox label="Score" value={String(debrief.score)} />
      <MetricBox label="Eliminations" value={String(debrief.kills)} />
      <MetricBox label="Headshots" value={headshotPctLabel} />
      <MetricBox label="Accuracy" value={shotsLabel} />
      <MetricBox label="Mission Time" value={durationLabel} />
      <MetricBox
        label="Deaths"
        value={String(debrief.deathsCount ?? debrief.checkpointDeathsCount ?? 0)}
      />
      <MetricBox label="Damage Taken" value={`${debrief.damageReceived ?? 0} HP`} />
      <MetricBox label="Difficulty" value={debrief.difficulty.toUpperCase()} />
    </div>
  );
}

function MetricBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-[#0B0E11] border border-zinc-800 px-3 py-2.5 [@media(max-height:460px)]:px-2.5 [@media(max-height:460px)]:py-1.5 rounded-sm">
      <div className="text-[10px] uppercase text-zinc-400">{label}</div>
      <div className="text-lg [@media(max-height:460px)]:text-base font-bold text-white tabular-nums mt-0.5">
        {value}
      </div>
    </div>
  );
}
