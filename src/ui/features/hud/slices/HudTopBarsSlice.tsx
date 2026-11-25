import React from 'react';
import { useGameSessionStore } from '@/src/stores/gameSessionStore';
import { useSettingsStore } from '@/src/stores/settingsStore';
import { HudCompassStrip } from './HudCompassStrip';
import { HudCenterAlertsStack } from './HudCenterAlertsStack';

export { HudCompassStrip } from './HudCompassStrip';
export { HudCenterAlertsStack } from './HudCenterAlertsStack';
export {
  HudTopLeftCluster,
  HudRadarSlot,
  HudObjectivesCard,
  HudCompactMobileVitals,
} from './HudTopLeftCluster';
export {
  HudTopRightCluster,
  HudCompactMobileWeaponReadout,
  HudPerfReadout,
  HudKillFeed,
} from './HudTopRightCluster';

export const HudTopCenterStack = React.memo(function HudTopCenterStack({
  showCompass,
  compactHud,
  viewportWidth = 1024,
  downedActive,
  pointerLocked,
  combatDebugOpen,
  touchControlsVisible,
  isCoarsePointer,
  hudMode,
  onRequestPointerLock,
}: {
  showCompass: boolean;
  compactHud: boolean;
  viewportWidth?: number;
  downedActive: boolean;
  pointerLocked: boolean;
  combatDebugOpen: boolean;
  touchControlsVisible: boolean;
  isCoarsePointer: boolean;
  hudMode: 'adaptive' | 'minimal' | 'expanded';
  onRequestPointerLock: () => void;
}) {
  const inputSettings = useSettingsStore((s) => s.input);
  const leftFireTopLeft =
    touchControlsVisible &&
    (inputSettings.leftFireEnabled || inputSettings.touchControlProfile === 'three_finger');
  const narrowShiftRight = compactHud && viewportWidth < 760 && leftFireTopLeft;

  const isIntenseCombat = useGameSessionStore(
    (s) =>
      hudMode === 'adaptive' &&
      (s.hud.isAds || s.hud.crosshairSpread > 0.036 || Boolean(s.hud.incomingThreatWarning))
  );
  const secondaryChromeOpacity =
    hudMode === 'minimal' ? 0.78 : hudMode === 'adaptive' && isIntenseCombat ? 0.84 : 1.0;

  return (
    <div
      data-testid="hud-top-center-strip"
      className={`absolute -translate-x-1/2 z-20 flex flex-col items-center gap-1 transition-opacity duration-150 max-w-[min(92vw,420px)] ${
        narrowShiftRight ? 'left-[57%]' : 'left-1/2'
      }`}
      style={{
        top: 'max(6px, env(safe-area-inset-top, 0px))',
        opacity: secondaryChromeOpacity,
      }}
    >
      {showCompass && <HudCompassStrip compactHud={compactHud} />}

      {!pointerLocked && !combatDebugOpen && !touchControlsVisible && !isCoarsePointer && (
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onRequestPointerLock();
          }}
          className="pointer-events-auto bg-[#0B0E11]/90 hover:bg-[#141920] border border-cyan-500/60 px-2.5 py-0.5 rounded-sm font-mono text-[9.5px] xl:text-[10px] uppercase tracking-wider text-cyan-300 whitespace-nowrap transition-colors cursor-pointer"
        >
          Cursor Free — Click View to Lock · Drag to Aim
        </button>
      )}

      <HudCenterAlertsStack
        compactHud={compactHud}
        downedActive={downedActive}
        touchControlsVisible={touchControlsVisible}
      />
    </div>
  );
});
