import { useMemo } from 'react';
import { AlertTriangle, Check, Users } from 'lucide-react';
import { resolveDeployableFireteam } from '@/src/data/squadRoster';
import {
  FORMATION_TACTICAL_PROFILES,
  SQUAD_COMPOSITION_PRESETS,
  resolveSquadPresetIds,
} from '@/src/campaign/DeploymentConfigValidator';
import { InitialFormation } from '@/src/schemas/campaign.schema';
import { useProgressionStore } from '@/src/stores/progressionStore';
import { FireteamOperatorCard } from './FireteamOperatorCard';

interface FireteamRosterSectionProps {
  isCompactLandscape: boolean;
  presetFeedback: string | null;
  onPresetFeedback: (message: string | null) => void;
  onUiClick: () => void;
}

export function FireteamRosterSection({
  isCompactLandscape,
  presetFeedback,
  onPresetFeedback,
  onUiClick,
}: FireteamRosterSectionProps) {
  const squadRoster = useProgressionStore((s) => s.save.squadRoster);
  const squadIds = useProgressionStore((s) => s.save.activeMissionLoadout.squadIds);
  const initialFormation = useProgressionStore(
    (s) => s.save.activeMissionLoadout.initialFormation
  );
  const requisitionPoints = useProgressionStore((s) => s.save.requisitionPoints);
  const updateMissionLoadout = useProgressionStore((s) => s.updateMissionLoadout);
  const expediteOperatorRecovery = useProgressionStore((s) => s.expediteOperatorRecovery);

  const selectedSquadSet = useMemo(() => new Set(squadIds), [squadIds]);
  const resolvedFireteam = useMemo(
    () => resolveDeployableFireteam(squadRoster, squadIds, 3),
    [squadRoster, squadIds]
  );

  const handleToggleOperator = (operatorId: string) => {
    const op = squadRoster.find((r) => r.id === operatorId);
    if (!op || op.status !== 'active') return;
    onUiClick();
    onPresetFeedback(null);

    if (selectedSquadSet.has(operatorId)) {
      // Allow deselecting down to 0 so player can pick a replacement; validator catches < 3 or backfill explains reserve
      const next = squadIds.filter((id) => id !== operatorId);
      updateMissionLoadout({ squadIds: next });
      return;
    }

    if (squadIds.length >= 3) {
      // Replace the oldest selected operator when already at 3 for smooth single-tap swap
      const next = [...squadIds.slice(1), operatorId];
      updateMissionLoadout({ squadIds: next });
    } else {
      updateMissionLoadout({ squadIds: [...squadIds, operatorId] });
    }
  };

  const handleExpediteOperator = (operatorId: string) => {
    onUiClick();
    expediteOperatorRecovery(operatorId);
  };

  const handleApplySquadPreset = (
    presetId: (typeof SQUAD_COMPOSITION_PRESETS)[number]['id']
  ) => {
    onUiClick();
    const presetMeta = SQUAD_COMPOSITION_PRESETS.find((p) => p.id === presetId);
    const res = resolveSquadPresetIds(presetId, squadRoster);
    updateMissionLoadout({
      squadIds: res.squadIds,
      initialFormation: res.formation,
    });
    const presetName = presetMeta?.name ?? presetId;
    if (res.missingRoles.length > 0) {
      onPresetFeedback(
        `Applied ${presetName}. Unavailable role${res.missingRoles.length > 1 ? 's' : ''} (${res.missingRoles.join(', ')}) will use healthy substitutes or Tactical Reserve.`
      );
    } else {
      onPresetFeedback(`Applied ${presetName} (${res.formation} formation).`);
    }
  };

  return (
    <section
      data-testid="fireteam-roster-section"
      aria-label="Fireteam Roster and Tactics"
      className={
        isCompactLandscape
          ? 'bg-[#11161D] border border-zinc-800 rounded-sm p-2.5 space-y-2'
          : 'bg-[#11161D] border border-zinc-800 rounded-sm p-4 space-y-4'
      }
    >
      <div
        className={
          isCompactLandscape
            ? 'flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 border-b border-zinc-800/80 pb-2'
            : 'flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800/80 pb-3'
        }
      >
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-cyan-400 shrink-0" />
          <div>
            <h3 className="font-display text-sm sm:text-base font-bold uppercase text-white leading-tight">
              Fireteam Roster & Tactics
            </h3>
            <p className="font-mono text-[9.5px] sm:text-[10.5px] text-zinc-400">
              Select up to 3 active specialists ({squadIds.length}/3 assigned) and starting formation.
            </p>
          </div>
        </div>

        {/* Editable Squad Composition Presets */}
        <div className="flex flex-wrap gap-1">
          {SQUAD_COMPOSITION_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`squad-preset-${preset.id}`}
              onClick={() => handleApplySquadPreset(preset.id)}
              className={
                isCompactLandscape
                  ? 'min-h-[28px] px-2 py-0.5 rounded-xs bg-[#0B0E11] border border-zinc-800 hover:border-cyan-400/70 font-mono text-[9px] uppercase text-zinc-300 hover:text-white cursor-pointer'
                  : 'min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-xs bg-[#0B0E11] border border-zinc-800 hover:border-cyan-400/70 font-mono text-[10px] uppercase text-zinc-300 hover:text-white cursor-pointer'
              }
              title={preset.tagline}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </div>

      {presetFeedback && (
        <div className="bg-cyan-500/10 border border-cyan-500/30 rounded-xs px-2.5 py-1.5 font-mono text-[10.5px] text-cyan-200">
          {presetFeedback}
        </div>
      )}

      {/* 5 Specialist Cards */}
      <div
        className={
          isCompactLandscape
            ? 'grid grid-cols-2 sm:grid-cols-5 gap-1.5'
            : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5'
        }
      >
        {squadRoster.map((op) => (
          <FireteamOperatorCard
            key={op.id}
            operator={op}
            isSelected={selectedSquadSet.has(op.id)}
            requisitionPoints={requisitionPoints}
            isCompactLandscape={isCompactLandscape}
            onToggleOperator={handleToggleOperator}
            onExpediteOperator={handleExpediteOperator}
          />
        ))}
      </div>

      {/* Transparent Tactical Reserve Substitution Notice */}
      {resolvedFireteam.reserveCount > 0 && (
        <div
          data-testid="fireteam-reserve-notice"
          className="bg-amber-500/10 border border-amber-500/35 rounded-xs px-2.5 py-1.5 flex items-start gap-1.5 text-[11px] text-amber-200"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-mono font-bold uppercase text-[9.5px]">
              Tactical Reserve Active:
            </span>{' '}
            {resolvedFireteam.reserveCount} reserve specialist
            {resolvedFireteam.reserveCount > 1 ? 's' : ''} will backfill unassigned slots.
          </div>
        </div>
      )}

      {/* Initial Starting Formation Selector */}
      <div className="pt-1.5 border-t border-zinc-800/80 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="font-mono text-[9.5px] sm:text-[10.5px] uppercase tracking-wider text-zinc-300">
            Initial Starting Formation
          </div>
          <div className="font-mono text-[9px] text-zinc-500">Change in-mission via [Q]</div>
        </div>

        <div
          className={
            isCompactLandscape
              ? 'grid grid-cols-2 sm:grid-cols-4 gap-1.5'
              : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2'
          }
          role="group"
          aria-label="Initial squad formation"
        >
          {FORMATION_TACTICAL_PROFILES.map((fmt) => {
            const isSelected = (initialFormation ?? 'WEDGE') === fmt.id;
            return (
              <button
                key={fmt.id}
                type="button"
                data-testid={`formation-option-${fmt.id}`}
                aria-pressed={isSelected}
                onClick={() => {
                  onUiClick();
                  updateMissionLoadout({ initialFormation: fmt.id as InitialFormation });
                }}
                className={`min-h-[36px] sm:min-h-[40px] text-left p-1.5 sm:p-2 rounded-xs border transition-colors motion-reduce:transition-none cursor-pointer ${
                  isSelected
                    ? 'bg-[#141E28] border-cyan-400 text-white'
                    : 'bg-[#0B0E11] border-zinc-800 text-zinc-300 hover:border-zinc-600'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-display text-[11px] sm:text-xs font-bold uppercase">
                    {fmt.label}
                  </span>
                  {isSelected && <Check className="w-3 h-3 text-cyan-400" />}
                </div>
                <div className="text-[10px] text-zinc-400 mt-0.5 leading-tight line-clamp-1">
                  {fmt.implication}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
