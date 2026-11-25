import { z } from 'zod';
import {
  CampaignLedgerSchema,
  EquippedWeaponAttachmentsSchema,
  MissionLoadoutConfigSchema,
  NamedLoadoutPresetSchema,
  OperatorCustomizationSchema,
  SavedWeaponBuildSchema,
  SquadOperatorRecordSchema,
} from './campaign.schema';
import { DifficultySchema, GradeSchema, ReplayModifierIdSchema, ReplayModifierId } from './common.schema';
import { WeaponIdSchema, WeaponUpgradeKeySchema } from './weapon.schema';

export const WeaponUpgradeStateSchema = z.record(WeaponUpgradeKeySchema, z.number().int().min(0).max(5));
export type WeaponUpgradeState = z.infer<typeof WeaponUpgradeStateSchema>;

export { ReplayModifierIdSchema };
export type { ReplayModifierId };

export const MissionRecordSchema = z.object({
  missionId: z.number().int().min(1).max(5),
  completed: z.boolean().default(false),
  bestScore: z.number().int().nonnegative().default(0),
  bestGrade: GradeSchema.optional(),
  fastestTimeSec: z.number().positive().optional(),
  bestHeadshots: z.number().int().nonnegative().default(0),
  bestAccuracyPct: z.number().int().min(0).max(100).default(0),
  optionalObjectivesCompleted: z.number().int().nonnegative().default(0),
  highestDifficulty: DifficultySchema.optional(),
});
export type MissionRecord = z.infer<typeof MissionRecordSchema>;

export const ProgressionSaveSchema = z.object({
  version: z.literal(2).default(2),
  schemaRevision: z.number().int().min(2).default(4),
  xp: z.number().int().nonnegative().default(0),
  requisitionPoints: z.number().int().nonnegative().default(500),
  totalKills: z.number().int().nonnegative().default(0),
  totalHeadshots: z.number().int().nonnegative().default(0),
  missionRecords: z.record(z.string(), MissionRecordSchema).default({}),
  weaponUpgrades: z.record(z.string(), WeaponUpgradeStateSchema).default({}),
  weaponMasteryKills: z.record(z.string(), z.number().int().nonnegative()).default({}),
  completedChallenges: z.array(z.string()).default([]),
  activeModifiers: z.array(ReplayModifierIdSchema).default([]),
  achievements: z.array(z.string()).default([]),
  selectedLoadout: z.array(WeaponIdSchema).min(1).default([
    'assault_rifle',
    'smg',
    'sniper_rifle',
    'shotgun',
    'lmg',
    'pistol',
    'rocket_launcher',
    'guided_missile',
    'grenade_launcher',
  ]),
  // Stage 7 persistent campaign & squad state (schemaRevision >= 4)
  campaignLedger: CampaignLedgerSchema.default({
    nextSequence: 1,
    events: [],
    timelineRevision: 1,
    shiftedDownstreamMissions: [],
  }),
  squadRoster: z.array(SquadOperatorRecordSchema).default([]),
  activeMissionLoadout: MissionLoadoutConfigSchema.default({
    primaryWeapon: 'assault_rifle',
    secondaryWeapon: 'pistol',
    heavyWeapon: 'rocket_launcher',
    tacticalEquipment: 'frag_pack',
    squadIds: ['vanguard_2', 'bulwark_3', 'lifeline_6'],
    initialFormation: 'WEDGE',
  }),
  loadoutPresets: z.array(NamedLoadoutPresetSchema).default([]),
  unlockedAttachments: z.array(z.string()).default([]),
  weaponAttachments: z.record(z.string(), EquippedWeaponAttachmentsSchema).default({}),
  savedWeaponBuilds: z.array(SavedWeaponBuildSchema).max(30).default([]),
  creditedOperationRunIds: z.array(z.string()).max(100).default([]),
  unlockedCosmetics: z
    .array(z.string())
    .default(['camo:obsidian_ops', 'helmet:standard_ops', 'patch:task_force_zero']),
  playerCustomization: OperatorCustomizationSchema.default({
    camoId: 'obsidian_ops',
    helmetId: 'standard_ops',
    patchId: 'task_force_zero',
  }),
  ironmanSquadEnabled: z.boolean().default(false),
  unknownArchiveFields: z
    .record(z.string(), z.unknown())
    .refine((obj) => !obj || Object.keys(obj).length <= 64, {
      message: 'unknownArchiveFields exceeds maximum of 64 entries',
    })
    .optional(),
  updatedAt: z.number().int().nonnegative().default(() => Date.now()),
});
export type ProgressionSave = z.infer<typeof ProgressionSaveSchema>;

export const CombatLogEntrySchema = z.object({
  id: z.string(),
  missionId: z.number().int().min(1).max(5),
  difficulty: DifficultySchema,
  victory: z.boolean(),
  score: z.number().int().nonnegative(),
  grade: GradeSchema,
  kills: z.number().int().nonnegative(),
  headshots: z.number().int().nonnegative(),
  durationSec: z.number().nonnegative(),
  accuracyPct: z.number().int().min(0).max(100).default(0),
  optionalCompleted: z.number().int().nonnegative().default(0),
  activeModifiers: z.array(ReplayModifierIdSchema).default([]),
  timestamp: z.number().int().nonnegative(),
});
export type CombatLogEntry = z.infer<typeof CombatLogEntrySchema>;

export const DEFAULT_PROGRESSION_SAVE: ProgressionSave = ProgressionSaveSchema.parse({});

