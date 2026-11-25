import React from 'react';
import type { CombatDebugSnapshot } from '@/src/gameplay/contracts/CombatTelemetryContracts';
import { MetricTile } from '../MetricTile';

export const MovementDebugTab = React.memo(function MovementDebugTab({
  playerMovement,
}: {
  playerMovement: CombatDebugSnapshot['playerMovement'];
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      <MetricTile
        label="Speed (3D / Horiz)"
        value={`${playerMovement.speed} / ${playerMovement.horizontalSpeed} m/s`}
        sub={`State: ${playerMovement.accelState}`}
      />
      <MetricTile
        label="Velocity Vector"
        value={`(${playerMovement.velX}, ${playerMovement.velY}, ${playerMovement.velZ})`}
        sub={`Grounded: ${playerMovement.grounded ? 'YES' : 'AIRBORNE'}`}
      />
      <MetricTile
        label="Stance & Air Time"
        value={playerMovement.stance.toUpperCase()}
        sub={`Air: ${playerMovement.airTimeSec}s · Jmp:${playerMovement.lastJumpImpulse} Lnd:${playerMovement.lastLandImpulse}`}
      />
      <MetricTile
        label="Recoil Offsets"
        value={`P:${playerMovement.recoilPitchDeg}° Y:${playerMovement.recoilYawDeg}°`}
        sub={`Trauma: ${playerMovement.trauma} · Sup: ${playerMovement.suppressionLevel}`}
      />
      <MetricTile
        label="Active Weapon"
        value={playerMovement.weaponName}
        sub={`Equip: ${playerMovement.equipTimerSec}s`}
      />
      <MetricTile
        label="Reload Stage"
        value={playerMovement.reloadStage}
        sub={`Progress: ${Math.round(playerMovement.reloadProgress * 100)}%`}
      />
    </div>
  );
});

export const FlightDebugTab = React.memo(function FlightDebugTab({
  flightSamples,
  metrics,
}: {
  flightSamples: CombatDebugSnapshot['flightSamples'];
  metrics: CombatDebugSnapshot['metrics'];
}) {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-2">
        <MetricTile
          label="Tracked Flight Objects"
          value={`${flightSamples.length}`}
          sub="Projectiles + Aircraft"
        />
        <MetricTile
          label="Speed Outliers"
          value={`${metrics.speedOutliersCount}`}
          sub="Exceeded maxSpeed*1.06"
        />
        <MetricTile
          label="Tunneling Blocked"
          value={`${metrics.tunnelingBlockedCount}`}
          sub="Swept collision guard"
        />
      </div>

      <div className="overflow-x-auto max-h-60 overflow-y-auto border border-zinc-800 bg-[#0B0E11]">
        <table className="w-full text-left border-collapse text-[10px]">
          <thead className="sticky top-0 bg-[#141920] text-zinc-400 uppercase border-b border-zinc-800">
            <tr>
              <th className="py-1 px-1.5">Entity</th>
              <th className="py-1 px-1.5">Phase</th>
              <th className="py-1 px-1.5">Speed / Cap</th>
              <th className="py-1 px-1.5">Turn °/s</th>
              <th className="py-1 px-1.5">Track</th>
              <th className="py-1 px-1.5">Flight / TTI</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {flightSamples.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-3 text-center text-zinc-500">
                  No active projectiles or aircraft currently in flight.
                </td>
              </tr>
            ) : (
              flightSamples.map((f) => (
                <tr key={f.id} className={f.speedOutlier ? 'bg-red-950/40' : ''}>
                  <td className="py-1 px-1.5">
                    <div className="font-bold text-zinc-200">{f.id}</div>
                    <div className="text-[9px] text-zinc-500">
                      {f.domain} · {f.category}
                    </div>
                  </td>
                  <td className="py-1 px-1.5 text-cyan-300">{f.stateLabel}</td>
                  <td className="py-1 px-1.5">
                    <span className={f.speedOutlier ? 'text-red-400 font-bold' : 'text-zinc-200'}>
                      {f.speed} / {f.maxSpeed} m/s
                    </span>
                    <div className="text-[9px] text-zinc-500">a={f.acceleration} m/s²</div>
                  </td>
                  <td className="py-1 px-1.5">
                    {f.turnRateDegPerSec}° / {f.maxTurnRateDegPerSec}°
                  </td>
                  <td className="py-1 px-1.5">{f.trackingState}</td>
                  <td className="py-1 px-1.5">
                    {f.flightTimeSec}s / {f.timeToImpactSec !== null ? `${f.timeToImpactSec}s` : '--'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
});
