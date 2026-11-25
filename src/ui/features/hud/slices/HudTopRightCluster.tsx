import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  ChevronRight,
  Gamepad2,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { DirectorTelemetrySnapshot } from '@/src/rendering/RenderingQualityDirector';
import { useGameSessionStore } from '@/src/stores/gameSessionStore';
import { uiStore, useUIStore } from '@/src/stores/uiStore';
import { useFullscreen } from '@/src/ui/app/fullscreen';

export const HudCompactMobileWeaponReadout = React.memo(function HudCompactMobileWeaponReadout() {
  const {
    inVehicle,
    vehicleName,
    vehicleGear,
    vehicleSpeedKmh,
    vehicleHealth,
    weaponName,
    fireMode,
    ammoInMag,
    reserveAmmo,
    isReloading,
    reloadProgress,
  } = useGameSessionStore(
    useShallow((s) => ({
      inVehicle: s.hud.inVehicle,
      vehicleName: s.hud.vehicleName,
      vehicleGear: s.hud.vehicleGear,
      vehicleSpeedKmh: s.hud.vehicleSpeedKmh,
      vehicleHealth: s.hud.vehicleHealth,
      weaponName: s.hud.weaponName,
      fireMode: s.hud.fireMode,
      ammoInMag: s.hud.ammoInMag,
      reserveAmmo: s.hud.reserveAmmo,
      isReloading: s.hud.isReloading,
      reloadProgress: s.hud.reloadProgress,
    }))
  );

  return (
    <div
      data-testid="hud-compact-weapon-readout"
      className="bg-[#0B0E11]/76 border border-white/12 px-2 py-1 rounded-sm font-mono text-right flex items-center gap-2"
    >
      {inVehicle ? (
        <div className="leading-tight">
          <div className="text-[9px] text-emerald-400 uppercase truncate max-w-[96px]">{vehicleName}</div>
          <div className="text-[11px] font-bold text-amber-400 tabular-nums whitespace-nowrap">
            {vehicleGear === 'REVERSE' ? 'REV ' : 'FWD '}
            {vehicleSpeedKmh} KM/H · {vehicleHealth}%
          </div>
        </div>
      ) : (
        <div className="leading-tight">
          <div className="flex items-center justify-end gap-1.5">
            <span className="text-[9px] text-zinc-300 font-bold uppercase">{weaponName}</span>
            <span className="text-[8px] text-amber-400 uppercase">{fireMode}</span>
          </div>
          <div className="tabular-nums leading-none mt-0.5">
            <span className={`text-sm font-bold ${ammoInMag === 0 ? 'text-red-400' : 'text-white'}`}>
              {ammoInMag}
            </span>
            <span className="text-[10px] text-zinc-400"> / {reserveAmmo}</span>
          </div>
          {isReloading && (
            <div className="h-0.5 bg-zinc-800 mt-0.5 overflow-hidden">
              <div
                className="h-full bg-amber-400"
                style={{ width: `${Math.round(reloadProgress * 100)}%` }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
});

export const HudPerfReadout = React.memo(function HudPerfReadout({
  showPerformanceTelemetry,
  qualityTelemetry,
  getQualityTelemetry,
}: {
  showPerformanceTelemetry: boolean;
  qualityTelemetry: DirectorTelemetrySnapshot | null;
  getQualityTelemetry?: () => DirectorTelemetrySnapshot | null;
}) {
  const diagnostics = useGameSessionStore((s) => s.diagnostics);
  const debugFps = useGameSessionStore((s) => s.combatDebug?.performance.fps);
  const liveFps = debugFps ?? diagnostics.fps;
  const [liveTelemetry, setLiveTelemetry] = useState<DirectorTelemetrySnapshot | null>(
    qualityTelemetry
  );

  useEffect(() => {
    setLiveTelemetry(qualityTelemetry);
  }, [qualityTelemetry]);

  useEffect(() => {
    if (!showPerformanceTelemetry || !getQualityTelemetry) return;
    const next = getQualityTelemetry();
    if (next) setLiveTelemetry(next);
  }, [showPerformanceTelemetry, getQualityTelemetry, diagnostics]);

  const activeTelemetry = liveTelemetry ?? qualityTelemetry;

  return (
    <div
      data-testid="hud-performance-readout"
      className="bg-[#080B0F]/88 border border-zinc-800 px-2.5 py-1 rounded-sm font-mono text-[10px] text-zinc-300 tabular-nums flex items-center gap-2"
    >
      <span className="text-emerald-400 font-bold">{Math.round(liveFps || 60)} FPS</span>
      {showPerformanceTelemetry && activeTelemetry && (
        <>
          <span className="text-zinc-600">|</span>
          <span>P95 {activeTelemetry.cpuFrameMsP95.toFixed(1)}ms</span>
          <span className="text-zinc-600">|</span>
          <span>DC {activeTelemetry.drawCalls}</span>
        </>
      )}
    </div>
  );
});

export const HudKillFeed = React.memo(function HudKillFeed({
  extraMarginTop,
}: {
  extraMarginTop: boolean;
}) {
  const killFeed = useGameSessionStore((s) => s.killFeed);
  return (
    <div className={`flex flex-col items-end gap-1.5 ${extraMarginTop ? 'mt-9' : ''}`}>
      {killFeed.map((k) => (
        <div
          key={k.id}
          className="bg-[#0B0E11]/85 border-r-2 border-amber-500 px-2.5 py-1 text-[11px] font-mono flex items-center gap-2"
        >
          <span className="text-cyan-400">{k.killer}</span>
          <span className="text-zinc-500">[{k.weaponName}]</span>
          {k.isHeadshot && <span className="text-amber-400 font-bold">HS</span>}
          <span className="text-red-400">{k.victim}</span>
        </div>
      ))}
    </div>
  );
});

export const HudTopRightCluster = React.memo(function HudTopRightCluster({
  compactHud,
  devModeActive,
  combatDebugOpen,
  combatDebugCollapsed,
  tacticalOverviewOpen,
  touchControlsVisible,
  showFpsCounter,
  showPerformanceTelemetry,
  showKillFeed,
  qualityTelemetry,
  getQualityTelemetry,
  onPause,
}: {
  compactHud: boolean;
  devModeActive: boolean;
  combatDebugOpen: boolean;
  combatDebugCollapsed: boolean;
  tacticalOverviewOpen: boolean;
  touchControlsVisible: boolean;
  showFpsCounter: boolean;
  showPerformanceTelemetry: boolean;
  showKillFeed: boolean;
  qualityTelemetry: DirectorTelemetrySnapshot | null;
  getQualityTelemetry?: () => DirectorTelemetrySnapshot | null;
  onPause?: () => void;
}) {
  const setCombatDebugOpen = useUIStore((s) => s.setCombatDebugOpen);
  const setCombatDebugCollapsed = useUIStore((s) => s.setCombatDebugCollapsed);
  const toggleTacticalOverview = useUIStore((s) => s.toggleTacticalOverview);
  const { isFullscreen, isSupported, toggleFullscreen } = useFullscreen();

  return (
    <div
      className="absolute z-30 flex flex-col items-end gap-1.5 pointer-events-none"
      style={{
        top: 'max(6px, env(safe-area-inset-top, 0px))',
        right: 'max(8px, env(safe-area-inset-right, 0px))',
      }}
    >
      <div
        data-testid="hud-top-right-bar"
        className="flex items-center gap-1 pointer-events-none"
      >
        {compactHud && <HudCompactMobileWeaponReadout />}

        {devModeActive && !combatDebugOpen && !compactHud && (
          <button
            type="button"
            data-testid="hud-combat-debug-launcher"
            aria-label="Open Combat and Performance Diagnostics HUD"
            title="Open Combat and Performance Diagnostics ([F4])"
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setCombatDebugCollapsed(false);
              setCombatDebugOpen(true);
            }}
            className="pointer-events-auto min-w-[40px] min-h-[40px] px-2 bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/60 text-amber-300 rounded-sm flex items-center justify-center gap-1 font-mono text-[10px] font-bold uppercase transition-colors cursor-pointer"
          >
            <BarChart3 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <span className="hidden xl:inline">[F4]</span>
          </button>
        )}

        {devModeActive && combatDebugOpen && combatDebugCollapsed && (
          <button
            type="button"
            data-testid="hud-expand-combat-debug"
            onClick={() => setCombatDebugCollapsed(false)}
            className="pointer-events-auto h-7 px-2 bg-zinc-900/90 hover:bg-zinc-800 border border-amber-500/60 rounded-xs text-amber-300 font-mono text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 transition-colors cursor-pointer"
            title="Restore Combat AI & Ballistics Debugger"
          >
            <BarChart3 className="w-3.5 h-3.5 text-amber-400" />
            <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
          </button>
        )}

        <button
          type="button"
          data-testid="hud-tactical-overview-btn"
          aria-label="Toggle Tactical Overview Drawer"
          aria-expanded={tacticalOverviewOpen}
          title="Toggle Tactical Overview ([TAB])"
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (!tacticalOverviewOpen) {
              uiStore.getState().setTacticalKitOpen(false);
            }
            toggleTacticalOverview();
          }}
          className={`pointer-events-auto ${
            compactHud ? 'min-w-[44px] min-h-[44px] px-1.5' : 'min-w-[40px] min-h-[40px] px-2.5'
          } rounded-sm border flex items-center justify-center gap-1.5 font-mono text-[10px] transition-colors cursor-pointer ${
            tacticalOverviewOpen
              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300'
              : 'bg-[#0B0E11]/85 border-zinc-700 text-zinc-300 hover:bg-[#141920]'
          }`}
        >
          <Layers className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          {!compactHud && <span className="hidden xl:inline">[TAB] INTEL</span>}
        </button>

        <button
          type="button"
          aria-label="Toggle Touch Controls"
          title={touchControlsVisible ? 'Hide Touch Controls' : 'Show Touch Controls'}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            uiStore.getState().toggleTouchHudOverride(touchControlsVisible);
          }}
          className={`pointer-events-auto ${
            compactHud ? 'min-w-[44px] min-h-[44px] px-1.5' : 'min-w-[40px] min-h-[40px] px-2'
          } rounded-sm border flex items-center justify-center gap-1 font-mono text-[10px] transition-colors cursor-pointer ${
            touchControlsVisible
              ? 'bg-amber-500/20 border-amber-400 text-amber-300'
              : 'bg-[#0B0E11]/80 border-zinc-700 text-zinc-300 hover:bg-[#141920]'
          }`}
        >
          <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
          {!compactHud && <span className="hidden xl:inline">TOUCH</span>}
        </button>

        {isSupported && (
          <button
            type="button"
            data-testid="hud-fullscreen-btn"
            aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              void toggleFullscreen();
            }}
            className={`pointer-events-auto ${
              compactHud ? 'min-w-[44px] min-h-[44px] px-1.5' : 'min-w-[40px] min-h-[40px] px-2'
            } bg-[#0B0E11]/85 hover:bg-[#141920] border ${
              isFullscreen ? 'border-amber-500/60 text-amber-300' : 'border-zinc-700 text-zinc-300'
            } rounded-sm flex items-center justify-center transition-colors cursor-pointer`}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        )}

        {onPause && (
          <button
            type="button"
            data-testid="hud-pause-btn"
            aria-label="Pause Mission"
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onPause();
            }}
            className={`pointer-events-auto ${
              compactHud ? 'min-w-[44px] min-h-[44px] px-1.5' : 'min-w-[40px] min-h-[40px] px-2'
            } bg-[#0B0E11]/85 hover:bg-[#141920] border border-zinc-700 rounded-sm text-zinc-100 flex items-center justify-center transition-colors cursor-pointer`}
          >
            <Pause className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {(showFpsCounter || showPerformanceTelemetry) && (
        <HudPerfReadout
          showPerformanceTelemetry={showPerformanceTelemetry}
          qualityTelemetry={qualityTelemetry}
          getQualityTelemetry={getQualityTelemetry}
        />
      )}

      {!compactHud && showKillFeed && (
        <HudKillFeed extraMarginTop={devModeActive && combatDebugOpen && combatDebugCollapsed} />
      )}
    </div>
  );
});
