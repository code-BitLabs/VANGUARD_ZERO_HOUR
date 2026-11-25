import React from 'react';
import { Download, FileText, Layers } from 'lucide-react';
import type { CombatDebugSnapshot } from '@/src/gameplay/contracts/CombatTelemetryContracts';
import {
  BaselineMetricComparison,
  buildCsvExport,
  buildJsonDiagnosticReport,
  buildMarkdownDiagnosticReport,
  buildPhysicsJsonReport,
  buildPhysicsMarkdownAuditReport,
  ComparisonVerdict,
  CsvExportKind,
  triggerBrowserDownload,
} from '@/src/gameplay/diagnostics/DiagnosticExporter';

function VerdictBadge({ verdict }: { verdict: ComparisonVerdict }) {
  const cls =
    verdict === 'Improved'
      ? 'text-emerald-400 font-bold'
      : verdict === 'Regressed'
        ? 'text-red-400 font-bold'
        : verdict === 'Unchanged'
          ? 'text-zinc-400'
          : 'text-amber-400';
  return <span className={cls}>{verdict}</span>;
}

export const ExportDebugTab = React.memo(function ExportDebugTab({
  snapshot,
  baselineSnapshot,
  baselineError,
  comparisonRows,
  onCaptureBaseline,
  onUploadBaseline,
  onClearBaseline,
}: {
  snapshot: CombatDebugSnapshot;
  baselineSnapshot: CombatDebugSnapshot | null;
  baselineError: string | null;
  comparisonRows: BaselineMetricComparison[];
  onCaptureBaseline: () => void;
  onUploadBaseline: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onClearBaseline: () => void;
}) {
  return (
    <div className="space-y-3">
      <div className="bg-[#141920] border border-zinc-800 p-2.5 space-y-2">
        <div className="text-[10px] uppercase tracking-wider text-amber-400 font-bold">
          Download Live Diagnostic Artifacts
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() =>
              triggerBrowserDownload(
                `vanguard_diag_m${snapshot.missionId}.json`,
                buildJsonDiagnosticReport(snapshot),
                'application/json'
              )
            }
            className="px-2.5 py-1 bg-amber-950/60 border border-amber-500/80 text-amber-300 font-bold uppercase text-[10px]"
          >
            <Download className="w-3 h-3 inline mr-1" />
            Full JSON
          </button>
          <button
            type="button"
            onClick={() =>
              triggerBrowserDownload(
                `vanguard_report_m${snapshot.missionId}.md`,
                buildMarkdownDiagnosticReport(snapshot),
                'text/markdown'
              )
            }
            className="px-2.5 py-1 bg-cyan-950/60 border border-cyan-500/80 text-cyan-300 font-bold uppercase text-[10px]"
          >
            <FileText className="w-3 h-3 inline mr-1" />
            Markdown Report
          </button>
          <button
            type="button"
            onClick={() =>
              triggerBrowserDownload(
                `vanguard_physics_diag_m${snapshot.missionId}.json`,
                buildPhysicsJsonReport(snapshot),
                'application/json'
              )
            }
            className="px-2.5 py-1 bg-purple-950/60 border border-purple-500/80 text-purple-300 font-bold uppercase text-[10px]"
          >
            <Layers className="w-3 h-3 inline mr-1" />
            Physics JSON
          </button>
          <button
            type="button"
            onClick={() =>
              triggerBrowserDownload(
                `vanguard_physics_audit_m${snapshot.missionId}.md`,
                buildPhysicsMarkdownAuditReport(snapshot),
                'text/markdown'
              )
            }
            className="px-2.5 py-1 bg-emerald-950/60 border border-emerald-500/80 text-emerald-300 font-bold uppercase text-[10px]"
          >
            <FileText className="w-3 h-3 inline mr-1" />
            Physics Audit MD
          </button>
          {(
            [
              ['collision_events', 'CSV: Collisions'],
              ['object_movement', 'CSV: Movement'],
              ['enemy_ai', 'CSV: Enemy AI'],
              ['damage', 'CSV: Damage'],
              ['projectiles_flight', 'CSV: Flight'],
              ['performance', 'CSV: Perf'],
              ['resources', 'CSV: Memory'],
              ['warnings', 'CSV: Warnings'],
            ] as Array<[CsvExportKind, string]>
          ).map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              onClick={() =>
                triggerBrowserDownload(
                  `vanguard_${kind}_m${snapshot.missionId}.csv`,
                  buildCsvExport(snapshot, kind),
                  'text/csv'
                )
              }
              className="px-2 py-1 bg-zinc-900 border border-zinc-700 hover:border-zinc-500 text-zinc-200 text-[10px]"
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-[#0B0E11] border border-zinc-800 p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10px] uppercase tracking-wider text-zinc-300 font-bold">
            Before &amp; After Baseline Session Comparison
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCaptureBaseline}
              className="px-2 py-0.5 bg-emerald-950/70 border border-emerald-600/80 text-emerald-300 text-[10px]"
            >
              Capture Current as Baseline
            </button>
            <label className="px-2 py-0.5 bg-zinc-900 border border-zinc-700 text-zinc-300 text-[10px] cursor-pointer">
              Upload Baseline JSON
              <input
                type="file"
                accept=".json,application/json"
                onChange={onUploadBaseline}
                className="hidden"
              />
            </label>
            {baselineSnapshot && (
              <button
                type="button"
                onClick={onClearBaseline}
                className="px-2 py-0.5 bg-zinc-900 border border-zinc-700 text-zinc-400 text-[10px]"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {baselineError && <div className="text-red-400 text-[10px]">{baselineError}</div>}

        <table className="w-full text-left border-collapse text-[10px]">
          <thead className="bg-[#141920] text-zinc-400 uppercase border-b border-zinc-800">
            <tr>
              <th className="py-1 px-1.5">Metric</th>
              <th className="py-1 px-1.5">Baseline</th>
              <th className="py-1 px-1.5">Current</th>
              <th className="py-1 px-1.5">Delta</th>
              <th className="py-1 px-1.5">Verdict</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-900">
            {comparisonRows.map((row) => (
              <tr key={row.metric}>
                <td className="py-1 px-1.5 text-zinc-200">{row.metric}</td>
                <td className="py-1 px-1.5 text-zinc-400">{row.baselineValue}</td>
                <td className="py-1 px-1.5 text-zinc-200">{row.currentValue}</td>
                <td className="py-1 px-1.5 text-zinc-300">{row.delta}</td>
                <td className="py-1 px-1.5">
                  <VerdictBadge verdict={row.verdict} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
});
