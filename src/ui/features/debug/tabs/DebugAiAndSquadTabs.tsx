import React from 'react';
import type { CombatDebugSnapshot } from '@/src/gameplay/contracts/CombatTelemetryContracts';
import type { EnemyDebugInspectorRow } from '@/src/gameplay/contracts/CombatTelemetryContracts';
import { MetricTile } from '../MetricTile';

function renderTokenBadge(status: EnemyDebugInspectorRow['tokenStatus']) {
  if (status === 'DIRECT') {
    return (
      <span className="px-1 py-0.5 bg-cyan-950 border border-cyan-500/70 text-cyan-300 font-bold">
        DIRECT
      </span>
    );
  }
  if (status === 'HEAVY') {
    return (
      <span className="px-1 py-0.5 bg-amber-950 border border-amber-500/70 text-amber-300 font-bold">
        HEAVY
      </span>
    );
  }
  if (status === 'SUPPRESS') {
    return (
      <span className="px-1 py-0.5 bg-purple-950 border border-purple-500/70 text-purple-300 font-bold">
        SUPPR
      </span>
    );
  }
  return <span className="text-zinc-500">{status}</span>;
}

function stateBadgeColor(state: string): string {
  switch (state) {
    case 'ENGAGING':
      return 'text-red-400 font-bold';
    case 'SUPPRESSING':
      return 'text-purple-400 font-bold';
    case 'ALERTED':
      return 'text-amber-400 font-bold';
    case 'SEARCHING':
    case 'INVESTIGATING':
      return 'text-yellow-300';
    case 'REPOSITIONING':
    case 'RETREATING':
      return 'text-cyan-300';
    default:
      return 'text-zinc-400';
  }
}

export const EnemyAiDebugTab = React.memo(function EnemyAiDebugTab({
  enemies,
  enemyFilter,
  deferredEnemyFilter,
  selectedEnemyId,
  onChangeFilter,
  onSelectEnemy,
}: {
  enemies: EnemyDebugInspectorRow[];
  enemyFilter: string;
  deferredEnemyFilter: string;
  selectedEnemyId: string | null;
  onChangeFilter: (next: string) => void;
  onSelectEnemy: (id: string | null) => void;
}) {
  const selectedEnemy: EnemyDebugInspectorRow | null =
    enemies.find((e) => e.id === selectedEnemyId) ?? null;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <input
          type="text"
          value={enemyFilter}
          onChange={(e) => onChangeFilter(e.target.value)}
          placeholder="Filter by ID, squad, domain, or state..."
          className="flex-1 bg-[#0B0E11] border border-zinc-800 px-2 py-1 text-[10px] text-zinc-100"
        />
        <span className="text-[10px] text-zinc-400">Click row to inspect</span>
      </div>

      <div className="overflow-x-auto max-h-56 overflow-y-auto border border-zinc-800 bg-[#0B0E11]">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 bg-[#141920] text-zinc-400 text-[10px] uppercase border-b border-zinc-800">
            <tr>
              <th className="py-1 px-1.5">Unit</th>
              <th className="py-1 px-1.5">State</th>
              <th className="py-1 px-1.5">Token</th>
              <th className="py-1 px-1.5">Dist</th>
              <th className="py-1 px-1.5">LOS / LKP</th>
              <th className="py-1 px-1.5">React / CD</th>
              <th className="py-1 px-1.5">Mag / Dmg</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/70 text-[10px]">
            {enemies
              .filter((u) => {
                if (!deferredEnemyFilter.trim()) return true;
                const q = deferredEnemyFilter.toLowerCase();
                return (
                  u.id.toLowerCase().includes(q) ||
                  u.squadId.toLowerCase().includes(q) ||
                  u.domain.toLowerCase().includes(q) ||
                  u.state.toLowerCase().includes(q)
                );
              })
              .map((u) => (
                <tr
                  key={u.id}
                  onClick={() => onSelectEnemy(u.id === selectedEnemyId ? null : u.id)}
                  className={`cursor-pointer hover:bg-zinc-900/80 ${
                    selectedEnemyId === u.id ? 'bg-amber-950/35' : ''
                  }`}
                >
                  <td className="py-1 px-1.5 font-semibold text-zinc-200">
                    <div>{u.id}</div>
                    <div className="text-[9px] text-zinc-500">
                      {u.domain.toUpperCase()} · {u.squadId}
                    </div>
                  </td>
                  <td className="py-1 px-1.5">
                    <span className={stateBadgeColor(u.state)}>{u.state}</span>
                    <div className="text-[9px] text-zinc-500">
                      {u.role} · tr:{u.stateTransitionCount ?? 0}
                    </div>
                  </td>
                  <td className="py-1 px-1.5">{renderTokenBadge(u.tokenStatus)}</td>
                  <td className="py-1 px-1.5 text-zinc-300">{u.distanceMeters}m</td>
                  <td className="py-1 px-1.5">
                    {u.hasLos ? (
                      <span className="text-emerald-400 font-bold">CLEAR</span>
                    ) : (
                      <span className="text-red-400">
                        BLK {u.losBlockerId ? `[${u.losBlockerId}]` : ''}
                      </span>
                    )}
                    {u.lkpX !== null && (
                      <div className="text-[9px] text-yellow-400/90">
                        LKP: {u.lkpAgeSec}s
                        {(u.blockedShotAttempts ?? 0) > 0 ? ` · Blk:${u.blockedShotAttempts}` : ''}
                      </div>
                    )}
                  </td>
                  <td className="py-1 px-1.5 text-zinc-300">
                    <div>R: {u.reactionTimerSec}s</div>
                    <div className="text-[9px] text-zinc-400">CD: {u.fireCooldownSec}s</div>
                  </td>
                  <td className="py-1 px-1.5 text-zinc-300">
                    <div>
                      {u.ammoInMag}/{u.magSize} {u.isReloading ? '(RLD)' : ''}
                    </div>
                    <div className="text-[9px] text-zinc-400">
                      {u.currentSpreadDeg}° · {u.totalDamageDealt} HP
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      {selectedEnemy && (
        <div className="bg-[#141920] border border-amber-500/60 p-2.5 space-y-1 text-[10px]">
          <div className="flex justify-between font-bold text-amber-300">
            <span>
              INSPECTOR: {selectedEnemy.displayName} ({selectedEnemy.id})
            </span>
            <button
              type="button"
              onClick={() => onSelectEnemy(null)}
              className="text-zinc-400 hover:text-zinc-200"
            >
              Clear
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-zinc-300">
            <div>
              Pos: ({selectedEnemy.x}, {selectedEnemy.y}, {selectedEnemy.z})
            </div>
            <div>
              FOV/Range: {selectedEnemy.fovDeg}° / {selectedEnemy.detectionRange}m
            </div>
            <div>Hearing: {selectedEnemy.hearingRange}m</div>
            <div>
              LKP:{' '}
              {selectedEnemy.lkpX !== null
                ? `(${selectedEnemy.lkpX}, ${selectedEnemy.lkpZ}) ${selectedEnemy.lkpAgeSec}s`
                : 'None'}
            </div>
            <div>
              Shots: {selectedEnemy.shotsHit}/{selectedEnemy.shotsFired} ({selectedEnemy.accuracyPct}%)
            </div>
            <div>
              FSM Invalid: {selectedEnemy.invalidTransitionCount ?? 0} (
              {selectedEnemy.lastTransition ?? 'NONE'})
            </div>
            <div>Obstruction: {selectedEnemy.obstructionDurationSec ?? 0}s</div>
            <div>Blocked Shots: {selectedEnemy.blockedShotAttempts ?? 0}</div>
            <div>
              LOS Recovery:{' '}
              {selectedEnemy.lastLosRecoverySec !== null &&
              selectedEnemy.lastLosRecoverySec !== undefined
                ? `${selectedEnemy.lastLosRecoverySec}s`
                : '--'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

export const SquadDebugTab = React.memo(function SquadDebugTab({
  coordinator,
  metrics,
}: {
  coordinator: CombatDebugSnapshot['coordinator'];
  metrics: CombatDebugSnapshot['metrics'];
}) {
  return (
    <div className="space-y-2.5">
      <div className="bg-[#141920]/90 border border-zinc-800 p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-widest text-zinc-400">
            Global Coordinator [{coordinator.difficulty.toUpperCase()}]
          </span>
          {coordinator.pressureThrottled ? (
            <span className="px-1.5 py-0.5 bg-red-950/90 border border-red-500/80 text-red-300 text-[10px] font-bold">
              BURST THROTTLE ({coordinator.rolling2sDamage}/{coordinator.damageBurstThreshold2s} HP 2s)
            </span>
          ) : (
            <span className="px-1.5 py-0.5 bg-emerald-950/70 border border-emerald-600/60 text-emerald-300 text-[10px]">
              PRESSURE NOMINAL ({coordinator.rolling2sDamage}/{coordinator.damageBurstThreshold2s} HP 2s)
            </span>
          )}
        </div>

        <div className="grid grid-cols-4 gap-2 text-center">
          <MetricTile
            label="Direct"
            value={`${coordinator.currentGlobalAttackers}/${coordinator.maxGlobalAttackers}`}
            sub={`Avail: ${coordinator.availableGlobalTokens}`}
          />
          <MetricTile
            label="Heavy"
            value={`${coordinator.currentGlobalHeavyAttackers}/${coordinator.maxGlobalHeavyAttackers}`}
            sub="Air/Armor"
          />
          <MetricTile
            label="Suppress"
            value={`${coordinator.currentGlobalSuppressors}/${coordinator.maxGlobalSuppressors}`}
            sub={`Waiting: ${coordinator.waitingAttackersCount}`}
          />
          <MetricTile
            label="Token Health"
            value={`${metrics.tokenAcquisitionAvgMs}ms`}
            sub={`Starved: ${metrics.tokenStarvationCount} · Invalid: ${metrics.invalidAttackAttempts}`}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {coordinator.squads.map((sq) => (
          <div key={sq.squadId} className="bg-[#0B0E11] border border-zinc-800 p-2 space-y-1">
            <div className="flex justify-between font-bold text-zinc-200">
              <span>{sq.squadId}</span>
              <span className="text-zinc-400">
                Alive {sq.aliveCount}/{sq.memberCount}
              </span>
            </div>
            <div className="flex justify-between text-[10px] text-zinc-400">
              <span>
                Shooters: <strong className="text-cyan-400">{sq.activeShooters}/{sq.maxSquadAttackers}</strong>
              </span>
              <span>
                Suppressors:{' '}
                <strong className="text-purple-400">
                  {sq.activeSuppressors}/{sq.maxSquadSuppressors}
                </strong>
              </span>
              <span>Waiting: {sq.waitingCount}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
});
