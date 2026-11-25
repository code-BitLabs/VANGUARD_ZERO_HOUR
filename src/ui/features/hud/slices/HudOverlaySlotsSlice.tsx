import React, { Suspense } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { InputManager } from '@/src/engine/input/InputManager';
import { SquadCommandSource, SquadOrderType } from '@/src/schemas/events.schema';
import { WeaponId } from '@/src/schemas/weapon.schema';
import { useGameSessionStore } from '@/src/stores/gameSessionStore';
import { getMissionVisualProfile } from '@/src/world/VisualBible';
type MissionVisualProfile = ReturnType<typeof getMissionVisualProfile>;
import { SquadCommandHud } from '../SquadCommandHud';
import { DownedActionOverlay, TacticalOverviewDrawer } from '../TacticalOverlays';
import { calcObjectiveDistance } from './hudObjectiveUtils';

const LazyMobileTouchControls = React.lazy(() =>
  import('@/src/ui/features/touch/MobileTouchControls').then((m) => ({ default: m.MobileTouchControls }))
);


export const HudTacticalOverviewSlot = React.memo(function HudTacticalOverviewSlot({
  missionVisualProfile,
  tacticalOverviewOpen,
  onClose,
}: {
  missionVisualProfile: MissionVisualProfile;
  tacticalOverviewOpen: boolean;
  onClose: () => void;
}) {
  const hud = useGameSessionStore((s) => s.hud);
  const completedObjectivesCount = hud.objectives.filter((o) => o.completed).length;

  return (
    <TacticalOverviewDrawer
      hud={hud}
      missionVisualProfile={missionVisualProfile}
      tacticalOverviewOpen={tacticalOverviewOpen}
      completedObjectivesCount={completedObjectivesCount}
      formatObjectiveDistance={(o) => calcObjectiveDistance(o, hud.playerX, hud.playerZ)}
      onClose={onClose}
    />
  );
});

export const HudSoloTraumaSlot = React.memo(function HudSoloTraumaSlot() {
  const { deploymentMode, soloTraumaKit } = useGameSessionStore(
    useShallow((s) => ({
      deploymentMode: s.hud.deploymentMode,
      soloTraumaKit: s.hud.soloTraumaKit,
    }))
  );
  if (deploymentMode !== 'solo' || !soloTraumaKit) return null;

  return (
    <div
      data-testid="hud-solo-trauma-status"
      className="absolute bottom-[104px] left-3 xl:bottom-32 xl:left-4 z-20 bg-[#0B0E11]/86 border border-zinc-800 rounded-sm px-2.5 py-1.5 font-mono text-[10px] flex items-center gap-2 pointer-events-none"
    >
      <span className="text-amber-400 font-bold uppercase tracking-wider">SOLO OPERATOR</span>
      <span className="text-zinc-700">|</span>
      <span className={soloTraumaKit.chargesRemaining > 0 ? 'text-emerald-400 font-semibold' : 'text-zinc-500'}>
        TRAUMA REVIVE {soloTraumaKit.chargesRemaining}/{soloTraumaKit.maxCharges}
      </span>
    </div>
  );
});

export const HudDownedOverlaySlot = React.memo(function HudDownedOverlaySlot({
  onTriggerSoloSelfRecovery,
  onRestartCheckpoint,
  onRestartMission,
  onAbort,
}: {
  onTriggerSoloSelfRecovery?: () => boolean | void;
  onRestartCheckpoint?: () => void;
  onRestartMission?: () => void;
  onAbort?: () => void;
}) {
  const downedState = useGameSessionStore((s) => s.downedState);
  if (!downedState?.active) return null;
  return (
    <DownedActionOverlay
      downedState={downedState}
      onTriggerSoloSelfRecovery={onTriggerSoloSelfRecovery}
      onRestartCheckpoint={onRestartCheckpoint}
      onRestartMission={onRestartMission}
      onAbort={onAbort}
    />
  );
});

export const HudSquadCommandSlot = React.memo(function HudSquadCommandSlot({
  compactHud,
  downedActive,
  fieldSwapOpen,
  onFieldSwapOpenChange,
  onIssueSquadCommand,
  onSwapFieldWeapon,
}: {
  compactHud: boolean;
  downedActive: boolean;
  fieldSwapOpen?: boolean;
  onFieldSwapOpenChange?: (open: boolean) => void;
  onIssueSquadCommand?: (
    order: SquadOrderType,
    source: SquadCommandSource,
    operatorId?: string
  ) => void;
  onSwapFieldWeapon: (replaceSlotIndex: number, nextWeaponId: WeaponId) => void;
}) {
  const deploymentMode = useGameSessionStore((s) => s.hud.deploymentMode);
  return (
    <SquadCommandHud
      compactHud={compactHud}
      downedActive={downedActive}
      swapOpen={fieldSwapOpen}
      onSwapOpenChange={onFieldSwapOpenChange}
      onIssueCommand={deploymentMode === 'solo' ? undefined : onIssueSquadCommand}
      onSwapFieldWeapon={onSwapFieldWeapon}
    />
  );
});

export const HudTouchControlsSlot = React.memo(function HudTouchControlsSlot({
  inputManager,
  onIssueSquadCommand,
}: {
  inputManager: InputManager | null;
  onIssueSquadCommand?: (
    order: SquadOrderType,
    source: SquadCommandSource,
    operatorId?: string
  ) => void;
}) {
  const hud = useGameSessionStore((s) => s.hud);
  return (
    <Suspense fallback={null}>
      <LazyMobileTouchControls
        inputManager={inputManager}
        hud={hud}
        onIssueSquadCommand={hud.deploymentMode === 'solo' ? undefined : onIssueSquadCommand}
      />
    </Suspense>
  );
});
