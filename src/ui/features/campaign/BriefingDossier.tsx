import { MissionConfig } from '@/src/schemas/mission.schema';

interface BriefingDossierProps {
  mission: MissionConfig;
}

const SECTION_LABEL_CLASS = 'font-mono text-[10px] uppercase tracking-wider';

/**
 * Authored briefing lines are optional by default in the schema, so blank and
 * whitespace-only entries must never produce an empty list row.
 */
function normalizeAuthoredLines(lines: ReadonlyArray<string>): string[] {
  return lines.map((line) => line.trim()).filter((line) => line.length > 0);
}

export function BriefingDossier({ mission }: BriefingDossierProps) {
  const threats = normalizeAuthoredLines(mission.threatSummary);
  const requiredActions = normalizeAuthoredLines(mission.requiredActionsSummary);
  const extractionConditions = mission.extractionConditions?.trim() ?? '';

  return (
    <div className="space-y-4" data-testid="drawer-content-briefing">
      <div>
        <h3 className={`${SECTION_LABEL_CLASS} text-amber-400`}>Full Operational Briefing</h3>
        <p className="text-sm text-zinc-200 leading-relaxed mt-1.5 break-words">{mission.briefing}</p>
      </div>

      {threats.length > 0 && (
        <div className="border-t border-zinc-800 pt-3 space-y-2" data-testid="briefing-threat-summary">
          <h3 className={`${SECTION_LABEL_CLASS} text-amber-400`}>Threat Summary</h3>
          <ul className="list-disc pl-4 space-y-1.5 text-xs text-zinc-200 marker:text-amber-400">
            {threats.map((threat, index) => (
              <li key={`${index}-${threat}`} className="break-words">
                {threat}
              </li>
            ))}
          </ul>
        </div>
      )}

      {requiredActions.length > 0 && (
        <div
          className="border-t border-zinc-800 pt-3 space-y-2"
          data-testid="briefing-required-actions"
        >
          <h3 className={`${SECTION_LABEL_CLASS} text-cyan-400`}>Required Actions</h3>
          <ol className="list-decimal pl-4 space-y-1.5 text-xs text-zinc-200 marker:font-mono marker:text-cyan-400">
            {requiredActions.map((action, index) => (
              <li key={`${index}-${action}`} className="break-words">
                {action}
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="border-t border-zinc-800 pt-3 space-y-2">
        <h3 className={`${SECTION_LABEL_CLASS} text-cyan-400`}>
          Staged Mission Objectives ({mission.objectives.length})
        </h3>
        <div className="space-y-2">
          {mission.objectives.map((obj, idx) => {
            const prerequisiteHint = obj.actionMeta?.prerequisiteHint?.trim() ?? '';
            return (
              <div
                key={obj.id}
                data-testid={`briefing-objective-${obj.id}`}
                className="bg-[#141920] border border-zinc-800 p-3 rounded-sm flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="font-mono text-[10px] text-amber-400 uppercase">
                    Stage {obj.stageIndex ?? idx + 1} · {!obj.isOptional ? 'Primary' : 'Optional'}
                  </div>
                  <div className="text-sm font-semibold text-white mt-0.5">{obj.title}</div>
                  <p className="text-xs text-zinc-400 mt-0.5 break-words">{obj.description}</p>
                  {prerequisiteHint.length > 0 && (
                    <p className="text-[11px] text-amber-300/80 mt-1 break-words">
                      {prerequisiteHint}
                    </p>
                  )}
                </div>
                <span className="font-mono text-xs text-zinc-300 tabular-nums shrink-0">
                  Target {obj.targetCount}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {extractionConditions.length > 0 && (
        <div
          className="border-l-2 border-amber-500/60 pl-3 py-0.5"
          data-testid="briefing-extraction-conditions"
        >
          <h3 className={`${SECTION_LABEL_CLASS} text-amber-400`}>Extraction Conditions</h3>
          <p className="text-xs text-zinc-200 leading-relaxed mt-1 break-words">
            {extractionConditions}
          </p>
        </div>
      )}
    </div>
  );
}
