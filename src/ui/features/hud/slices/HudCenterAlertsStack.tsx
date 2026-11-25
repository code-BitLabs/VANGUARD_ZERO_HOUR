import React from 'react';
import { AlertTriangle, Bomb } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useGameSessionStore } from '@/src/stores/gameSessionStore';
import { useMissionSelectionStore } from '@/src/stores/missionSelectionStore';

export const HudCenterAlertsStack = React.memo(function HudCenterAlertsStack({
  compactHud,
  downedActive,
  touchControlsVisible,
}: {
  compactHud: boolean;
  downedActive: boolean;
  touchControlsVisible: boolean;
}) {
  const {
    activeBossLabel,
    activeBossHealthPct,
    activeBossVulnerable,
    activeBossPhaseLabel,
    incomingThreatWarning,
    spawnProtectionSec,
    missionAlert,
    ordnance,
    inVehicle,
  } = useGameSessionStore(
    useShallow((s) => ({
      activeBossLabel: s.hud.activeBossLabel,
      activeBossHealthPct: s.hud.activeBossHealthPct,
      activeBossVulnerable: s.hud.activeBossVulnerable,
      activeBossPhaseLabel: s.hud.activeBossPhaseLabel,
      incomingThreatWarning: s.hud.incomingThreatWarning,
      spawnProtectionSec: s.hud.spawnProtectionSec,
      missionAlert: s.hud.missionAlert,
      ordnance: s.hud.ordnance,
      inVehicle: s.hud.inVehicle,
    }))
  );
  const hasSeenVehicleHint = useMissionSelectionStore((s) => s.hasSeenVehicleControlHint);
  const markVehicleHintSeen = useMissionSelectionStore((s) => s.markVehicleControlHintSeen);

  return (
    <>
      {activeBossLabel && (
        <div
          data-testid="hud-boss-bar"
          className={`${
            compactHud ? 'w-40 min-[780px]:w-64' : 'w-48 sm:w-64'
          } bg-[#0B0E11]/82 border px-2 py-1 rounded-sm shadow-sm transition-colors ${
            activeBossVulnerable ? 'border-amber-400/85' : 'border-red-500/55'
          }`}
        >
          <div className="flex justify-between items-center font-mono text-[9px] sm:text-[10px] leading-none mb-0.5 gap-1">
            <span
              className={`truncate ${
                compactHud ? 'max-w-[112px] min-[780px]:max-w-[190px]' : 'max-w-[135px] sm:max-w-[190px]'
              } ${
                activeBossVulnerable ? 'text-amber-300 font-bold' : 'text-red-300'
              }`}
            >
              {activeBossLabel}
            </span>
            <span className="tabular-nums font-bold text-zinc-100 shrink-0">
              {Math.round(activeBossHealthPct * 100)}%
            </span>
          </div>
          <div className="h-1 bg-zinc-800/90 overflow-hidden">
            <div
              className={`h-full transition-all duration-150 ${
                activeBossVulnerable ? 'bg-amber-400' : 'bg-red-500'
              }`}
              style={{ width: `${Math.round(activeBossHealthPct * 100)}%` }}
            />
          </div>
          {activeBossPhaseLabel && (
            <div
              data-testid="hud-boss-phase"
              className={`mt-0.5 font-mono text-[8.5px] uppercase tracking-wider leading-none ${
                activeBossVulnerable ? 'text-amber-300 font-bold' : 'text-zinc-400'
              }`}
            >
              {activeBossPhaseLabel}
            </div>
          )}
        </div>
      )}

      {incomingThreatWarning && !downedActive && (
        <div
          data-testid="hud-incoming-threat-warning"
          className={`border-2 px-3 py-1 rounded-sm shadow-xl flex flex-col items-center min-w-[200px] ${
            incomingThreatWarning.kind === 'grenade'
              ? 'bg-amber-950/94 border-amber-400'
              : 'bg-red-950/92 border-red-500'
          }`}
        >
          <div
            className={`font-display text-[11px] sm:text-xs font-bold uppercase tracking-widest flex items-center gap-1.5 ${
              incomingThreatWarning.kind === 'grenade' ? 'text-amber-200' : 'text-red-300'
            }`}
          >
            {incomingThreatWarning.kind === 'grenade' ? (
              <Bomb className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
            )}
            <span>{incomingThreatWarning.label}</span>
          </div>
          <div className="w-full h-1 bg-zinc-900 mt-1 overflow-hidden">
            <div
              className={`h-full transition-all duration-75 ${
                incomingThreatWarning.kind === 'grenade' ? 'bg-amber-400' : 'bg-red-500'
              }`}
              style={{ width: `${Math.round(incomingThreatWarning.progress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {(spawnProtectionSec ?? 0) > 0 && !downedActive && (
        <div
          data-testid="hud-spawn-protection"
          className={`bg-cyan-950/88 border border-cyan-400/70 rounded-sm font-mono uppercase tracking-wider text-cyan-300 shadow-md whitespace-nowrap ${
            compactHud ? 'px-2 py-0.5 text-[8.5px]' : 'px-2.5 py-0.5 text-[9.5px]'
          }`}
        >
          SPAWN COVER SHIELD ACTIVE ({spawnProtectionSec?.toFixed(1)}s)
        </div>
      )}

      {missionAlert && (
        <div
          className={`bg-[#141920]/90 border border-amber-500/70 rounded-sm font-display uppercase tracking-widest text-amber-400 shadow-lg text-center ${
            compactHud ? 'px-2.5 py-0.5 text-[10px]' : 'px-3 py-1 text-[11px] sm:text-xs'
          }`}
        >
          {missionAlert}
        </div>
      )}

      {ordnance && ordnance.nukePendingConfirmSec > 0 && (
        <div className="bg-[#1b1010]/95 border-2 border-red-500 px-3.5 py-1.5 rounded-sm text-center shadow-2xl">
          <div className="font-display text-xs sm:text-sm font-bold uppercase tracking-widest text-red-400 flex items-center justify-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            CONFIRM TRIDENT-X ({ordnance.nukePendingConfirmSec.toFixed(1)}s)
          </div>
          {!compactHud && (
            <div className="font-mono text-[11px] text-zinc-200 mt-1">
              PRESS [ENTER] TO AUTHORIZE ({ordnance.sandboxAuthorized ? 'SANDBOX' : `${ordnance.nukeCost} REQ`}) · [BACKSPACE] CANCEL
            </div>
          )}
        </div>
      )}

      {ordnance && ordnance.nukeCountdownSec > 0 && (
        <div className="bg-red-950/95 border-2 border-amber-400 px-4 py-1.5 rounded-sm text-center shadow-2xl">
          <div className="font-display text-xs sm:text-sm font-bold uppercase tracking-widest text-amber-300">
            STRATEGIC IMPACT IN {ordnance.nukeCountdownSec.toFixed(1)}s — SEEK COVER
          </div>
        </div>
      )}

      {ordnance && ordnance.inFalloutZone && (
        <div className="bg-amber-950/90 border border-amber-500 px-2.5 py-0.5 rounded-sm font-mono text-[10px] text-amber-300 tracking-wider">
          FALLOUT ZONE (-4.5 HP/S) · {ordnance.falloutRemainingSec.toFixed(0)}s
        </div>
      )}

      {!touchControlsVisible && inVehicle && !hasSeenVehicleHint && (
        <div
          data-testid="vehicle-control-hint"
          className="pointer-events-auto bg-[#0B0E11]/95 border border-amber-400/80 px-3 py-1.5 rounded-sm shadow-xl flex items-center gap-2.5"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <span className="font-mono text-[10px] text-zinc-100">
            <strong className="text-amber-400">VEHICLE:</strong> [W/S] Gas/Rev · [A/D] Steer · [Space] Drift · [LMB] Turret · [E] Exit
          </span>
          <button
            type="button"
            data-testid="dismiss-vehicle-hint"
            onClick={(e) => {
              e.stopPropagation();
              markVehicleHintSeen();
            }}
            className="px-2 py-0.5 bg-amber-500 text-zinc-950 font-mono text-[10px] font-bold uppercase rounded-xs shrink-0 cursor-pointer"
          >
            Got It
          </button>
        </div>
      )}
    </>
  );
});
