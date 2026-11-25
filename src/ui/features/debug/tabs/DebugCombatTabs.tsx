import React from 'react';
import type { CombatDebugSnapshot, ShotTelemetryRecord } from '@/src/gameplay/contracts/CombatTelemetryContracts';
import { MetricTile } from '../MetricTile';

export const CombatDebugTab = React.memo(function CombatDebugTab({
  metrics,
  recentDamages,
}: {
  metrics: CombatDebugSnapshot['metrics'];
  recentDamages: CombatDebugSnapshot['recentDamages'];
}) {
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <MetricTile
          label="DMG 2s / 5s / 10s"
          value={`${metrics.damageLast2s} / ${metrics.damageLast5s} / ${metrics.damageLast10s}`}
          sub={`30s: ${metrics.damageLast30s} · Total: ${metrics.totalDamageReceived} HP`}
        />
        <MetricTile
          label="Survival / Critical"
          value={`${metrics.survivalBucket} (D:${metrics.playerDeathCount})`}
          sub={`Crit <35% HP: ${metrics.timeBelowCriticalHpSec}s · 1st Kill: ${metrics.timeFirstKillSec ?? '-'}s`}
        />
        <MetricTile
          label="Armor / Recovery"
          value={`Abs:${metrics.totalArmorAbsorbed} · Lost:${metrics.totalHealthLost}`}
          sub={`Regen: +${metrics.totalHealthRegenerated} HP · Crates: ${metrics.supplyCratesUsed}`}
        />
        <MetricTile
          label="Enemy Hit Ratios"
          value={`H:${Math.round((metrics.playerEnemyZoneRatios?.head ?? 0) * 100)}% T:${Math.round((metrics.playerEnemyZoneRatios?.upper_torso ?? 0) * 100)}%`}
          sub={`L:${Math.round((metrics.playerEnemyZoneRatios?.lower_body ?? 0) * 100)}% · G:${metrics.damageByDomain.ground} A:${metrics.damageByDomain.air}`}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="bg-[#0B0E11] border border-zinc-800 p-2 max-h-48 overflow-y-auto">
          <div className="text-[10px] uppercase text-zinc-400 mb-1">Damage by Weapon Class</div>
          {Object.entries(metrics.damageByWeapon).map(([k, v]) => (
            <div key={k} className="flex justify-between text-[10px] py-0.5 border-b border-zinc-900">
              <span>{k}</span>
              <span className="text-amber-400 font-bold">{v} HP</span>
            </div>
          ))}
        </div>
        <div className="bg-[#0B0E11] border border-zinc-800 p-2 max-h-48 overflow-y-auto">
          <div className="text-[10px] uppercase text-zinc-400 mb-1">Recent Damage Events</div>
          {recentDamages.slice(0, 14).map((d) => (
            <div
              key={`${d.shotId}_${d.timestampSec}`}
              className="flex justify-between text-[10px] py-0.5 border-b border-zinc-900"
            >
              <span className="text-zinc-300">
                {d.timestampSec}s {d.unitId} ({d.hitZone})
              </span>
              <span className="text-red-400 font-bold">
                -{d.damage.toFixed(1)} (A:{d.armorAbsorbed.toFixed(0)} H:{d.healthLost.toFixed(0)})
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

export const BallisticsDebugTab = React.memo(function BallisticsDebugTab({
  ballisticsStats,
  metrics,
  recentShots,
  selectedShotId,
  onSelectShot,
}: {
  ballisticsStats: CombatDebugSnapshot['ballisticsStats'];
  metrics: CombatDebugSnapshot['metrics'];
  recentShots: ShotTelemetryRecord[];
  selectedShotId: number | null;
  onSelectShot: (id: number | null) => void;
}) {
  const selectedShot = recentShots.find((s) => s.shotId === selectedShotId) ?? null;

  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <MetricTile
          label="Raycasts Executed"
          value={`${ballisticsStats.raycastsExecuted}`}
          sub={`Avg: ${ballisticsStats.raycastAvgMs}ms · Max: ${ballisticsStats.raycastMaxMs}ms`}
        />
        <MetricTile
          label="Cover Blocked"
          value={`${metrics.coverBlockedPercentage}%`}
          sub={`${metrics.totalShotsBlockedByCover} / ${metrics.totalShotsFired} shots`}
        />
        <MetricTile
          label="Blocker Breakdown"
          value={`COV:${ballisticsStats.blockedByCategory.COVER} WLD:${ballisticsStats.blockedByCategory.WORLD}`}
          sub={`VEH:${ballisticsStats.blockedByCategory.VEHICLE} DST:${ballisticsStats.blockedByCategory.DESTRUCTIBLE}`}
        />
        <MetricTile
          label="Hit vs Missed"
          value={`${metrics.totalShotsHit} / ${metrics.totalShotsMissed}`}
          sub={`Hit Rate: ${metrics.enemyHitPercentage}%`}
        />
      </div>

      <div className="overflow-x-auto max-h-48 overflow-y-auto border border-zinc-800 bg-[#0B0E11]">
        <table className="w-full text-left border-collapse text-[10px]">
          <thead className="sticky top-0 bg-[#141920] text-zinc-400 uppercase border-b border-zinc-800">
            <tr>
              <th className="py-1 px-1.5">Shot</th>
              <th className="py-1 px-1.5">Unit</th>
              <th className="py-1 px-1.5">Outcome</th>
              <th className="py-1 px-1.5">Zone / Blocker</th>
              <th className="py-1 px-1.5">Spread</th>
              <th className="py-1 px-1.5">Ray ms</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70">
            {[...recentShots]
              .reverse()
              .slice(0, 30)
              .map((s) => (
                <tr
                  key={s.shotId}
                  onClick={() => onSelectShot(s.shotId === selectedShotId ? null : s.shotId)}
                  className={`cursor-pointer hover:bg-zinc-900/70 ${
                    selectedShotId === s.shotId ? 'bg-cyan-950/35' : ''
                  }`}
                >
                  <td className="py-1 px-1.5">#{s.shotId}</td>
                  <td className="py-1 px-1.5">{s.unitId}</td>
                  <td className="py-1 px-1.5">
                    <span
                      className={
                        s.outcome === 'hit_player'
                          ? 'text-red-400 font-bold'
                          : s.outcome === 'blocked_cover'
                            ? 'text-cyan-400 font-bold'
                            : 'text-zinc-400'
                      }
                    >
                      {s.outcome}
                    </span>
                  </td>
                  <td className="py-1 px-1.5">{s.hitZone ?? s.blockerColliderId ?? '--'}</td>
                  <td className="py-1 px-1.5">{((s.spreadRad * 180) / Math.PI).toFixed(2)}°</td>
                  <td className="py-1 px-1.5">{s.raycastMs ?? 0}ms</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {selectedShot && (
        <div className="bg-[#141920] border border-cyan-500/60 p-2 text-[10px]">
          <div className="font-bold text-cyan-300">
            SHOT #{selectedShot.shotId} RAY INSPECTOR ({selectedShot.weaponClass})
          </div>
          <div className="text-zinc-300 mt-0.5">
            Origin: ({selectedShot.originX.toFixed(1)}, {selectedShot.originY.toFixed(1)},{' '}
            {selectedShot.originZ.toFixed(1)}) → End: ({selectedShot.endX.toFixed(1)},{' '}
            {selectedShot.endY.toFixed(1)}, {selectedShot.endZ.toFixed(1)}) · Blocker Cat:{' '}
            {selectedShot.blockerCategory ?? 'NONE'}
          </div>
        </div>
      )}
    </div>
  );
});

export const ExplosivesDebugTab = React.memo(function ExplosivesDebugTab({
  ordnanceSummary,
  recentExplosions,
  recentDestructions,
}: {
  ordnanceSummary: CombatDebugSnapshot['ordnanceSummary'];
  recentExplosions: CombatDebugSnapshot['recentExplosions'];
  recentDestructions: CombatDebugSnapshot['recentDestructions'];
}) {
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <MetricTile
          label="C4 Remote Charges"
          value={`${ordnanceSummary.c4Deployed} / ${ordnanceSummary.c4MaxDeployed}`}
          sub={`Inv: ${ordnanceSummary.c4Inventory} · Det: ${ordnanceSummary.c4Detonations}`}
        />
        <MetricTile
          label="Bomb Strikes"
          value={`${ordnanceSummary.bombStrikesCalled}`}
          sub={`${ordnanceSummary.selectedBombId} (CD ${ordnanceSummary.bombCooldownSec}s)`}
        />
        <MetricTile
          label="TRIDENT-X Strike"
          value={ordnanceSummary.nukeUsed ? 'DEPLOYED' : 'READY (1/MSN)'}
          sub={
            ordnanceSummary.nukeCountdownSec > 0
              ? `Countdown ${ordnanceSummary.nukeCountdownSec}s`
              : '2-Step Confirm [N]->[Enter]'
          }
        />
        <MetricTile
          label="Fallout Hazard Zone"
          value={ordnanceSummary.falloutActive ? 'ACTIVE' : 'CLEAR'}
          sub={`Rem: ${ordnanceSummary.falloutRemainingSec}s`}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="bg-[#0B0E11] border border-zinc-800 p-2 max-h-48 overflow-y-auto">
          <div className="text-[10px] uppercase text-zinc-400 mb-1">
            Recent Detonations ({recentExplosions.length})
          </div>
          {recentExplosions.slice(0, 12).map((ex) => (
            <div key={ex.explosionId} className="text-[10px] py-1 border-b border-zinc-900">
              <div className="flex justify-between font-bold">
                <span className={ex.isStrategic ? 'text-amber-300' : 'text-orange-400'}>
                  #{ex.explosionId} {ex.explosiveId}
                </span>
                <span>{ex.totalDamageDealt} DMG</span>
              </div>
              <div className="text-[9px] text-zinc-400">
                r={ex.outerRadius}m · Hits:{ex.entitiesHit} · Occluded:{ex.occludedCount} @{' '}
                {ex.timestampSec}s
              </div>
            </div>
          ))}
        </div>

        <div className="bg-[#0B0E11] border border-zinc-800 p-2 max-h-48 overflow-y-auto">
          <div className="text-[10px] uppercase text-zinc-400 mb-1">
            Destructibles State Log ({recentDestructions.length})
          </div>
          {recentDestructions.length === 0 ? (
            <div className="text-[10px] text-zinc-500">No destructible transitions yet.</div>
          ) : (
            recentDestructions.slice(0, 12).map((d, idx) => (
              <div key={`${d.id}_${idx}`} className="text-[10px] py-1 border-b border-zinc-900">
                <span className="text-zinc-200 font-bold">{d.id}</span> ({d.kind}):{' '}
                <span className="text-amber-300">
                  {d.previousState} → {d.newState}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
});
