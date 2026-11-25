import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Heart, Shield } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useGameSessionStore } from '@/src/stores/gameSessionStore';
import { useSettingsStore } from '@/src/stores/settingsStore';
import { computeMobileHudLayout } from '../mobileHudLayoutEngine';
import { TacticalMiniMap } from '../TacticalMiniMap';
import { calcObjectiveDistance, pickActiveObjective } from './hudObjectiveUtils';

export const HudRadarSlot = React.memo(function HudRadarSlot({
  radarSizePx,
  radarCenter,
  radarRadius,
  threatColor,
  compactHud,
}: {
  radarSizePx: number;
  radarCenter: number;
  radarRadius: number;
  threatColor: string;
  compactHud: boolean;
}) {
  const { blips, playerX, playerZ, playerYaw } = useGameSessionStore(
    useShallow((s) => ({
      blips: s.hud.blips,
      playerX: s.hud.playerX,
      playerZ: s.hud.playerZ,
      playerYaw: s.hud.playerYaw,
    }))
  );
  return (
    <TacticalMiniMap
      blips={blips}
      playerX={playerX}
      playerZ={playerZ}
      playerYaw={playerYaw}
      radarSizePx={radarSizePx}
      radarCenter={radarCenter}
      radarRadius={radarRadius}
      threatColor={threatColor}
      compactHud={compactHud}
    />
  );
});

export const HudCompactMobileVitals = React.memo(function HudCompactMobileVitals() {
  const { armor, maxArmor, health, maxHealth } = useGameSessionStore(
    useShallow((s) => ({
      armor: s.hud.armor,
      maxArmor: s.hud.maxArmor,
      health: s.hud.health,
      maxHealth: s.hud.maxHealth,
    }))
  );

  return (
    <div className="mt-1 pt-1 border-t border-white/10 flex items-center justify-between gap-2 font-mono text-[9px] leading-none">
      <div className="flex items-center gap-1 text-cyan-400 flex-1">
        <Shield className="w-2.5 h-2.5 shrink-0" />
        <span className="tabular-nums">ARM {armor}</span>
        <div className="h-1 flex-1 bg-zinc-800 overflow-hidden rounded-xs">
          <div
            className="h-full bg-cyan-400"
            style={{ width: `${Math.round((armor / maxArmor) * 100)}%` }}
          />
        </div>
      </div>
      <div
        className={`flex items-center gap-1 font-bold flex-1 ${
          health < 35 ? 'text-red-400' : 'text-emerald-400'
        }`}
      >
        <Heart className="w-2.5 h-2.5 shrink-0" />
        <span className="tabular-nums">{health}</span>
        <div className="h-1 flex-1 bg-zinc-800 overflow-hidden rounded-xs">
          <div
            className={`h-full ${health < 35 ? 'bg-red-500' : 'bg-emerald-400'}`}
            style={{ width: `${Math.round((health / maxHealth) * 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
});

export const HudObjectivesCard = React.memo(function HudObjectivesCard({
  compactHud,
}: {
  compactHud: boolean;
}) {
  const [objectivesExpanded, setObjectivesExpanded] = useState(false);
  const {
    objectives,
    activeStageIndex,
    totalStages,
    activeStageTitle,
    waveStatusText,
    activeActionDirective,
    playerX,
    playerZ,
  } = useGameSessionStore(
    useShallow((s) => ({
      objectives: s.hud.objectives,
      activeStageIndex: s.hud.activeStageIndex,
      totalStages: s.hud.totalStages,
      activeStageTitle: s.hud.activeStageTitle,
      waveStatusText: s.hud.waveStatusText,
      activeActionDirective: s.hud.activeActionDirective,
      playerX: s.hud.playerX,
      playerZ: s.hud.playerZ,
    }))
  );

  const activeObjective = pickActiveObjective(objectives);
  const completedObjectivesCount = objectives.filter((o) => o.completed).length;

  return (
    <div className="flex flex-col items-start gap-1">
      {compactHud ? (
        <div
          data-testid="hud-objectives-compact"
          className="pointer-events-auto bg-[#0B0E11]/88 border border-white/12 rounded-sm p-1.5 max-w-[190px] min-[400px]:max-w-[220px]"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            data-testid="hud-objectives-toggle"
            aria-label="Toggle Mission Objectives"
            aria-expanded={objectivesExpanded}
            onClick={() => setObjectivesExpanded((prev) => !prev)}
            className="w-full text-left flex items-center justify-between gap-1 cursor-pointer"
          >
            {activeObjective ? (
              <>
                <span
                  className={`text-[10px] truncate ${
                    activeObjective.completed ? 'line-through text-emerald-400' : 'text-zinc-100 font-medium'
                  }`}
                >
                  <span className="font-mono text-[9px] text-cyan-400 mr-1">
                    S{activeStageIndex}/{totalStages}
                  </span>
                  {activeObjective.title}
                </span>
                <span className="font-mono text-[10px] tabular-nums text-amber-400 shrink-0 flex items-center gap-1">
                  {(() => {
                    const dist = calcObjectiveDistance(activeObjective, playerX, playerZ);
                    return dist !== null ? <span>{dist}m</span> : null;
                  })()}
                  <span>
                    {activeObjective.current}/{activeObjective.target}
                  </span>
                  {objectives.length > 1 &&
                    (objectivesExpanded ? (
                      <ChevronUp className="w-3 h-3 text-zinc-400" />
                    ) : (
                      <ChevronDown className="w-3 h-3 text-zinc-400" />
                    ))}
                </span>
              </>
            ) : activeStageTitle ? (
              <>
                <span className="font-display text-[10px] font-bold text-amber-400 uppercase tracking-wider truncate">
                  {activeStageTitle}
                </span>
                <span className="font-mono text-[9px] text-zinc-400 tabular-nums shrink-0 flex items-center gap-0.5">
                  <span>
                    S{activeStageIndex}/{totalStages}
                  </span>
                  {objectives.length > 1 &&
                    (objectivesExpanded ? (
                      <ChevronUp className="w-3 h-3 text-zinc-400" />
                    ) : (
                      <ChevronDown className="w-3 h-3 text-zinc-400" />
                    ))}
                </span>
              </>
            ) : (
              <span className="font-mono text-[10px] uppercase text-amber-400">Objectives</span>
            )}
          </button>

          {objectivesExpanded && objectives.length > 0 && (
            <div
              data-testid="hud-objectives-expanded-list"
              className="mt-1 pt-1 border-t border-zinc-800/90 space-y-1"
            >
              <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-zinc-400">
                <span>
                  Stage {activeStageIndex}/{totalStages}
                </span>
                <span>
                  {completedObjectivesCount}/{objectives.length}
                </span>
              </div>
              {objectives.map((o) => {
                const dist = calcObjectiveDistance(o, playerX, playerZ);
                const isLocked = o.status === 'locked';
                return (
                  <div key={o.id} className="space-y-0.5">
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span
                        className={
                          o.completed
                            ? o.bypassed
                              ? 'line-through text-amber-400/80 truncate'
                              : 'line-through text-emerald-400/80 truncate'
                            : isLocked
                              ? 'text-zinc-500 truncate'
                              : 'text-zinc-100 font-medium truncate'
                        }
                      >
                        {o.title}
                      </span>
                      <span className="font-mono text-[9px] tabular-nums text-amber-400 shrink-0">
                        {o.bypassed
                          ? 'BYPASSED'
                          : isLocked && o.current === 0
                            ? 'LOCKED'
                            : `${dist !== null ? `${dist}m · ` : ''}${o.current}/${o.target}`}
                      </span>
                    </div>
                    {isLocked && o.blockedReason && (
                      <div className="text-[8.5px] font-mono text-zinc-500 truncate">
                        {o.blockedReason}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {objectivesExpanded && activeActionDirective && (
            <div
              data-testid="hud-action-directive"
              className="mt-1 pt-1 border-t border-amber-500/25 font-mono text-[8.5px] leading-tight text-amber-300"
            >
              {activeActionDirective}
            </div>
          )}

          <HudCompactMobileVitals />
        </div>
      ) : (
        <div
          data-testid="hud-objectives-desktop"
          className="pointer-events-auto bg-[#0B0E11]/82 border border-zinc-800/90 rounded-sm px-2.5 py-1.5 xl:px-3 xl:py-2 space-y-1 w-[212px] xl:w-[248px]"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            data-testid="hud-objectives-toggle"
            onClick={() => setObjectivesExpanded((prev) => !prev)}
            className="w-full text-left flex items-center justify-between gap-1 cursor-pointer"
          >
            <span className="font-display text-[11px] xl:text-xs font-bold text-amber-400 uppercase tracking-wider truncate">
              {activeStageTitle || 'Operation Objectives'}
            </span>
            <span className="font-mono text-[9.5px] xl:text-[10px] text-zinc-400 tabular-nums shrink-0 flex items-center gap-0.5">
              <span>
                S{activeStageIndex}/{totalStages}
              </span>
              {objectives.length > 1 &&
                (objectivesExpanded ? (
                  <ChevronUp className="w-3 h-3 text-zinc-400" />
                ) : (
                  <ChevronDown className="w-3 h-3 text-zinc-400" />
                ))}
            </span>
          </button>

          {(() => {
            const visibleObjectives = objectivesExpanded
              ? objectives
              : activeObjective
                ? [activeObjective]
                : objectives.slice(0, 1);
            return visibleObjectives.map((o) => {
              const distMeters = calcObjectiveDistance(o, playerX, playerZ);
              const isLocked = o.status === 'locked';
              const isActive = o.status === 'active' && !o.completed;
              return (
                <div
                  key={o.id}
                  data-testid={`hud-objective-row-${o.id}`}
                  className={`space-y-0.5 rounded-xs px-1.5 py-0.5 ${
                    isActive
                      ? 'bg-amber-500/10 border-l-2 border-amber-400'
                      : isLocked
                        ? 'opacity-65'
                        : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 text-[11px] xl:text-xs">
                    <span
                      className={`truncate ${
                        o.completed
                          ? o.bypassed
                            ? 'line-through text-amber-400/85'
                            : 'line-through text-emerald-400/85'
                          : isLocked
                            ? 'text-zinc-400'
                            : 'text-zinc-100 font-semibold'
                      }`}
                    >
                      {o.title}
                    </span>
                    <span className="font-mono text-[9.5px] xl:text-[10px] tabular-nums shrink-0 flex items-center gap-1">
                      {o.completed ? (
                        <span
                          className={`px-1 py-0.2 rounded-xs text-[8.5px] uppercase font-bold ${
                            o.bypassed
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                              : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          }`}
                        >
                          {o.bypassed ? 'BYPASSED' : 'DONE'}
                        </span>
                      ) : isLocked ? (
                        <span className="px-1 py-0.2 rounded-xs bg-zinc-800 text-zinc-400 text-[8.5px] uppercase">
                          {o.current > 0 ? `${o.current}/${o.target}` : `S${o.stageIndex}`}
                        </span>
                      ) : (
                        <span className="text-amber-400 font-bold">
                          {distMeters !== null ? `${distMeters}m · ` : ''}
                          {o.current}/{o.target}
                        </span>
                      )}
                    </span>
                  </div>
                  {isActive && o.description && (
                    <div className="text-[10px] text-zinc-300 leading-tight line-clamp-1">
                      {o.description}
                    </div>
                  )}
                  {objectivesExpanded && isLocked && o.blockedReason && (
                    <div
                      data-testid={`hud-objective-blocked-${o.id}`}
                      className="text-[9.5px] font-mono text-zinc-400 leading-tight"
                    >
                      {o.blockedReason}
                    </div>
                  )}
                </div>
              );
            });
          })()}

          {waveStatusText && (
            <div
              data-testid="hud-wave-status"
              className="pt-1 border-t border-zinc-800/80 font-mono text-[9.5px] text-cyan-300 flex items-center justify-between gap-2"
            >
              <span className="truncate">{waveStatusText}</span>
              {!objectivesExpanded && objectives.length > 1 && (
                <span className="text-zinc-500 text-[8.5px] shrink-0">
                  [TAB] ALL ({objectives.length})
                </span>
              )}
            </div>
          )}

          {objectivesExpanded && activeActionDirective && (
            <div
              data-testid="hud-action-directive"
              className="pt-1 border-t border-amber-500/25 font-mono text-[9.5px] text-amber-300 leading-snug"
            >
              {activeActionDirective}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

export const HudTopLeftCluster = React.memo(function HudTopLeftCluster({
  showRadar,
  compactHud,
  touchControlsVisible,
  viewportWidth,
  viewportHeight,
  radarSizePx,
  radarCenter,
  radarRadius,
  threatColor,
}: {
  showRadar: boolean;
  compactHud: boolean;
  touchControlsVisible: boolean;
  viewportWidth: number;
  viewportHeight: number;
  radarSizePx: number;
  radarCenter: number;
  radarRadius: number;
  threatColor: string;
}) {
  const inputSettings = useSettingsStore((s) => s.input);
  const topLeftOffsetPx = useGameSessionStore((s) => {
    if (!touchControlsVisible) return 10;
    return computeMobileHudLayout(
      inputSettings,
      { width: viewportWidth, height: viewportHeight },
      {
        inVehicle: s.hud.inVehicle,
        grenadeCount: s.hud.grenades,
        c4DeployedCount: s.hud.ordnance?.c4Deployed ?? 0,
      }
    ).topLeftHudLeftPx;
  });

  return (
    <div
      data-testid="hud-top-left-cluster"
      className="absolute z-30 flex items-start gap-1.5 pointer-events-none"
      style={{
        top: 'max(6px, env(safe-area-inset-top, 0px))',
        left: `max(${topLeftOffsetPx}px, calc(env(safe-area-inset-left, 0px) + ${topLeftOffsetPx - 4}px))`,
      }}
    >
      {showRadar && (
        <HudRadarSlot
          radarSizePx={radarSizePx}
          radarCenter={radarCenter}
          radarRadius={radarRadius}
          threatColor={threatColor}
          compactHud={compactHud}
        />
      )}
      <HudObjectivesCard compactHud={compactHud} />
    </div>
  );
});
