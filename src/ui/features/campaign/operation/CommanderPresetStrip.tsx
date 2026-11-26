import { useState } from 'react';
import { X } from 'lucide-react';
import { DEFAULT_ROLE_LOADOUT_PRESETS } from '@/src/data/attachments';
import { DeploymentMode, MissionLoadoutConfig } from '@/src/schemas/campaign.schema';
import { useProgressionStore } from '@/src/stores/progressionStore';

const MAX_CUSTOM_PRESETS = 8;
const MAX_PRESET_NAME_LENGTH = 32;

interface CommanderPresetStripProps {
  deploymentMode: DeploymentMode;
  isCompactLandscape: boolean;
  onPresetFeedback: (message: string | null) => void;
  onUiClick: () => void;
}

/**
 * Role-kit chips plus the custom preset lifecycle (save / apply / delete).
 *
 * Solo deployments keep the saved fireteam roster intact: only weapon and tactical
 * fields are applied, matching the built-in role-kit behaviour.
 */
export function CommanderPresetStrip({
  deploymentMode,
  isCompactLandscape,
  onPresetFeedback,
  onUiClick,
}: CommanderPresetStripProps) {
  const loadout = useProgressionStore((s) => s.save.activeMissionLoadout);
  const loadoutPresets = useProgressionStore((s) => s.save.loadoutPresets);
  const updateMissionLoadout = useProgressionStore((s) => s.updateMissionLoadout);
  const applyLoadoutPreset = useProgressionStore((s) => s.applyLoadoutPreset);
  const saveCustomLoadoutPreset = useProgressionStore((s) => s.saveCustomLoadoutPreset);
  const deleteCustomLoadoutPreset = useProgressionStore((s) => s.deleteCustomLoadoutPreset);
  const [presetNameDraft, setPresetNameDraft] = useState('');

  const customPresets = loadoutPresets.filter((preset) => !preset.isBuiltIn);
  const trimmedName = presetNameDraft.trim();
  const isSaveDisabled = trimmedName.length === 0;

  const chipClassName = isCompactLandscape
    ? 'min-h-[28px] px-2 py-0.5 rounded-xs bg-[#141920] border border-zinc-800 hover:border-amber-400/70 font-mono text-[9px] uppercase text-zinc-300 hover:text-white cursor-pointer'
    : 'min-h-[44px] sm:min-h-[32px] px-2.5 py-1 rounded-xs bg-[#141920] border border-zinc-800 hover:border-amber-400/70 font-mono text-[10px] uppercase text-zinc-300 hover:text-white cursor-pointer';

  // Applies one preset with the shared solo-vs-fireteam rule.
  const applyPresetLoadout = (presetId: string, config: MissionLoadoutConfig) => {
    if (deploymentMode === 'solo') {
      // Solo: weapons & tactical only, so the persisted fireteam roster is preserved.
      updateMissionLoadout({
        primaryWeapon: config.primaryWeapon,
        secondaryWeapon: config.secondaryWeapon,
        heavyWeapon: config.heavyWeapon,
        tacticalEquipment: config.tacticalEquipment,
      });
    } else {
      applyLoadoutPreset(presetId);
    }
  };

  const handleApplyRoleLoadoutPreset = (presetId: string) => {
    onUiClick();
    const preset = DEFAULT_ROLE_LOADOUT_PRESETS.find((candidate) => candidate.id === presetId);
    if (!preset) return;
    applyPresetLoadout(preset.id, preset.config);
    onPresetFeedback(`Equipped ${preset.name} kit.`);
  };

  const handleApplyCustomLoadoutPreset = (presetId: string) => {
    onUiClick();
    const preset = loadoutPresets.find((candidate) => candidate.id === presetId);
    if (!preset) return;
    applyPresetLoadout(preset.id, preset.config);
    onPresetFeedback(`Equipped ${preset.name} preset.`);
  };

  const handleSaveCustomLoadoutPreset = () => {
    onUiClick();
    if (!trimmedName) return;

    // An empty squad list is rejected by the save schema, so the preset would vanish on reload.
    if (loadout.squadIds.length === 0) {
      onPresetFeedback('Cannot save a preset without at least one squad operator assigned.');
      return;
    }

    if (customPresets.length >= MAX_CUSTOM_PRESETS) {
      onPresetFeedback(
        `Custom preset limit reached (${MAX_CUSTOM_PRESETS}). Delete a custom preset to save another.`
      );
      return;
    }

    const normalizedName = trimmedName.toLowerCase();
    const isDuplicate = loadoutPresets.some(
      (preset) => preset.name.trim().toLowerCase() === normalizedName
    );
    if (isDuplicate) {
      onPresetFeedback(`A preset named "${trimmedName}" already exists.`);
      return;
    }

    // Snapshot the live loadout through the store; persistence happens inside the action.
    saveCustomLoadoutPreset(trimmedName, loadout);
    setPresetNameDraft('');
    onPresetFeedback(`Saved "${trimmedName}" preset.`);
  };

  const handleDeleteCustomLoadoutPreset = (presetId: string, presetLabel: string) => {
    onUiClick();
    if (!deleteCustomLoadoutPreset(presetId)) return;
    onPresetFeedback(`Removed "${presetLabel}" preset.`);
  };

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-1" role="group" aria-label="Loadout presets">
        {DEFAULT_ROLE_LOADOUT_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-testid={`loadout-preset-${preset.id}`}
            onClick={() => handleApplyRoleLoadoutPreset(preset.id)}
            className={chipClassName}
          >
            {preset.name}
          </button>
        ))}

        {customPresets.map((preset) => (
          <div
            key={preset.id}
            className="inline-flex"
            role="group"
            aria-label={`Custom preset ${preset.name}`}
          >
            <button
              type="button"
              data-testid={`loadout-preset-${preset.id}`}
              onClick={() => handleApplyCustomLoadoutPreset(preset.id)}
              className={`${chipClassName} rounded-r-none border-r-0`}
            >
              {preset.name}
            </button>
            <button
              type="button"
              data-testid={`delete-loadout-preset-${preset.id}`}
              aria-label={`Delete preset ${preset.name}`}
              title={`Delete preset ${preset.name}`}
              onClick={() => handleDeleteCustomLoadoutPreset(preset.id, preset.name)}
              className={`${
                isCompactLandscape ? 'min-h-[28px] w-6' : 'min-h-[44px] sm:min-h-[32px] w-7'
              } inline-flex items-center justify-center rounded-r-xs bg-[#141920] border border-zinc-800 text-zinc-500 hover:text-red-300 hover:border-red-400/70 cursor-pointer`}
            >
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>

      <form
        data-testid="save-loadout-preset-form"
        className="flex items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          handleSaveCustomLoadoutPreset();
        }}
      >
        <label
          htmlFor="loadout-preset-name-input"
          className="font-mono text-[9px] uppercase tracking-wider text-zinc-500"
        >
          Preset name
        </label>
        <input
          id="loadout-preset-name-input"
          data-testid="loadout-preset-name-input"
          type="text"
          value={presetNameDraft}
          maxLength={MAX_PRESET_NAME_LENGTH}
          placeholder="Name current kit"
          onChange={(event) => setPresetNameDraft(event.target.value)}
          className="min-w-0 w-28 sm:w-36 bg-[#0B0E11] border border-zinc-800 rounded-xs px-2 py-1 font-mono text-[10px] text-white placeholder:text-zinc-600 focus:outline-none focus:border-amber-400/70"
        />
        <button
          type="submit"
          data-testid="save-loadout-preset-btn"
          disabled={isSaveDisabled}
          className={`${
            isCompactLandscape ? 'min-h-[28px]' : 'min-h-[44px] sm:min-h-[32px]'
          } px-2 py-0.5 rounded-xs bg-amber-500/10 border border-amber-500/40 font-mono text-[9px] sm:text-[10px] uppercase text-amber-200 ${
            isSaveDisabled
              ? 'opacity-40 cursor-not-allowed'
              : 'hover:bg-amber-500/20 hover:border-amber-400/70 cursor-pointer'
          }`}
        >
          Save Kit
        </button>
      </form>
    </div>
  );
}
