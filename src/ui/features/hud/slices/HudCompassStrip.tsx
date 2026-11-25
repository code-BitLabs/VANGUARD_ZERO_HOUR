import React from 'react';
import { Compass } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useGameSessionStore } from '@/src/stores/gameSessionStore';
import { calcObjectiveDistance, pickActiveObjective } from './hudObjectiveUtils';

export const HudCompassStrip = React.memo(function HudCompassStrip({ compactHud }: { compactHud: boolean }) {
  const { playerYaw, playerX, playerZ, score, elapsedSec, objectives } = useGameSessionStore(
    useShallow((s) => ({
      playerYaw: s.hud.playerYaw,
      playerX: s.hud.playerX,
      playerZ: s.hud.playerZ,
      score: s.hud.score,
      elapsedSec: s.hud.elapsedSec,
      objectives: s.hud.objectives,
    }))
  );

  const headingDeg = (((-playerYaw * 180) / Math.PI) % 360 + 360) % 360;
  const cardinal =
    headingDeg < 22.5 || headingDeg >= 337.5
      ? 'N'
      : headingDeg < 67.5
        ? 'NE'
        : headingDeg < 112.5
          ? 'E'
          : headingDeg < 157.5
            ? 'SE'
            : headingDeg < 202.5
              ? 'S'
              : headingDeg < 247.5
                ? 'SW'
                : headingDeg < 292.5
                  ? 'W'
                  : 'NW';

  const activeObjective = pickActiveObjective(objectives);

  return (
    <div
      data-testid="hud-compass-strip"
      className={`bg-[#0B0E11]/82 border border-white/14 py-0.5 rounded-sm flex items-center font-mono tabular-nums whitespace-nowrap shadow-sm ${
        compactHud ? 'px-2 gap-1.5 text-[9.5px]' : 'px-2.5 xl:px-3.5 gap-2 xl:gap-2.5 text-[11px] xl:text-xs'
      }`}
    >
      <Compass className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-amber-400 shrink-0" />
      <span className="text-zinc-300">{Math.round(headingDeg)}°</span>
      <span className="text-amber-400 font-bold w-4 text-center">{cardinal}</span>
      {activeObjective && !activeObjective.completed && activeObjective.markerPos && (
        <span className={compactHud ? 'hidden min-[760px]:inline-flex items-center gap-1.5' : 'inline-flex items-center gap-1.5'}>
          <span className="text-zinc-600">·</span>
          <span className="text-amber-300 font-bold">
            OBJ {calcObjectiveDistance(activeObjective, playerX, playerZ) ?? 0}M
          </span>
        </span>
      )}
      {!compactHud && (
        <span className="hidden lg:inline-flex items-center gap-2">
          <span className="text-zinc-600">·</span>
          <span className="text-zinc-200">SCORE {score}</span>
        </span>
      )}
      <span className="text-zinc-600">·</span>
      <span className="text-cyan-400">
        {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:
        {String(elapsedSec % 60).padStart(2, '0')}
      </span>
    </div>
  );
});
