import { useCallback, useMemo } from 'react';
import { AttachmentFlyweight } from '@/src/data/attachments';
import {
  BuildValidationReport,
  DEFAULT_EQUIPPED_ATTACHMENTS,
  ResolvedWeaponProfile,
  resolveWeaponConfig,
  validateWeaponBuild,
} from '@/src/campaign/AttachmentCompositionEngine';
import {
  WeaponBuildComparison,
  compareWeaponBuilds,
} from '@/src/campaign/WeaponBalanceTelemetry';
import { AttachmentSlot, EquippedWeaponAttachments } from '@/src/schemas/campaign.schema';
import { WeaponUpgradeState } from '@/src/schemas/save.schema';
import { WeaponConfig } from '@/src/schemas/weapon.schema';

export const ATTACHMENT_SLOT_IDS: readonly AttachmentSlot[] = [
  'optic',
  'muzzle',
  'barrel',
  'underbarrel',
  'magazine',
];

export interface AttachmentUnlockContext {
  unlockedAttachments: readonly string[];
  requisitionPoints: number;
  masteryKills: number;
}

export interface AttachmentAccess {
  unlocked: boolean;
  masteryMet: boolean;
  reqMet: boolean;
  canUnlock: boolean;
}

export interface FormattedAttachmentDelta {
  label: string;
  tone: 'good' | 'bad' | 'neutral';
}

export interface AttachmentBuildModelParams {
  weapon: WeaponConfig;
  upgrades?: Partial<WeaponUpgradeState>;
  baselineAttachments?: Partial<EquippedWeaponAttachments>;
  configuredAttachments: Partial<EquippedWeaponAttachments>;
  unlock: AttachmentUnlockContext;
}

export interface AttachmentBuildModel {
  baselineProfile: ResolvedWeaponProfile;
  configuredProfile: ResolvedWeaponProfile;
  comparison: WeaponBuildComparison;
  validation: BuildValidationReport;
  appliedAttachmentCount: number;
  isUnlocked: (attachmentId: string) => boolean;
  getAccess: (
    attachment: Pick<AttachmentFlyweight, 'id' | 'reqCost' | 'minMasteryKills'>
  ) => AttachmentAccess;
}

export function withDefaultAttachments(
  attachments: Partial<EquippedWeaponAttachments> | undefined
): EquippedWeaponAttachments {
  return { ...DEFAULT_EQUIPPED_ATTACHMENTS, ...attachments };
}

export function areAttachmentLoadoutsEqual(
  a: EquippedWeaponAttachments,
  b: EquippedWeaponAttachments
): boolean {
  return ATTACHMENT_SLOT_IDS.every((slot) => a[slot] === b[slot]);
}

export function formatAttachmentDelta(
  delta: number,
  suffix = '',
  invertGood = false
): FormattedAttachmentDelta {
  if (Math.abs(delta) < 0.01) return { label: '—', tone: 'neutral' };
  const positive = delta > 0;
  const isGood = invertGood ? !positive : positive;
  const sign = positive ? '+' : '';
  return {
    label: `${sign}${Number.isInteger(delta) ? delta : delta.toFixed(2)}${suffix}`,
    tone: isGood ? 'good' : 'bad',
  };
}

/**
 * Shared presentation model for the campaign workbench drawer and the armory bench:
 * resolves equipped/staged ballistic profiles, stat deltas, build validation and
 * attachment unlock gating from one place.
 */
export function useAttachmentBuildModel({
  weapon,
  upgrades,
  baselineAttachments,
  configuredAttachments,
  unlock,
}: AttachmentBuildModelParams): AttachmentBuildModel {
  const baseline = baselineAttachments ?? DEFAULT_EQUIPPED_ATTACHMENTS;

  const baselineProfile = useMemo(
    () => resolveWeaponConfig(weapon, upgrades, baseline),
    [weapon, upgrades, baseline]
  );
  const configuredProfile = useMemo(
    () => resolveWeaponConfig(weapon, upgrades, configuredAttachments),
    [weapon, upgrades, configuredAttachments]
  );
  const comparison = useMemo(
    () => compareWeaponBuilds(baselineProfile, configuredProfile),
    [baselineProfile, configuredProfile]
  );
  const validation = useMemo(
    () => validateWeaponBuild(weapon, configuredAttachments),
    [weapon, configuredAttachments]
  );

  const isUnlocked = useCallback(
    (attachmentId: string) =>
      unlock.unlockedAttachments.includes(`${weapon.id}:${attachmentId}`) ||
      unlock.unlockedAttachments.includes(attachmentId),
    [unlock.unlockedAttachments, weapon.id]
  );

  const getAccess = useCallback(
    (attachment: Pick<AttachmentFlyweight, 'id' | 'reqCost' | 'minMasteryKills'>): AttachmentAccess => {
      const unlocked = isUnlocked(attachment.id);
      const masteryMet = unlock.masteryKills >= attachment.minMasteryKills;
      const reqMet = unlock.requisitionPoints >= attachment.reqCost;
      return { unlocked, masteryMet, reqMet, canUnlock: !unlocked && masteryMet && reqMet };
    },
    [isUnlocked, unlock.masteryKills, unlock.requisitionPoints]
  );

  return {
    baselineProfile,
    configuredProfile,
    comparison,
    validation,
    appliedAttachmentCount: configuredProfile.appliedAttachmentIds.length,
    isUnlocked,
    getAccess,
  };
}
