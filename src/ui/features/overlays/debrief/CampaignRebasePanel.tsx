import { useState } from 'react';
import { GitBranch } from 'lucide-react';
import { CampaignEventDraft } from '@/src/campaign/CampaignEventLedger';
import { useProgressionStore } from '@/src/stores/progressionStore';
import { Button } from '@/src/ui/primitives/Button';

interface CampaignRebasePanelProps {
  missionId: number;
  affectedDownstreamMissions: readonly number[];
  pendingRebaseDrafts: readonly CampaignEventDraft[];
}

export function CampaignRebasePanel({
  missionId,
  affectedDownstreamMissions,
  pendingRebaseDrafts,
}: CampaignRebasePanelProps) {
  const commitStagedCampaignRebase = useProgressionStore((s) => s.commitStagedCampaignRebase);
  const [rebaseHandled, setRebaseHandled] = useState<'committed' | 'kept' | null>(null);

  return (
    <div
      data-testid="debrief-campaign-rebase-panel"
      className="bg-amber-950/25 border border-amber-500/70 p-3 rounded-sm space-y-2"
    >
      <div className="font-mono text-[10px] uppercase tracking-wider text-amber-300 font-bold flex items-center gap-1.5">
        <GitBranch className="w-3.5 h-3.5" /> Campaign Timeline Divergence Detected
      </div>
      <p className="text-xs text-zinc-200 leading-snug">
        This Campaign Replay produced new strategic outcomes affecting{' '}
        {affectedDownstreamMissions.length > 0
          ? `Operations ${affectedDownstreamMissions.map((m) => `0${m}`).join(', ')}`
          : 'the campaign ledger'}
        .
      </p>
      {rebaseHandled === null ? (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="primary"
            data-testid="confirm-campaign-rebase-btn"
            onClick={() => {
              commitStagedCampaignRebase(missionId, [...pendingRebaseDrafts]);
              setRebaseHandled('committed');
            }}
          >
            Commit &amp; Rebase Timeline
          </Button>
          <Button size="sm" variant="outline" onClick={() => setRebaseHandled('kept')}>
            Keep Original Canonical Timeline
          </Button>
        </div>
      ) : (
        <div className="font-mono text-[10px] text-emerald-400">
          {rebaseHandled === 'committed'
            ? 'Canonical campaign ledger rebased with new operation outcomes.'
            : 'Original canonical campaign timeline preserved.'}
        </div>
      )}
    </div>
  );
}
