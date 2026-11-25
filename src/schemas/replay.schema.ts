import { z } from 'zod';
import { DifficultySchema } from './common.schema';
import { DeploymentModeSchema } from './campaign.schema';

export const CompactInputFrameSchema = z.object({
  tick: z.number().int().nonnegative(),
  forward: z.number(),
  right: z.number(),
  yawDelta: z.number(),
  pitchDelta: z.number(),
  actionsMask: z.number().int().nonnegative(),
  queuedWeaponSlot: z.number().int().nullable().optional(),
});
export type CompactInputFrame = z.infer<typeof CompactInputFrameSchema>;

export const ReplayLogSchema = z.object({
  seed: z.number().optional(),
  difficulty: DifficultySchema.optional(),
  deploymentMode: DeploymentModeSchema.optional(),
  frames: z.array(CompactInputFrameSchema).default([]),
});
export type ReplayLog = z.infer<typeof ReplayLogSchema>;
