import { z } from 'zod';
import { WeaponSchema } from './weapon.schema';
import { EnemyArchetypeSchema, SquadRoleSchema } from './enemy.schema';
import { ObjectiveTypeSchema, DemolitionPolicySchema, AirUnitTypeSchema } from './mission.schema';
import { Vec3Schema } from './common.schema';

/**
 * Open branded identifier types allowing base IDs and dynamic content pack IDs.
 */
export type WeaponIdBrand = string & { readonly __brand: unique symbol };
export type EnemyTypeIdBrand = string & { readonly __brand: unique symbol };
export type MissionIdBrand = string & { readonly __brand: unique symbol };

export const OpenWeaponIdSchema = z.string().min(1).regex(/^[a-z0-9_-]+$/);
export const OpenEnemyTypeIdSchema = z.string().min(1).regex(/^[a-z0-9_-]+$/);
export const OpenMissionIdSchema = z.string().min(1).regex(/^[a-z0-9_-]+$/);

export const ContentPackMetadataSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  author: z.string().optional(),
  description: z.string().optional(),
  dependencies: z.array(z.string()).default([]),
});
export type ContentPackMetadata = z.infer<typeof ContentPackMetadataSchema>;

/**
 * Declarative Weapon Archetype Definition
 */
export const WeaponArchetypeDefinitionSchema = WeaponSchema.omit({ id: true }).extend({
  id: OpenWeaponIdSchema,
  tags: z.array(z.string()).default([]),
});
export type WeaponArchetypeDefinition = z.infer<typeof WeaponArchetypeDefinitionSchema>;

/**
 * Declarative Enemy Archetype Definition
 */
export const EnemyArchetypeDefinitionSchema = z.object({
  id: OpenEnemyTypeIdSchema,
  displayName: z.string().min(1),
  archetype: EnemyArchetypeSchema.or(z.string()),
  role: SquadRoleSchema,
  maxHealth: z.number().positive(),
  maxArmor: z.number().nonnegative(),
  moveSpeed: z.number().positive(),
  detectionRange: z.number().positive(),
  attackRange: z.number().positive(),
  fireRateSec: z.number().positive(),
  damagePerHit: z.number().positive(),
  accuracy: z.number().min(0.1).max(1),
  grenadeChance: z.number().min(0).max(1),
  canUseRockets: z.boolean().default(false),
  canSpawnDrones: z.boolean().default(false),
  xpReward: z.number().int().positive(),
  scoreReward: z.number().int().positive(),
  accentColor: z.string(),
  tags: z.array(z.string()).default([]),
});
export type EnemyArchetypeDefinition = z.infer<typeof EnemyArchetypeDefinitionSchema>;

/**
 * Declarative Mission Objective Definition
 */
export const MissionObjectiveDefinitionSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  type: ObjectiveTypeSchema.or(z.string()),
  targetCount: z.number().int().positive(),
  markerPos: Vec3Schema,
  targetAirUnitTypes: z.array(AirUnitTypeSchema).optional(),
  isOptional: z.boolean().default(false),
  stageIndex: z.number().int().min(1).default(1),
  stageTitle: z.string().default('STAGE 1 — PRIMARY OPERATION'),
  prerequisiteIds: z.array(z.string()).default([]),
  demolitionPolicy: DemolitionPolicySchema.default('any_destruction'),
  demolitionZoneRadius: z.number().positive().default(6.5),
  bonusScore: z.number().int().min(0).default(350),
  bypassScore: z.number().int().min(0).default(125),
});
export type MissionObjectiveDefinition = z.infer<typeof MissionObjectiveDefinitionSchema>;

/**
 * Declarative Mission Definition
 */
export const MissionDefinitionSchema = z.object({
  id: OpenMissionIdSchema,
  title: z.string().min(1),
  subtitle: z.string(),
  theater: z.string(),
  mapId: z.string(),
  briefing: z.array(z.string()),
  recommendedLoadout: z.array(OpenWeaponIdSchema).default([]),
  objectives: z.array(MissionObjectiveDefinitionSchema).min(1),
});
export type MissionDefinition = z.infer<typeof MissionDefinitionSchema>;

/**
 * Declarative Mission Pack Definition
 */
export const MissionPackDefinitionSchema = z.object({
  metadata: ContentPackMetadataSchema,
  missions: z.array(MissionDefinitionSchema).min(1),
});
export type MissionPackDefinition = z.infer<typeof MissionPackDefinitionSchema>;
