import { useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { getMissionById } from '@/src/data/missions';
import { DebriefSummary } from '@/src/stores/gameSessionStore';
import { useProgressionStore } from '@/src/stores/progressionStore';
import { HardwareQaModal } from '@/src/ui/features/settings/HardwareQaModal';
import { Button } from '@/src/ui/primitives/Button';
import { Card, CardContent } from '@/src/ui/primitives/Card';
import { DialogShell } from '@/src/ui/primitives/DialogShell';
import { AfterActionPanel } from './AfterActionPanel';
import { CampaignRebasePanel } from './CampaignRebasePanel';
import { DebriefFooter } from './DebriefFooter';
import { DebriefHeader } from './DebriefHeader';
import { DebriefMetrics } from './DebriefMetrics';
import { DebriefModalProps } from './debriefModalProps';
import { RankRewardsPanel } from './RankRewardsPanel';

export function VictoryModal({
  debrief,
  onRetry,
  onNextMission,
  onReturnMenu,
  gpuRenderer,
}: DebriefModalProps & { debrief: DebriefSummary }) {
  const xp = useProgressionStore((s) => s.save.xp);
  const [qaOpen, setQaOpen] = useState(false);
  const nextOperationRef = useRef<HTMLButtonElement | null>(null);

  const mission = getMissionById(debrief.missionId);
  const hasNext = debrief.missionId < 5;
  const showRebasePanel =
    debrief.replayMode === 'campaign_replay' &&
    Boolean(debrief.stagedRebaseDiff?.hasCanonicalDifference) &&
    Boolean(debrief.pendingRebaseDrafts && debrief.pendingRebaseDrafts.length > 0);

  return (
    <DialogShell
      ariaLabel={`Operation Accomplished: ${mission.codeName}`}
      className="fixed inset-0 z-30 bg-[#0B0E11]/95 flex items-start sm:items-center justify-center overflow-y-auto"
      style={{
        paddingTop: 'max(12px, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(12px, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(14px, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(14px, env(safe-area-inset-right, 0px))',
      }}
      onEscape={qaOpen ? undefined : onReturnMenu}
      trapFocus={!qaOpen}
      initialFocusRef={nextOperationRef}
    >
      <Card className="max-w-2xl w-full border-zinc-700 my-auto">
        <CardContent className="space-y-4 [@media(max-height:460px)]:space-y-2.5 p-4 sm:p-6 [@media(max-height:460px)]:p-3.5">
          <DebriefHeader codeName={mission.codeName} title={mission.title} debrief={debrief} />

          <DebriefMetrics debrief={debrief} />

          <RankRewardsPanel debrief={debrief} xp={xp} />

          <AfterActionPanel debrief={debrief} />

          {showRebasePanel && debrief.stagedRebaseDiff && debrief.pendingRebaseDrafts && (
            <CampaignRebasePanel
              missionId={debrief.missionId}
              affectedDownstreamMissions={debrief.stagedRebaseDiff.affectedDownstreamMissions}
              pendingRebaseDrafts={debrief.pendingRebaseDrafts}
            />
          )}

          <DebriefFooter
            onOpenSystemInfo={() => setQaOpen(true)}
            onReturnMenu={onReturnMenu}
            onRetry={onRetry}
            afterReplay={
              hasNext ? (
                <Button
                  ref={nextOperationRef}
                  className="min-h-[44px]"
                  onClick={() => onNextMission(debrief.missionId + 1)}
                >
                  <Play className="w-4 h-4 fill-current" /> Next Operation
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
