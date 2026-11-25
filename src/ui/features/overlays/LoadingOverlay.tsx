import { XCircle } from 'lucide-react';
import { getMissionById } from '@/src/data/missions';
import { useGameSessionStore } from '@/src/stores/gameSessionStore';
import { useMissionSelectionStore } from '@/src/stores/missionSelectionStore';
import { useViewportMode } from '@/src/ui/app/useViewportMode';
import { Button } from '@/src/ui/primitives/Button';
import { ProgressBar } from '@/src/ui/primitives/Controls';

export function LoadingOverlay({ onCancel }: { onCancel: () => void }) {
  const progress = useGameSessionStore((s) => s.loadProgress);
  const selectedMissionId = useMissionSelectionStore((s) => s.selectedMissionId);
  const mission = getMissionById(selectedMissionId);
  const viewport = useViewportMode();
  const isCompactLandscape = viewport.isCompactLandscape;

  return (
    <div
      className="fixed inset-0 z-30 bg-[#0B0E11] flex items-center justify-center overflow-y-auto"
      style={{
        paddingTop: 'max(8px, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(8px, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(14px, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(14px, env(safe-area-inset-right, 0px))',
      }}
    >
      <div
        className={
          isCompactLandscape
            ? 'max-w-lg w-full bg-[#141920] border border-zinc-800 p-2.5 sm:p-3 rounded-sm shadow-2xl my-auto max-h-[94dvh] overflow-y-auto'
            : 'max-w-xl w-full bg-[#141920] border border-zinc-800 p-4 sm:p-6 rounded-sm shadow-2xl my-auto max-h-[94dvh] overflow-y-auto'
        }
      >
        <div className="flex items-center justify-between gap-2">
          <p className="font-mono text-[9px] sm:text-[11px] uppercase tracking-[0.2em] text-amber-500">
            Deploying Operation // {mission.codeName}
          </p>
          <span className="font-mono text-[9px] text-zinc-400 uppercase">
            OP 0{mission.id}
          </span>
        </div>
        <h2
          className={
            isCompactLandscape
              ? 'font-display text-base font-bold uppercase text-white mt-0.5'
              : 'font-display text-xl sm:text-2xl font-bold uppercase text-white mt-0.5'
          }
        >
          {mission.title}
        </h2>
        <p
          className={
            isCompactLandscape
              ? 'text-[11px] text-zinc-300 mt-0.5 leading-snug line-clamp-1'
              : 'text-xs text-zinc-300 mt-1.5 leading-relaxed'
          }
        >
          {mission.briefing}
        </p>

        <div
          className={
            isCompactLandscape
              ? 'mt-1.5 bg-[#0B0E11] border border-zinc-800/90 p-2 rounded-sm space-y-1'
              : 'mt-3 bg-[#0B0E11] border border-zinc-800/90 p-2.5 sm:p-3 rounded-sm space-y-1.5'
          }
        >
          <div className="font-mono text-[9px] sm:text-[10px] uppercase tracking-widest text-amber-400">
            Staged Tactical Objectives ({mission.objectives.length} Stages)
          </div>
          {mission.objectives.map((obj, idx) => (
            <div key={obj.id} className="text-xs text-zinc-200 flex items-center justify-between gap-2">
              <div className="min-w-0 flex items-center gap-1.5 truncate">
                <span className="font-mono text-[9px] text-cyan-400 shrink-0">
                  {obj.stageTitle || `STAGE ${idx + 1}`}
                </span>
                <span className="font-medium text-white truncate text-[11px]">{obj.title}</span>
              </div>
              <span className="font-mono text-[9.5px] text-amber-400 shrink-0">0/{obj.targetCount}</span>
            </div>
          ))}
        </div>

        <div className={isCompactLandscape ? 'mt-2' : 'mt-4'}>
          <div className="flex justify-between font-mono text-xs text-zinc-300 mb-1">
            <span className="truncate pr-2 text-[10.5px]">{progress.currentAsset}</span>
            <span className="tabular-nums text-amber-400 shrink-0 text-xs">{progress.percent}%</span>
          </div>
          <ProgressBar value={progress.percent} className="h-1.5 sm:h-2" />
        </div>
        <div className={isCompactLandscape ? 'mt-2 flex justify-end' : 'mt-4 flex justify-end'}>
          <Button
            variant="outline"
            size="sm"
            className={isCompactLandscape ? 'min-h-[30px] py-0.5 px-3 text-xs' : 'min-h-[44px]'}
            onClick={onCancel}
          >
            <XCircle className="w-3.5 h-3.5" /> Cancel Deployment
          </Button>
        </div>
      </div>
    </div>
  );
}
