import {
  ATTACHMENT_BY_ID,
  OPERATOR_CAMO_CATALOG,
  OPERATOR_HELMET_CATALOG,
  OPERATOR_PATCH_CATALOG,
} from '@/src/data/attachments';
import { WEAPON_BY_ID } from '@/src/data/weapons';
import { DEFAULT_EQUIPPED_ATTACHMENTS } from '@/src/campaign/AttachmentCompositionEngine';
import {
  AttachmentSlot,
  EquippedWeaponAttachments,
  SavedWeaponBuild,
} from '@/src/schemas/campaign.schema';
import { ProgressionSave } from '@/src/schemas/save.schema';
import { WeaponId, WeaponUpgradeKey } from '@/src/schemas/weapon.schema';

export const UPGRADE_COSTS = [100, 180, 280, 420, 600] as const;

let buildIdSeq = 0;

export class ArmoryService {
  public static spendRequisitionFromSave(
    current: ProgressionSave,
    amount: number,
    nowMs: number = Date.now()
  ): { nextSave: ProgressionSave; ok: boolean } {
    if (amount <= 0) return { nextSave: current, ok: true };
    if (current.requisitionPoints < amount) return { nextSave: current, ok: false };
    return {
      nextSave: {
        ...current,
        requisitionPoints: current.requisitionPoints - amount,
        updatedAt: nowMs,
      },
      ok: true,
    };
  }

  public static upgradeWeaponStat(
    current: ProgressionSave,
    weaponId: WeaponId,
    key: WeaponUpgradeKey,
    nowMs: number = Date.now()
  ): { nextSave: ProgressionSave; ok: boolean } {
    const curLevels = current.weaponUpgrades[weaponId] ?? {
      damage: 0,
      recoil: 0,
      capacity: 0,
      reload: 0,
    };
    const level = curLevels[key] ?? 0;
    if (level >= 5) return { nextSave: current, ok: false };
    const cost = UPGRADE_COSTS[level];
    if (current.requisitionPoints < cost) return { nextSave: current, ok: false };

    return {
      nextSave: {
        ...current,
        requisitionPoints: current.requisitionPoints - cost,
        weaponUpgrades: {
          ...current.weaponUpgrades,
          [weaponId]: {
            ...curLevels,
            [key]: level + 1,
          },
        },
        updatedAt: nowMs,
      },
      ok: true,
    };
  }

  public static unlockWeaponAttachment(
    current: ProgressionSave,
    weaponId: WeaponId,
    attachmentId: string,
    nowMs: number = Date.now()
  ): { nextSave: ProgressionSave; result: { ok: boolean; reason?: string } } {
    const att = ATTACHMENT_BY_ID[attachmentId];
    const weapon = WEAPON_BY_ID[weaponId];
    if (!att || !weapon) {
      return { nextSave: current, result: { ok: false, reason: 'Invalid weapon or attachment.' } };
    }
    if (!att.compatibleCategories.includes(weapon.category)) {
      return {
        nextSave: current,
        result: { ok: false, reason: 'Attachment is incompatible with this weapon class.' },
      };
    }
    const key = `${weaponId}:${attachmentId}`;
    if (current.unlockedAttachments.includes(key)) {
      return { nextSave: current, result: { ok: true } };
    }
    const masteryKills = current.weaponMasteryKills[weaponId] ?? 0;
    if (masteryKills < att.minMasteryKills) {
      return {
        nextSave: current,
        result: {
          ok: false,
          reason: `Requires ${att.minMasteryKills} kills with ${weapon.shortName} (${masteryKills}/${att.minMasteryKills}).`,
        },
      };
    }
    if (current.requisitionPoints < att.reqCost) {
      return { nextSave: current, result: { ok: false, reason: `Requires ${att.reqCost} REQ.` } };
    }
    return {
      nextSave: {
        ...current,
        requisitionPoints: current.requisitionPoints - att.reqCost,
        unlockedAttachments: [...current.unlockedAttachments, key],
        updatedAt: nowMs,
      },
      result: { ok: true },
    };
  }

  public static equipWeaponAttachment(
    current: ProgressionSave,
    weaponId: WeaponId,
    slot: AttachmentSlot,
    attachmentId: string | null,
    nowMs: number = Date.now()
  ): { nextSave: ProgressionSave; ok: boolean } {
    const weapon = WEAPON_BY_ID[weaponId];
    if (!weapon) return { nextSave: current, ok: false };
    if (attachmentId !== null) {
      const att = ATTACHMENT_BY_ID[attachmentId];
      if (!att || att.slot !== slot || !att.compatibleCategories.includes(weapon.category)) {
        return { nextSave: current, ok: false };
      }
      const key = `${weaponId}:${attachmentId}`;
      if (
        !current.unlockedAttachments.includes(key) &&
        !current.unlockedAttachments.includes(attachmentId)
      ) {
        return { nextSave: current, ok: false };
      }
    }
    const prevEquipped = current.weaponAttachments[weaponId] ?? { ...DEFAULT_EQUIPPED_ATTACHMENTS };
    return {
      nextSave: {
        ...current,
        weaponAttachments: {
          ...current.weaponAttachments,
          [weaponId]: {
            ...prevEquipped,
            [slot]: attachmentId,
          },
        },
        updatedAt: nowMs,
      },
      ok: true,
    };
  }

  public static applyWeaponAttachmentsBulkInSave(
    current: ProgressionSave,
    weaponId: WeaponId,
    equipped: EquippedWeaponAttachments,
    nowMs: number = Date.now()
  ): { nextSave: ProgressionSave; ok: boolean } {
    const weapon = WEAPON_BY_ID[weaponId];
    if (!weapon) return { nextSave: current, ok: false };
    const slots: AttachmentSlot[] = ['optic', 'muzzle', 'barrel', 'underbarrel', 'magazine'];
    for (const slot of slots) {
      const attId = equipped[slot];
      if (attId !== null) {
        const att = ATTACHMENT_BY_ID[attId];
        if (!att || att.slot !== slot || !att.compatibleCategories.includes(weapon.category)) {
          return { nextSave: current, ok: false };
        }
        const key = `${weaponId}:${attId}`;
        if (
          !current.unlockedAttachments.includes(key) &&
          !current.unlockedAttachments.includes(attId)
        ) {
          return { nextSave: current, ok: false };
        }
      }
    }
    return {
      nextSave: {
        ...current,
        weaponAttachments: {
          ...current.weaponAttachments,
          [weaponId]: { ...equipped },
        },
        updatedAt: nowMs,
      },
      ok: true,
    };
  }

  public static createNamedWeaponBuild(
    current: ProgressionSave,
    weaponId: WeaponId,
    name: string,
    attachments: EquippedWeaponAttachments,
    nowMs: number = Date.now(),
    buildId?: string
  ): { nextSave: ProgressionSave; build: SavedWeaponBuild } {
    const weapon = WEAPON_BY_ID[weaponId];
    const existing = current.savedWeaponBuilds ?? [];
    const cleanName =
      name.trim().slice(0, 32) || `${weapon?.shortName ?? weaponId} Build ${existing.length + 1}`;
    const build: SavedWeaponBuild = {
      id: buildId ?? `wb_${nowMs}_${++buildIdSeq}`,
      weaponId,
      name: cleanName,
      attachments: { ...attachments },
      createdAt: nowMs,
    };
    return {
      nextSave: {
        ...current,
        savedWeaponBuilds: [build, ...existing].slice(0, 24),
        updatedAt: nowMs,
      },
      build,
    };
  }

  public static removeNamedWeaponBuild(
    current: ProgressionSave,
    buildId: string,
    nowMs: number = Date.now()
  ): { nextSave: ProgressionSave; ok: boolean } {
    const existing = current.savedWeaponBuilds ?? [];
    if (!existing.some((b) => b.id === buildId)) {
      return { nextSave: current, ok: false };
    }
    return {
      nextSave: {
        ...current,
        savedWeaponBuilds: existing.filter((b) => b.id !== buildId),
        updatedAt: nowMs,
      },
      ok: true,
    };
  }

  public static unlockCosmeticItem(
    current: ProgressionSave,
    kind: 'camo' | 'helmet' | 'patch',
    id: string,
    nowMs: number = Date.now()
  ): { nextSave: ProgressionSave; ok: boolean } {
    const token = `${kind}:${id}`;
    if (current.unlockedCosmetics.includes(token)) {
      return { nextSave: current, ok: true };
    }
    const item =
      kind === 'camo'
        ? OPERATOR_CAMO_CATALOG.find((c) => c.id === id)
        : kind === 'helmet'
          ? OPERATOR_HELMET_CATALOG.find((c) => c.id === id)
          : OPERATOR_PATCH_CATALOG.find((c) => c.id === id);
    if (!item) return { nextSave: current, ok: false };
    if (current.requisitionPoints < item.reqCost) return { nextSave: current, ok: false };
    return {
      nextSave: {
        ...current,
        requisitionPoints: current.requisitionPoints - item.reqCost,
        unlockedCosmetics: [...current.unlockedCosmetics, token],
        updatedAt: nowMs,
      },
      ok: true,
    };
  }
}
