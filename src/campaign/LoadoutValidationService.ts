import {
  MissionLoadoutConfig,
  NamedLoadoutPreset,
  OperatorCustomization,
} from '@/src/schemas/campaign.schema';
import { ProgressionSave } from '@/src/schemas/save.schema';

let presetIdSeq = 0;

export class LoadoutValidationService {
  public static updateActiveMissionLoadout(
    current: ProgressionSave,
    partial: Partial<MissionLoadoutConfig>,
    nowMs: number = Date.now()
  ): ProgressionSave {
    const merged: MissionLoadoutConfig = {
      ...current.activeMissionLoadout,
      ...partial,
      squadIds: partial.squadIds
        ? partial.squadIds.slice(0, 3)
        : current.activeMissionLoadout.squadIds,
    };
    return {
      ...current,
      activeMissionLoadout: merged,
      updatedAt: nowMs,
    };
  }

  public static applyPresetToSave(
    current: ProgressionSave,
    presetId: string,
    nowMs: number = Date.now()
  ): { nextSave: ProgressionSave; ok: boolean } {
    const preset = current.loadoutPresets.find((p) => p.id === presetId);
    if (!preset) return { nextSave: current, ok: false };
    return {
      nextSave: {
        ...current,
        activeMissionLoadout: {
          ...preset.config,
          squadIds: [...preset.config.squadIds],
        },
        updatedAt: nowMs,
      },
      ok: true,
    };
  }

  public static createCustomLoadoutPreset(
    current: ProgressionSave,
    name: string,
    config: MissionLoadoutConfig,
    nowMs: number = Date.now(),
    presetId?: string
  ): { nextSave: ProgressionSave; preset: NamedLoadoutPreset } {
    const cleanName =
      name.trim().slice(0, 32) || `Custom Kit ${current.loadoutPresets.length + 1}`;
    const preset: NamedLoadoutPreset = {
      id: presetId ?? `custom_${nowMs}_${++presetIdSeq}`,
      name: cleanName,
      roleTag: 'custom',
      isBuiltIn: false,
      config: {
        ...config,
        squadIds: config.squadIds.slice(0, 3),
      },
    };
    const nextPresets = [...current.loadoutPresets.slice(0, 11), preset];
    return {
      nextSave: {
        ...current,
        loadoutPresets: nextPresets,
        activeMissionLoadout: { ...preset.config, squadIds: [...preset.config.squadIds] },
        updatedAt: nowMs,
      },
      preset,
    };
  }

  public static deleteCustomLoadoutPresetById(
    current: ProgressionSave,
    presetId: string,
    nowMs: number = Date.now()
  ): { nextSave: ProgressionSave; ok: boolean } {
    const target = current.loadoutPresets.find((p) => p.id === presetId);
    if (!target || target.isBuiltIn) return { nextSave: current, ok: false };
    return {
      nextSave: {
        ...current,
        loadoutPresets: current.loadoutPresets.filter((p) => p.id !== presetId),
        updatedAt: nowMs,
      },
      ok: true,
    };
  }

  public static updateOperatorCustomization(
    current: ProgressionSave,
    operatorId: string,
    customization: Partial<OperatorCustomization>,
    nowMs: number = Date.now()
  ): ProgressionSave {
    const nextRoster = current.squadRoster.map((op) =>
      op.id === operatorId
        ? { ...op, customization: { ...op.customization, ...customization } }
        : op
    );
    return {
      ...current,
      squadRoster: nextRoster,
      updatedAt: nowMs,
    };
  }

  public static updatePlayerCustomization(
    current: ProgressionSave,
    customization: Partial<OperatorCustomization>,
    nowMs: number = Date.now()
  ): ProgressionSave {
    return {
      ...current,
      playerCustomization: { ...current.playerCustomization, ...customization },
      updatedAt: nowMs,
    };
  }
}
