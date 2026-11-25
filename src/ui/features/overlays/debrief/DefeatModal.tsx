import { useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { getMissionById } from '@/src/data/missions';
import { Difficulty } from '@/src/schemas/common.schema';
import { DebriefSummary } from '@/src/stores/gameSessionStore';
import { useMissionSelectionStore } from '@/src/stores/missionSelectionStore';
import { useProgressionStore } from '@/src/stores/progressionStore';
import { HardwareQaModal } from '@/src/ui/features/settings/HardwareQaModal';
import { Button } from '@/src/ui/primitives/Button';
import { Card, CardContent } from '@/src/ui/primitives/Card';
import { DialogShell } from '@/src/ui/primitives/DialogShell';
import { AfterActionPanel } from './AfterActionPanel';
import { DebriefFooter } from './DebriefFooter';
import { DebriefHeader } from './DebriefHeader';
import { DebriefMetrics } from './DebriefMetrics';
import { DebriefModalProps } from './debriefModalProps';
import { RankRewardsPanel } from './RankRewardsPanel';

const DIFFICULTY_OPTIONS: readonly Difficulty[] = ['easy', 'normal', 'hard', 'extreme'];

export function DefeatModal({
  debrief,
  onRestartCheckpoint,
  onRetry,
  onChangeDifficulty,
  onReturnMenu,
  gpuRenderer,
}: DebriefModalProps & { debrief: DebriefSummary }) {
  const xp = useProgressionStore((s) => s.save.xp);
  const selectedDifficulty = useMissionSelectionStore((s) => s.difficulty);
  const setDifficulty = useMissionSelectionStore((s) => s.setDifficulty);
  const [qaOpen, setQaOpen] = useState(false);
  const restartCheckpointRef = useRef<HTMLButtonElement | null>(null);
  const replayMissionRef = useRef<HTMLButtonElement | null>(null);

  const mission = getMissionById(debrief.missionId);
  const showRestartCheckpoint = Boolean(debrief.canRestartCheckpoint && onRestartCheckpoint);
  const initialFocusRef = showRestartCheckpoint ? restartCheckpointRef : replayMissionRef;

  return (
    <DialogShell
      ariaLabel={`Mission Failed: ${mission.codeName}`}
      className="fixed inset-0 z-30 bg-[#0B0E11]/95 flex items-start sm:items-center justify-center overflow-y-auto"
      style={{
        paddingTop: 'max(12px, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(12px, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(14px, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(14px, env(safe-area-inset-right, 0px))',
      }}
      onEscape={qaOpen ? undefined : onReturnMenu}
      trapFocus={!qaOpen}
      initialFocusRef={initialFocusRef}
    >
      <Card className="max-w-2xl w-full border-zinc-700 my-auto">
        <CardContent className="space-y-4 [@media(max-height:460px)]:space-y-2.5 p-4 sm:p-6 [@media(max-height:460px)]:p-3.5">
          <DebriefHeader codeName={mission.codeName} title={mission.title} debrief={debrief} />

          <DebriefMetrics debrief={debrief} />

          {debrief.fatalSource && (
            <div
              data-testid="debrief-fatal-breakdown"
              className="bg-red-950/35 border border-red-500/60 p-3 rounded-sm font-mono text-xs space-y-1.5"
            >
              <div className="text-[10px] uppercase tracking-wider text-red-400 font-bold">
                Fatal Engagement Telemetry
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-zinc-200">
                <div>
                  <span className="text-zinc-400 block text-[10px]">ATTACKER</span>
                  <span className="font-bold text-red-300">
                    {debrief.fatalSource.attackerName} ({debrief.fatalSource.attackerArchetype})
                  </span>
                </div>
                <div>
                  <span className="text-zinc-400 block text-[10px]">WEAPON</span>
                  <span className="text-amber-300">{debrief.fatalSource.weaponLabel}</span>
                </div>
                <div>
                  <span className="text-zinc-400 block text-[10px]">RANGE / HIT ZONE</span>
                  <span className="text-cyan-300">
                    {debrief.fatalSource.distanceMeters}m · {debrief.fatalSource.hitZone.toUpperCase()}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="bg-[#0B0E11] border border-zinc-800 p-3 rounded-sm space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              <span>Adjust Difficulty Before Redeploying</span>
              <span className="text-amber-400">Active: {selectedDifficulty.toUpperCase()}</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {DIFFICULTY_OPTIONS.map((diff) => (
                <button
                  key={diff}
                  type="button"
                  data-testid={`debrief-difficulty-${diff}`}
                  onClick={() => {
                    setDifficulty(diff);
                    onChangeDifficulty?.(diff);
                  }}
                  className={`py-1.5 px-2 rounded-xs border font-mono text-[10px] uppercase font-bold transition-colors cursor-pointer ${
                    selectedDifficulty === diff
                      ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                      : 'bg-[#141920] border-zinc-800 text-zinc-400 hover:border-zinc-600'
                  }`}
                >
                  {diff}
                </button>
              ))}
            </div>
          </div>

          <RankRewardsPanel debrief={debrief} xp={xp} />

          <AfterActionPanel debrief={debrief} />

          <DebriefFooter
            onOpenSystemInfo={() => setQaOpen(true)}
            onReturnMenu={onReturnMenu}
            onRetry={onRetry}
            retryButtonRef={replayMissionRef}
            beforeReplay={
              showRestartCheckpoint ? (
                <Button
                  ref={restartCheckpointRef}
                  className="min-h-[44px]"
                  onClick={onRestartCheckpoint}
                >
                  <RotateCcw className="w-4 h-4" /> Restart Checkpoint
                </Button>
              ) : undefined
            }
          />
        </CardContent>
      </Card>
      <HardwareQaModal open={qaOpen} onClose={() => setQaOpen(false)} gpuRenderer={gpuRenderer} />
    </DialogShell>
  );
}
