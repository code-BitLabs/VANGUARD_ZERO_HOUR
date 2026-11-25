import React, { useEffect, useState } from 'react';
import {
  Crosshair,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useGameSessionStore } from '@/src/stores/gameSessionStore';
import { useSettingsStore } from '@/src/stores/settingsStore';
import { pickActiveObjective, calcObjectiveDistance } from './hudObjectiveUtils';

export const HudLowHealthVignette = React.memo(function HudLowHealthVignette() {
  const { health, maxHealth, suppressionLevel } = useGameSessionStore(
    useShallow((s) => ({
      health: s.hud.health,
      maxHealth: s.hud.maxHealth,
      suppressionLevel: s.hud.suppressionLevel ?? 0,
    }))
  );
  const criticalHp = health > 0 && health / Math.max(1, maxHealth) < 0.35;
  const suppressed = suppressionLevel > 0.08;
  if (!criticalHp && !suppressed) return null;
  return (
    <>
      {suppressed && (
        <div
          data-testid="hud-suppression-vignette"
          className="absolute inset-0 pointer-events-none transition-opacity duration-150"
          style={{
            boxShadow: `inset 0 0 ${Math.round(90 + suppressionLevel * 75)}px rgba(6, 10, 16, ${Math.min(0.42, suppressionLevel * 0.36).toFixed(2)})`,
          }}
        />
      )}
      {criticalHp && (
        <div
          className="absolute inset-0 pointer-events-none transition-opacity duration-200"
          style={{
            boxShadow: `inset 0 0 120px rgba(220, 38, 38, ${Math.min(0.65, 0.62 - (health / Math.max(1, maxHealth)) * 0.9)})`,
          }}
        />
      )}
    </>
  );
});

export const HudWorldObjectiveMarker = React.memo(function HudWorldObjectiveMarker({
  downedActive,
}: {
  downedActive: boolean;
}) {
  const { playerX, playerZ, objectives, squadOrderPing } = useGameSessionStore(
    useShallow((s) => ({
      playerX: Math.round(s.hud.playerX * 2) * 0.5,
      playerZ: Math.round(s.hud.playerZ * 2) * 0.5,
      objectives: s.hud.objectives,
      squadOrderPing: s.hud.squadOrderPing ?? null,
    }))
  );

  if (downedActive) return null;
  const activeObjective = pickActiveObjective(objectives);
  const showObj =
    Boolean(activeObjective) &&
    !activeObjective!.completed &&
    Boolean(activeObjective!.markerPos) &&
    activeObjective!.screenX !== undefined &&
    activeObjective!.screenY !== undefined;

  if (!showObj && !squadOrderPing) {
    return null;
  }

  return (
    <>
      {showObj && activeObjective && (
        <div
          data-testid="hud-world-objective-marker"
          className="absolute inset-0 z-15 pointer-events-none transition-transform duration-75 will-change-transform"
          style={{
            transform: `translate3d(${Math.round(activeObjective.screenX! * 1000) / 10}%, ${Math.round(activeObjective.screenY! * 1000) / 10}%, 0)`,
          }}
        >
          <div className="inline-flex flex-col items-center -translate-x-1/2 -translate-y-1/2">
            <div
              className={`w-3.5 h-3.5 rotate-45 border-2 flex items-center justify-center shadow-[0_0_8px_rgba(0,0,0,0.9)] ${
                activeObjective.onScreen
                  ? 'bg-amber-400/90 border-zinc-950'
                  : 'bg-amber-500/50 border-amber-300'
              }`}
            >
              <div className="w-1 h-1 bg-zinc-950 rounded-full" />
            </div>
            <div className="mt-1 px-1.5 py-0.5 bg-[#0B0E11]/88 border border-amber-400/70 rounded-xs font-mono text-[9px] text-amber-300 whitespace-nowrap shadow-md">
              OBJ · {calcObjectiveDistance(activeObjective, playerX, playerZ) ?? 0}M
              {Math.abs(activeObjective.elevationDeltaM ?? 0) >= 2 && (
                <span className="ml-1 text-cyan-300 font-bold">
                  {(activeObjective.elevationDeltaM ?? 0) > 0
                    ? `▲+${activeObjective.elevationDeltaM}M`
                    : `▼${activeObjective.elevationDeltaM}M`}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {squadOrderPing && (
        <div
          data-testid="hud-world-squad-ping"
          className="absolute inset-0 z-15 pointer-events-none transition-transform duration-75 will-change-transform"
          style={{
            transform: `translate3d(${Math.round(squadOrderPing.screenX * 1000) / 10}%, ${Math.round(squadOrderPing.screenY * 1000) / 10}%, 0)`,
          }}
        >
          <div className="inline-flex flex-col items-center -translate-x-1/2 -translate-y-1/2">
            <div
              className={`w-3 h-3 rounded-full border-2 shadow-[0_0_8px_rgba(0,0,0,0.9)] ${
                squadOrderPing.onScreen
                  ? 'bg-cyan-400/90 border-zinc-950'
                  : 'bg-cyan-500/45 border-cyan-300'
              }`}
            />
            <div className="mt-1 px-1.5 py-0.5 bg-[#0B0E11]/88 border border-cyan-400/70 rounded-xs font-mono text-[8.5px] text-cyan-300 uppercase whitespace-nowrap shadow-md">
              SQUAD · {squadOrderPing.label} · {squadOrderPing.distanceM}M
            </div>
          </div>
        </div>
      )}
    </>
  );
});

export const HudReticleAndCombatOverlays = React.memo(function HudReticleAndCombatOverlays({
  downedActive,
  threatColor,
}: {
  downedActive: boolean;
  threatColor: string;
}) {
  const { isScoped, crosshairSpread, lockOn, damageArcs, hitFeedback } = useGameSessionStore(
    useShallow((s) => ({
      isScoped: s.hud.isScoped,
      crosshairSpread: s.hud.crosshairSpread,
      lockOn: s.hud.lockOn,
      damageArcs: s.damageArcs,
      hitFeedback: s.hitFeedback,
    }))
  );
  const hudSettings = useSettingsStore((s) => s.hud);
  const showHitmarkers = useSettingsStore((s) => s.gameplay.showHitmarkers);

  const [showHit, setShowHit] = useState(false);

  useEffect(() => {
    if (!hitFeedback) return;
    setShowHit(true);
    const id = window.setTimeout(() => setShowHit(false), 180);
    return () => window.clearTimeout(id);
  }, [hitFeedback?.id]);

  const baseGap = hudSettings.crosshairGap ?? 6;
  const spreadPx = hudSettings.crosshairDynamicSpread
    ? Math.min(34, Math.max(baseGap, Math.round(crosshairSpread * 520)))
    : baseGap;
  const reticleColor = hudSettings.crosshairColor || '#FFFFFF';
  const reticleThickness = Math.max(1, Math.min(4, hudSettings.crosshairThickness || 2));

  return (
    <>
      {isScoped && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/85">
          <div className="relative w-[min(74vh,74vw)] h-[min(74vh,74vw)] rounded-full border-4 border-zinc-800 bg-transparent shadow-[0_0_0_2000px_rgba(0,0,0,0.92)] overflow-hidden">
            <div className="absolute inset-x-0 top-1/2 h-px bg-cyan-400/70" />
            <div className="absolute inset-y-0 left-1/2 w-px bg-cyan-400/70" />
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-red-500" />
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 font-mono text-[11px] text-cyan-400 tracking-widest">
              6.0X OPTIC // ZEROED 150M
            </div>
          </div>
        </div>
      )}

      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-48 sm:w-56 h-48 sm:h-56">
        {damageArcs.map((arc) => (
          <div
            key={arc.id}
            data-testid="hud-damage-arc"
            className="absolute inset-0 flex justify-center"
            style={{ transform: `rotate(${arc.angleRad}rad)`, opacity: arc.intensity }}
          >
            <div
              className="w-16 h-2 rounded-full"
              style={{ backgroundColor: threatColor, boxShadow: `0 0 14px ${threatColor}` }}
            />
          </div>
        ))}
      </div>

      {!isScoped && !downedActive && (
        <div
          data-testid="hud-center-reticle"
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
        >
          <div className="relative flex items-center justify-center">
            {hudSettings.crosshairStyle === 'dot' ? (
              <div
                className="rounded-full ring-1 ring-black/90 shadow-[0_0_3px_rgba(0,0,0,0.95)]"
                style={{
                  width: reticleThickness + 3,
                  height: reticleThickness + 3,
                  backgroundColor: reticleColor,
                }}
              />
            ) : (
              <>
                <div
                  className="rounded-full ring-1 ring-black/90 shadow-[0_0_3px_rgba(0,0,0,0.95)]"
                  style={{
                    width: Math.max(3, reticleThickness + 1),
                    height: Math.max(3, reticleThickness + 1),
                    backgroundColor: reticleColor,
                  }}
                />
                <div
                  className="absolute ring-1 ring-black/85 shadow-[0_0_3px_rgba(0,0,0,0.95)]"
                  style={{
                    width: 12,
                    height: reticleThickness,
                    backgroundColor: reticleColor,
                    transform: `translateX(${-spreadPx - 5}px)`,
                  }}
                />
                <div
                  className="absolute ring-1 ring-black/85 shadow-[0_0_3px_rgba(0,0,0,0.95)]"
                  style={{
                    width: 12,
                    height: reticleThickness,
                    backgroundColor: reticleColor,
                    transform: `translateX(${spreadPx + 5}px)`,
                  }}
                />
                <div
                  className="absolute ring-1 ring-black/85 shadow-[0_0_3px_rgba(0,0,0,0.95)]"
                  style={{
                    width: reticleThickness,
                    height: 12,
                    backgroundColor: reticleColor,
                    transform: `translateY(${-spreadPx - 5}px)`,
                  }}
                />
                <div
                  className="absolute ring-1 ring-black/85 shadow-[0_0_3px_rgba(0,0,0,0.95)]"
                  style={{
                    width: reticleThickness,
                    height: 12,
                    backgroundColor: reticleColor,
                    transform: `translateY(${spreadPx + 5}px)`,
                  }}
                />
              </>
            )}

            {showHitmarkers && hitFeedback && showHit && (
              <div className="absolute flex flex-col items-center" data-testid="hud-hitmarker">
                <Crosshair
                  key={hitFeedback.id}
                  className="w-7 h-7 rotate-45 drop-shadow-[0_0_4px_rgba(0,0,0,0.95)]"
                  style={{
                    color: hitFeedback.isHeadshot
                      ? '#f59e0b'
                      : hitFeedback.hitKind === 'armor_break'
                        ? '#22d3ee'
                        : hitFeedback.hitKind === 'armor_deflect'
                          ? '#93c5fd'
                          : hitFeedback.isKill
                            ? threatColor
                            : '#ffffff',
                  }}
                />
                {(hitFeedback.isKill ||
                  hitFeedback.isHeadshot ||
                  hitFeedback.hitKind === 'armor_break' ||
                  hitFeedback.hitKind === 'armor_deflect') && (
                  <span
                    className={`mt-5 px-1.5 py-0.5 bg-black/80 rounded-xs font-mono text-[9px] font-bold uppercase tracking-wider whitespace-nowrap ${
                      hitFeedback.isHeadshot
                        ? 'text-amber-400'
                        : hitFeedback.hitKind === 'armor_break'
                          ? 'text-cyan-300'
                          : hitFeedback.hitKind === 'armor_deflect'
                            ? 'text-sky-300'
                            : 'text-red-400'
                    }`}
                  >
                    {hitFeedback.isKill && hitFeedback.isHeadshot
                      ? 'HEADSHOT ELIMINATION'
                      : hitFeedback.isKill
                        ? 'ELIMINATED'
                        : hitFeedback.isHeadshot
                          ? 'HEADSHOT'
                          : hitFeedback.hitKind === 'armor_break'
                            ? 'ARMOR BROKEN'
                            : 'ARMOR'}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {lockOn.status !== 'none' && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center">
          <div
            className={`w-28 h-28 rounded-full border-2 flex items-center justify-center transition-colors ${
              lockOn.status === 'locked'
                ? 'border-red-500'
                : lockOn.status === 'acquiring'
                  ? 'border-amber-400'
                  : 'border-cyan-400/50 border-dashed'
            }`}
          >
            <span className="font-mono text-[10px] tracking-widest px-1.5 py-0.5 bg-black/70 text-zinc-100 mt-32 whitespace-nowrap">
              {lockOn.status === 'locked'
                ? `LOCKED: ${lockOn.targetLabel}`
                : lockOn.status === 'acquiring'
                  ? `LOCKING ${Math.round(lockOn.progress * 100)}%`
                  : 'SEEKER SCANNING'}
            </span>
          </div>
        </div>
      )}
    </>
  );
});

