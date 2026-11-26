import { useMemo, useState } from 'react';
import { MISSION_LOADOUT_RECOMMENDATIONS } from '@/src/data/attachments';
import { getMissionById } from '@/src/data/missions';
import { getSoloMissionPreparationSummary } from '@/src/campaign/DeploymentConfigValidator';
import { DeploymentMode } from '@/src/schemas/campaign.schema';
import { WeaponId } from '@/src/schemas/weapon.schema';
import { useMissionSelectionStore } from '@/src/stores/missionSelectionStore';
import { useProgressionStore } from '@/src/stores/progressionStore';
import { SecondaryDrawerTab } from '@/src/ui/features/campaign/CampaignSecondaryDrawers';
import { useViewportMode } from '@/src/ui/app/useViewportMode';
import { CommanderLoadoutSection } from './operation/CommanderLoadoutSection';
import { FireteamRosterSection } from './operation/FireteamRosterSection';
import { OperationStepHeader } from './operation/OperationStepHeader';
import { SoloPreparationSection } from './operation/SoloPreparationSection';

interface StepConfigureOperationProps {
  missionId: number;
  deploymentMode: DeploymentMode;
  onOpenWorkbench: (weaponId: WeaponId, slotLabel: string) => void;
  onOpenSecondaryDrawer: (tab: SecondaryDrawerTab) => void;
  onUiClick: () => void;
}

export function StepConfigureOperation({
  missionId,
  deploymentMode,
  onOpenWorkbench,
  onOpenSecondaryDrawer,
  onUiClick,
}: StepConfigureOperationProps) {
  const difficulty = useMissionSelectionStore((s) => s.difficulty);
  const replayMode = useMissionSelectionStore((s) => s.replayMode);
  const activeModifiersCount = useProgressionStore((s) => s.save.activeModifiers?.length ?? 0);
  const viewport = useViewportMode();
  const isCompactLandscape = viewport.isCompactLandscape;

  const [presetFeedback, setPresetFeedback] = useState<string | null>(null);

  const mission = getMissionById(missionId);
  const missionRecommendation = MISSION_LOADOUT_RECOMMENDATIONS[missionId];
  const soloPreparation = useMemo(() => getSoloMissionPreparationSummary(missionId), [missionId]);

  return (
    <div
      data-testid="campaign-step-configure"
      className={isCompactLandscape ? 'space-y-3' : 'space-y-5'}
    >
      <OperationStepHeader
        missionCodeName={mission.codeName}
        deploymentMode={deploymentMode}
        difficulty={difficulty}
        replayMode={replayMode}
        activeModifiersCount={activeModifiersCount}
        isCompactLandscape={isCompactLandscape}
        onUiClick={onUiClick}
        onOpenSecondaryDrawer={onOpenSecondaryDrawer}
      />

      {deploymentMode === 'fireteam' ? (
        <FireteamRosterSection
          isCompactLandscape={isCompactLandscape}
          presetFeedback={presetFeedback}
          onPresetFeedback={setPresetFeedback}
          onUiClick={onUiClick}
        />
      ) : (
        <SoloPreparationSection
          missionTitle={mission.title}
          preparation={soloPreparation}
          isCompactLandscape={isCompactLandscape}
        />
      )}

      <CommanderLoadoutSection
        deploymentMode={deploymentMode}
        isCompactLandscape={isCompactLandscape}
        missionRecommendationSummary={missionRecommendation?.summary}
        soloPreparation={soloPreparation}
        onOpenWorkbench={onOpenWorkbench}
        presetFeedback={presetFeedback}
        onPresetFeedback={setPresetFeedback}
        onUiClick={onUiClick}
      />
    </div>
  );
}
