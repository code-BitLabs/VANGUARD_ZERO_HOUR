import { DEFAULT_ROLE_LOADOUT_PRESETS } from '@/src/data/attachments';
import { createDefaultCoreRoster } from '@/src/data/squadRoster';
import { createDefaultProgressionSave } from '@/src/data/defaultProgressionSave';
import {
  CampaignLedgerSchema,
  MissionLoadoutConfigSchema,
  NamedLoadoutPresetSchema,
  OperatorCustomizationSchema,
  SavedWeaponBuildSchema,
  SquadOperatorRecordSchema,
} from '@/src/schemas/campaign.schema';
import {
  MissionRecord,
  MissionRecordSchema,
  ProgressionSave,
  ProgressionSaveSchema,
} from '@/src/schemas/save.schema';
import { synthesizeLegacyCampaignLedger } from './campaignLegacyMigration';

export const KNOWN_WEAPON_IDS: ReadonlySet<string> = new Set([
  'assault_rifle',
  'smg',
  'sniper_rifle',
  'shotgun',
  'lmg',
  'pistol',
  'rocket_launcher',
  'guided_missile',
  'grenade_launcher',
]);

export const KNOWN_MODIFIER_IDS: ReadonlySet<string> = new Set([
  'scarce_supply',
  'precision_doctrine',
  'high_lethality',
  'iron_operator',
]);

export interface SchemaMigration {
  readonly fromRevision: number;
  readonly toRevision: number;
  migrate(raw: Record<string, unknown>): Record<string, unknown>;
}

const SCHEMA_MIGRATIONS: readonly SchemaMigration[] = [
  {
    fromRevision: 1,
    toRevision: 2,
    migrate(raw) {
      return {
        ...raw,
        schemaRevision: 2,
        requisitionPoints: raw.requisitionPoints ?? 500,
      };
    },
  },
  {
    fromRevision: 2,
    toRevision: 3,
    migrate(raw) {
      return {
        ...raw,
        schemaRevision: 3,
        unlockedAttachments: raw.unlockedAttachments ?? [],
        weaponAttachments: raw.weaponAttachments ?? {},
      };
    },
  },
  {
    fromRevision: 3,
    toRevision: 4,
    migrate(raw) {
      return {
        ...raw,
        schemaRevision: 4,
      };
    },
  },
];

function extractCompletedMissionIds(records: Record<string, MissionRecord>): number[] {
  return Object.values(records)
    .filter((r) => r.completed)
    .map((r) => r.missionId)
    .sort((a, b) => a - b);
}

export function backfillStage7Fields(save: ProgressionSave): ProgressionSave {
  const completedIds = extractCompletedMissionIds(save.missionRecords);
  const needsLegacyLedger =
    save.campaignLedger.events.length === 0 && completedIds.length > 0;
  const roster =
    save.squadRoster && save.squadRoster.length >= 5
      ? save.squadRoster
      : createDefaultCoreRoster();
  const presets =
    save.loadoutPresets && save.loadoutPresets.length > 0
      ? save.loadoutPresets
      : DEFAULT_ROLE_LOADOUT_PRESETS.map((p) => ({
          ...p,
          config: { ...p.config, squadIds: [...p.config.squadIds] },
        }));

  return {
    ...save,
    schemaRevision: Math.max(4, save.schemaRevision ?? 4),
    campaignLedger: needsLegacyLedger
      ? synthesizeLegacyCampaignLedger(completedIds)
      : save.campaignLedger,
    squadRoster: roster,
    loadoutPresets: presets,
  };
}

function stripPrototypePollutionKeys<T>(obj: T): T {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) {
    return obj.map(stripPrototypePollutionKeys) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
      continue;
    }
    clean[k] = stripPrototypePollutionKeys(v);
  }
  return clean as T;
}

/**
 * Executes ordered migrations and isolates unrecognized weapons/missions/modifiers into unknownArchiveFields.
 */
function sanitizeAndQuarantine(rawInput: Record<string, unknown>): {
  sanitized: Record<string, unknown>;
  hasFatalCorruption: boolean;
} {
  const input = stripPrototypePollutionKeys(rawInput);
  // Check fatal version or numeric bounds
  const ver = input.version;
  if (ver !== undefined && ver !== 1 && ver !== 2) {
    return { sanitized: input, hasFatalCorruption: true };
  }
  if (typeof input.xp === 'number' && input.xp < 0) {
    return { sanitized: input, hasFatalCorruption: true };
  }
  if (typeof input.requisitionPoints === 'number' && input.requisitionPoints < 0) {
    return { sanitized: input, hasFatalCorruption: true };
  }

  const raw: Record<string, unknown> = { ...input };
  if (raw.version === 1) {
    raw.version = 2;
  }

  // Run sequential migrations
  let currentRev = typeof raw.schemaRevision === 'number' ? raw.schemaRevision : 1;
  for (const migration of SCHEMA_MIGRATIONS) {
    if (currentRev === migration.fromRevision) {
      const migrated = migration.migrate(raw);
      Object.assign(raw, migrated);
      currentRev = migration.toRevision;
    }
  }

  const unknownArchive: Record<string, unknown> =
    raw.unknownArchiveFields && typeof raw.unknownArchiveFields === 'object' && !Array.isArray(raw.unknownArchiveFields)
      ? { ...(raw.unknownArchiveFields as Record<string, unknown>) }
      : {};

  // Quarantine unknown weaponUpgrades and backfill missing keys on known weapons
  if (raw.weaponUpgrades && typeof raw.weaponUpgrades === 'object' && !Array.isArray(raw.weaponUpgrades)) {
    const upgrades = { ...(raw.weaponUpgrades as Record<string, unknown>) };
    for (const key of Object.keys(upgrades)) {
      if (!KNOWN_WEAPON_IDS.has(key)) {
        unknownArchive[`weaponUpgrade_${key}`] = upgrades[key];
        delete upgrades[key];
      } else if (upgrades[key] && typeof upgrades[key] === 'object' && !Array.isArray(upgrades[key])) {
        const entry = upgrades[key] as Record<string, unknown>;
        const clampUpgrade = (v: unknown): number =>
          Math.max(0, Math.min(5, Math.floor(typeof v === 'number' && !Number.isNaN(v) ? v : 0)));
        upgrades[key] = {
          damage: clampUpgrade(entry.damage),
          recoil: clampUpgrade(entry.recoil),
          capacity: clampUpgrade(entry.capacity),
          reload: clampUpgrade(entry.reload),
        };
      }
    }
    raw.weaponUpgrades = upgrades;
  }

  // Quarantine unknown weaponMasteryKills
  if (raw.weaponMasteryKills && typeof raw.weaponMasteryKills === 'object' && !Array.isArray(raw.weaponMasteryKills)) {
    const mastery = { ...(raw.weaponMasteryKills as Record<string, unknown>) };
    for (const key of Object.keys(mastery)) {
      if (!KNOWN_WEAPON_IDS.has(key)) {
        unknownArchive[`weaponMastery_${key}`] = mastery[key];
        delete mastery[key];
      }
    }
    raw.weaponMasteryKills = mastery;
  }

  // Quarantine unknown weaponAttachments
  if (raw.weaponAttachments && typeof raw.weaponAttachments === 'object' && !Array.isArray(raw.weaponAttachments)) {
    const attachments = { ...(raw.weaponAttachments as Record<string, unknown>) };
    for (const key of Object.keys(attachments)) {
      if (!KNOWN_WEAPON_IDS.has(key)) {
        unknownArchive[`weaponAttachments_${key}`] = attachments[key];
        delete attachments[key];
      }
    }
    raw.weaponAttachments = attachments;
  }

  // Quarantine unknown or invalid missionRecords (missionId > 5 or < 1, or schema violation)
  if (raw.missionRecords && typeof raw.missionRecords === 'object' && !Array.isArray(raw.missionRecords)) {
    const records = { ...(raw.missionRecords as Record<string, unknown>) };
    const quarantinedMissions: string[] = [];
    for (const key of Object.keys(records)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        delete records[key];
        continue;
      }
      const rec = records[key];
      const parsed = MissionRecordSchema.safeParse(rec);
      if (parsed.success) {
        records[key] = parsed.data;
      } else {
        unknownArchive[`missionRecord_${key}`] = rec;
        quarantinedMissions.push(key);
        delete records[key];
      }
    }
    if (quarantinedMissions.length > 0) {
      unknownArchive['quarantinedMissionRecords'] = quarantinedMissions;
    }
    raw.missionRecords = records;
  }

  // Quarantine unknown activeModifiers
  if (Array.isArray(raw.activeModifiers)) {
    const validMods: string[] = [];
    const quarantinedMods: unknown[] = [];
    for (const mod of raw.activeModifiers) {
      if (typeof mod === 'string' && KNOWN_MODIFIER_IDS.has(mod)) {
        validMods.push(mod);
      } else {
        quarantinedMods.push(mod);
      }
    }
    raw.activeModifiers = validMods;
    if (quarantinedMods.length > 0) {
      unknownArchive['quarantinedActiveModifiers'] = quarantinedMods;
    }
  }

  // Quarantine unknown selectedLoadout weapons
  if (Array.isArray(raw.selectedLoadout)) {
    const validWeapons = raw.selectedLoadout.filter((w) => typeof w === 'string' && KNOWN_WEAPON_IDS.has(w));
    if (validWeapons.length === 0) {
      validWeapons.push('assault_rifle');
    }
    if (validWeapons.length < raw.selectedLoadout.length) {
      unknownArchive['quarantinedSelectedLoadout'] = raw.selectedLoadout.filter(
        (w) => typeof w !== 'string' || !KNOWN_WEAPON_IDS.has(w)
      );
    }
    raw.selectedLoadout = validWeapons;
  }

  // Quarantine invalid activeMissionLoadout
  if (raw.activeMissionLoadout !== undefined) {
    const parsedLoadout = MissionLoadoutConfigSchema.safeParse(raw.activeMissionLoadout);
    if (!parsedLoadout.success) {
      unknownArchive['quarantinedActiveMissionLoadout'] = raw.activeMissionLoadout;
      raw.activeMissionLoadout = {
        primaryWeapon: 'assault_rifle',
        secondaryWeapon: 'pistol',
        heavyWeapon: 'rocket_launcher',
        tacticalEquipment: 'frag_pack',
        squadIds: ['vanguard_2', 'bulwark_3', 'lifeline_6'],
        initialFormation: 'WEDGE',
      };
    }
  }

  // Quarantine invalid loadoutPresets
  if (Array.isArray(raw.loadoutPresets)) {
    const validPresets: unknown[] = [];
    const quarantinedPresets: unknown[] = [];
    for (const preset of raw.loadoutPresets) {
      const parsed = NamedLoadoutPresetSchema.safeParse(preset);
      if (parsed.success) {
        validPresets.push(parsed.data);
      } else {
        quarantinedPresets.push(preset);
      }
    }
    if (quarantinedPresets.length > 0) {
      unknownArchive['quarantinedLoadoutPresets'] = quarantinedPresets;
    }
    raw.loadoutPresets =
      validPresets.length > 0
        ? validPresets
        : DEFAULT_ROLE_LOADOUT_PRESETS.map((p) => ({
            ...p,
            config: {
              ...p.config,
              squadIds: [...p.config.squadIds],
              initialFormation: p.config.initialFormation ?? 'WEDGE',
            },
          }));
  }

  // Quarantine invalid savedWeaponBuilds & enforce cap of 30
  if (Array.isArray(raw.savedWeaponBuilds)) {
    const validBuilds: unknown[] = [];
    const quarantinedBuilds: unknown[] = [];
    for (const build of raw.savedWeaponBuilds) {
      const parsed = SavedWeaponBuildSchema.safeParse(build);
      if (parsed.success && KNOWN_WEAPON_IDS.has(parsed.data.weaponId)) {
        validBuilds.push(parsed.data);
      } else {
        quarantinedBuilds.push(build);
      }
    }
    if (quarantinedBuilds.length > 0) {
      unknownArchive['quarantinedSavedWeaponBuilds'] = quarantinedBuilds;
    }
    raw.savedWeaponBuilds = validBuilds.slice(0, 30);
  }

  // Quarantine invalid campaignLedger & enforce event cap of 200
  if (raw.campaignLedger !== undefined) {
    const parsedLedger = CampaignLedgerSchema.safeParse(raw.campaignLedger);
    if (!parsedLedger.success) {
      unknownArchive['quarantinedCampaignLedger'] = raw.campaignLedger;
      raw.campaignLedger = {
        nextSequence: 1,
        events: [],
        timelineRevision: 1,
        shiftedDownstreamMissions: [],
      };
    } else {
      raw.campaignLedger = {
        ...parsedLedger.data,
        events: parsedLedger.data.events.slice(-200),
      };
    }
  }

  // Quarantine invalid squadRoster & ensure valid core roster with per-operator quarantine
  if (Array.isArray(raw.squadRoster)) {
    const validOps: any[] = [];
    const quarantinedOps: unknown[] = [];
    for (const op of raw.squadRoster) {
      const parsed = SquadOperatorRecordSchema.safeParse(op);
      if (parsed.success) {
        validOps.push(parsed.data);
      } else {
        quarantinedOps.push(op);
      }
    }
    if (quarantinedOps.length > 0) {
      unknownArchive['quarantinedSquadRoster'] = quarantinedOps;
    }
    if (validOps.length >= 5) {
      raw.squadRoster = validOps;
    } else {
      // Per-item quarantine: merge valid operators with default roster for any missing operators
      const defaultRoster = createDefaultCoreRoster();
      const existingIds = new Set(validOps.map((o) => o.id));
      const mergedRoster = [...validOps];
      for (const defOp of defaultRoster) {
        if (!existingIds.has(defOp.id)) {
          mergedRoster.push(defOp);
        }
      }
      raw.squadRoster = mergedRoster;
    }
  }

  // Quarantine invalid playerCustomization
  if (raw.playerCustomization !== undefined) {
    const parsedCustom = OperatorCustomizationSchema.safeParse(raw.playerCustomization);
    if (!parsedCustom.success) {
      unknownArchive['quarantinedPlayerCustomization'] = raw.playerCustomization;
      raw.playerCustomization = {
        camoId: 'obsidian_ops',
        helmetId: 'standard_ops',
        patchId: 'task_force_zero',
      };
    }
  }

  // Cap creditedOperationRunIds to 100 entries
  if (Array.isArray(raw.creditedOperationRunIds)) {
    raw.creditedOperationRunIds = raw.creditedOperationRunIds
      .filter((id) => typeof id === 'string')
      .slice(-100);
  }

  const archiveKeys = Object.keys(unknownArchive);
  if (archiveKeys.length > 64) {
    const trimmedArchive: Record<string, unknown> = {};
    for (const key of archiveKeys.slice(0, 64)) {
      trimmedArchive[key] = unknownArchive[key];
    }
    raw.unknownArchiveFields = trimmedArchive;
  } else if (archiveKeys.length > 0) {
    raw.unknownArchiveFields = unknownArchive;
  }

  return { sanitized: raw, hasFatalCorruption: false };
}

export function migrateProgressionSave(raw: unknown): {
  save: ProgressionSave;
  recoveredFromCorruption: boolean;
} {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      save: createDefaultProgressionSave(),
      recoveredFromCorruption: raw !== null && raw !== undefined,
    };
  }

  const { sanitized, hasFatalCorruption } = sanitizeAndQuarantine(raw as Record<string, unknown>);
  if (hasFatalCorruption) {
    return {
      save: createDefaultProgressionSave(),
      recoveredFromCorruption: true,
    };
  }

  const parsed = ProgressionSaveSchema.safeParse(sanitized);
  if (parsed.success) {
    return {
      save: backfillStage7Fields(parsed.data),
      recoveredFromCorruption: false,
    };
  }

  return {
    save: createDefaultProgressionSave(),
    recoveredFromCorruption: true,
  };
}
