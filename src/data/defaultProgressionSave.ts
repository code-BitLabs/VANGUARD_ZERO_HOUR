import { DEFAULT_ROLE_LOADOUT_PRESETS } from '@/src/data/attachments';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';
import {
  ProgressionSave,
  ProgressionSaveSchema,
} from '@/src/schemas/save.schema';

/**
 * Creates a fully populated default progression save containing
 * the active core squad roster and default role loadout presets.
 * Used for new games, reset progression, and unrecoverable save corruption fallbacks.
 */
export function createDefaultProgressionSave(): ProgressionSave {
  const base = ProgressionSaveSchema.parse({});
  return {
    ...base,
    squadRoster: createDefaultCoreRoster(),
    loadoutPresets: DEFAULT_ROLE_LOADOUT_PRESETS.map((p) => ({
      ...p,
      config: {
        ...p.config,
        squadIds: [...p.config.squadIds],
        initialFormation: p.config.initialFormation ?? 'WEDGE',
      },
    })),
  };
}

export const DEFAULT_PROGRESSION_SAVE: ProgressionSave = createDefaultProgressionSave();
