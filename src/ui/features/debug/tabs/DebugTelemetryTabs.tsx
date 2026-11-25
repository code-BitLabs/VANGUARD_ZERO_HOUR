import React from 'react';
import type { CombatDebugSnapshot, CombatEventRecord } from '@/src/gameplay/contracts/CombatTelemetryContracts';
import { MetricTile } from '../MetricTile';

export const OverviewDebugTab = React.memo(function OverviewDebugTab({
  snapshot,
}: {
  snapshot: CombatDebugSnapshot;
}) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <MetricTile
          label="FPS / Frame"
          value={`${snapshot.performance.fps} FPS (${snapshot.performance.frameMs}ms)`}
          sub={`p95: ${snapshot.performance.p95FrameMs}ms · ${snapshot.performance.governorTier}`}
        />
        <MetricTile
          label="Global Shooters"
          value={`${snapshot.coordinator.currentGlobalAttackers} / ${snapshot.coordinator.maxGlobalAttackers}`}
          sub={`Heavy ${snapshot.coordinator.currentGlobalHeavyAttackers}/${snapshot.coordinator.maxGlobalHeavyAttackers} · Sup ${snapshot.coordinator.currentGlobalSuppressors}/${snapshot.coordinator.maxGlobalSuppressors}`}
        />
        <MetricTile
          label="DMG (5s / Total)"
          value={`${snapshot.metrics.damageLast5s} / ${snapshot.metrics.totalDamageReceived}`}
          sub={`Cover Blocked: ${snapshot.metrics.coverBlockedPercentage}%`}
        />
        <MetricTile
          label="Flight & Ordnance"
          value={`${snapshot.flightSamples.length} Airborne`}
          sub={`C4 ${snapshot.ordnanceSummary.c4Deployed}/${snapshot.ordnanceSummary.c4MaxDeployed} · Strikes ${snapshot.ordnanceSummary.bombStrikesCalled}`}
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <MetricTile
          label="Detect -> 1st Hit"
          value={
            snapshot.metrics.firstDetectToFirstDamageSec !== null
              ? `${snapshot.metrics.firstDetectToFirstDamageSec}s`
              : 'N/A'
          }
          sub={`Aware: ${snapshot.metrics.enemiesAwareCount} · Firing: ${snapshot.metrics.enemiesFiringCount}`}
        />
        <MetricTile
          label="Draw Calls / Tris"
          value={`${snapshot.performance.drawCalls} / ${snapshot.performance.triangles}`}
          sub={`CPU: ${snapshot.performance.cpuTimeMs}ms`}
        />
        <MetricTile
          label="Resources (Geo/Mat)"
          value={`${snapshot.resources.geometries} / ${snapshot.resources.materials}`}
          sub={`Post-Unload Leak: ${snapshot.resources.hasMissionLeak ? 'YES' : 'NO'}`}
        />
        <MetricTile
          label="Diagnostic Warnings"
          value={`${snapshot.warnings.length} Active`}
          sub={`Speed Outliers: ${snapshot.metrics.speedOutliersCount}`}
        />
      </div>

      {snapshot.warnings.length > 0 && (
        <div className="bg-red-950/25 border border-red-800/70 p-2 space-y-1">
          <div className="text-[10px] uppercase text-red-400 font-bold">
            Latest Rule Violations
          </div>
          {snapshot.warnings.slice(0, 3).map((w) => (
            <div key={w.id} className="text-[10px] text-zinc-200 flex justify-between gap-2">
              <span>
                <strong className="text-red-300">
                  [{w.severity}] {w.ruleId}
                </strong>{' '}
                — {w.measuredEvidence}
              </span>
              <span className="text-zinc-500 shrink-0">{w.timestampSec}s</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

export const PerformanceDebugTab = React.memo(function PerformanceDebugTab({
  performance,
}: {
  performance: CombatDebugSnapshot['performance'];
}) {
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <MetricTile
          label="FPS (Cur / 1% Low)"
          value={`${performance.fps} / ${performance.fps1PercentLow ?? performance.fps}`}
          sub={`Avg ${performance.avgFps} · Min ${performance.minFps} · Max ${performance.maxFps}`}
        />
        <MetricTile
          label="Frame (p50 / p95 / p99)"
          value={`${performance.p50FrameMs ?? performance.avgFrameMs} / ${performance.p95FrameMs} / ${performance.p99FrameMs}ms`}
          sub={`Avg ${performance.avgFrameMs}ms · CPU ${performance.cpuTimeMs}ms${performance.gpuFrameMs != null ? ` · GPU ${performance.gpuFrameMs}ms` : ''}`}
        />
        <MetricTile
          label="Render & Pixel Ratio"
          value={
            performance.renderWidth && performance.renderHeight
              ? `${performance.renderWidth}×${performance.renderHeight}`
              : `${Math.round(performance.renderScale * 100)}%`
          }
          sub={`Scale ${Math.round(performance.renderScale * 100)}% · DPR ${(performance.pixelRatio ?? 1).toFixed(2)}x · AA ${performance.aaMode ?? 'auto'} · ${performance.governorTier}`}
        />
        <MetricTile
          label="Draw / Tris / Mem"
          value={`${performance.drawCalls} / ${performance.triangles.toLocaleString()}`}
          sub={`Spikes: ${performance.spikeCount} · Heap: ${performance.memoryUsedMb != null ? `${performance.memoryUsedMb} MB` : 'N/A'}`}
        />
      </div>

      <div className="bg-[#0B0E11] border border-zinc-800 p-2.5 space-y-1.5">
        <div className="text-[10px] uppercase text-zinc-400">Subsystem CPU Timing Breakdown</div>
        {Object.entries(performance.phases).map(([phase, ms]) => {
          const pct = Math.min(100, Math.round((ms / 16.6) * 100));
          return (
            <div key={phase} className="flex items-center gap-2 text-[10px]">
              <span className="w-28 text-zinc-300">{phase}</span>
              <div className="flex-1 h-2 bg-zinc-900 border border-zinc-800 overflow-hidden">
                <div className="h-full bg-cyan-500" style={{ width: `${pct}%` }} />
              </div>
              <span className="w-16 text-right text-zinc-200">{ms.toFixed(2)} ms</span>
            </div>
          );
        })}
        <div className="pt-1 text-[9px] text-zinc-500 border-t border-zinc-900">
          {performance.gpuTimerNote}
        </div>
      </div>
    </div>
  );
});

export const ResourcesDebugTab = React.memo(function ResourcesDebugTab({
  resources,
}: {
  resources: CombatDebugSnapshot['resources'];
}) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
      <MetricTile
        label="WebGL Geometries / Mats"
        value={`${resources.geometries} / ${resources.materials}`}
        sub={`Textures: ${resources.textures} · RT: ${resources.renderTargets}`}
      />
      <MetricTile
        label="Listeners / Timers"
        value={`${resources.listeners} / ${resources.timers}`}
        sub={`Audio Voices: ${resources.audioVoices}`}
      />
      <MetricTile
        label="VFX Pool"
        value={`${resources.activePooledVfx} / ${resources.poolCapacityVfx}`}
        sub="Zero per-frame GC allocations"
      />
      <MetricTile
        label="Projectile Pool"
        value={`${resources.activePooledProjectiles} / ${resources.poolCapacityProjectiles}`}
        sub={`Active C4: ${resources.activeC4Count}`}
      />
      <MetricTile
        label="Created / Disposed"
        value={`${resources.totalCreated} / ${resources.totalDisposed}`}
        sub={`Shared: ${resources.sharedCount} · Mission: ${resources.missionCount}`}
      />
      <MetricTile
        label="Mission Leak Audit"
        value={resources.hasMissionLeak ? 'LEAK DETECTED' : 'CLEAN'}
        sub={`Post-Unload Rem: ${resources.missionRemaining} · Shared Δ: ${resources.sharedDelta}`}
      />
    </div>
  );
});

export const TimelineDebugTab = React.memo(function TimelineDebugTab({
  activeEvents,
  filteredEvents,
  eventFilter,
  timelinePaused,
  onChangeFilter,
  onTogglePause,
}: {
  activeEvents: CombatEventRecord[];
  filteredEvents: CombatEventRecord[];
  eventFilter: string;
  timelinePaused: boolean;
  onChangeFilter: (next: string) => void;
  onTogglePause: () => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <select
          value={eventFilter}
          onChange={(e) => onChangeFilter(e.target.value)}
          className="bg-[#0B0E11] border border-zinc-800 px-2 py-1 text-[10px] text-zinc-200"
        >
          <option value="ALL">All Event Kinds ({activeEvents.length})</option>
          <option value="PROJECTILE_SPAWN">PROJECTILE_SPAWN</option>
          <option value="EXPLOSION">EXPLOSION</option>
          <option value="C4_EVENT">C4_EVENT</option>
          <option value="STRIKE_CALLED">STRIKE_CALLED</option>
          <option value="NUKE_EVENT">NUKE_EVENT</option>
          <option value="TOKEN_ACQUIRED">TOKEN_ACQUIRED</option>
          <option value="PLAYER_DAMAGED">PLAYER_DAMAGED</option>
          <option value="DESTRUCTION">DESTRUCTION</option>
        </select>
        <button
          type="button"
          onClick={onTogglePause}
          className={`px-2.5 py-1 border text-[10px] font-bold uppercase ${
            timelinePaused
              ? 'border-amber-500 bg-amber-950/60 text-amber-300'
              : 'border-zinc-700 bg-zinc-900 text-zinc-300'
          }`}
        >
          {timelinePaused ? 'Resume Timeline' : 'Freeze Timeline'}
        </button>
      </div>

      <div className="bg-[#0B0E11] border border-zinc-800 p-2 max-h-64 overflow-y-auto space-y-1">
        {filteredEvents.slice(0, 120).map((ev) => (
          <div
            key={ev.id}
            className="flex items-start justify-between gap-2 text-[10px] border-b border-zinc-900 pb-0.5"
          >
            <span className="text-zinc-500 shrink-0">{ev.timestampSec.toFixed(1)}s</span>
            <span className="font-semibold text-amber-400 shrink-0">[{ev.kind}]</span>
            <span className="text-zinc-300 flex-1 truncate" title={ev.summary}>
              {ev.unitId} ({ev.domain}): {ev.summary}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
});

export const WarningsDebugTab = React.memo(function WarningsDebugTab({
  warnings,
}: {
  warnings: CombatDebugSnapshot['warnings'];
}) {
  return (
    <div className="space-y-2 max-h-72 overflow-y-auto">
      {warnings.length === 0 ? (
        <div className="bg-emerald-950/25 border border-emerald-700/60 p-3 text-emerald-300 text-xs">
          All combat AI, flight kinematics, explosion deduplication, performance &amp; leak checks nominal.
        </div>
      ) : (
        warnings.map((w) => (
          <div
            key={w.id}
            className={`border p-2.5 space-y-1 text-[10px] ${
              w.severity === 'CRITICAL'
                ? 'bg-red-950/35 border-red-600/80'
                : w.severity === 'WARNING'
                  ? 'bg-amber-950/30 border-amber-600/70'
                  : 'bg-[#141920] border-zinc-700'
            }`}
          >
            <div className="flex justify-between font-bold">
              <span
                className={
                  w.severity === 'CRITICAL'
                    ? 'text-red-300'
                    : w.severity === 'WARNING'
                      ? 'text-amber-300'
                      : 'text-cyan-300'
                }
              >
                [{w.severity}] {w.ruleId} · {w.subsystem} ({w.entityId})
              </span>
              <span className="text-zinc-400">{w.timestampSec}s</span>
            </div>
            <div className="text-zinc-200">Evidence: {w.measuredEvidence}</div>
            <div className="text-zinc-400">Expected: {w.expectedBehavior}</div>
            <div className="text-zinc-300">Action: {w.suggestedInvestigation}</div>
          </div>
        ))
      )}
    </div>
  );
});
