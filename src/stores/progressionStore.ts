import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { ReplayModifierId } from '@/src/data/challenges';
import {
  CampaignProgressionService,
  EXPEDITE_RECOVERY_REQ_COST,
} from '@/src/campaign/CampaignProgressionService';
import { ArmoryService, UPGRADE_COSTS } from '@/src/campaign/ArmoryService';
import { LoadoutValidationService } from '@/src/campaign/LoadoutValidationService';
import { CampaignEventDraft } from '@/src/campaign/CampaignEventLedger';
import {
  AttachmentSlot,
  EquippedWeaponAttachments,
  MissionLoadoutConfig,
  NamedLoadoutPreset,
  OperatorCustomization,
  SavedWeaponBuild,
  SquadOperatorMissionReport,
  MissionResultPayload,
  MissionProgressionOutcome,
} from '@/src/schemas/campaign.schema';
import { ProgressionSave } from '@/src/schemas/save.schema';
import { WeaponId, WeaponUpgradeKey } from '@/src/schemas/weapon.schema';
import { SaveManager } from '@/src/storage/SaveManager';

export { UPGRADE_COSTS, EXPEDITE_RECOVERY_REQ_COST };
export type {
  SquadOperatorMissionReport,
  MissionResultPayload,
  MissionProgressionOutcome,
};

export interface ProgressionStoreState {
  save: ProgressionSave;
  recoveredFromCorruption: boolean;
  recordMissionResult: (result: MissionResultPayload) => MissionProgressionOutcome;
  commitStagedCampaignRebase: (missionId: number, drafts: CampaignEventDraft[]) => number;
  upgradeWeapon: (weaponId: WeaponId, key: WeaponUpgradeKey) => boolean;
  spendRequisition: (amount: number) => boolean;
  getUpgradeLevel: (weaponId: WeaponId, key: WeaponUpgradeKey) => number;
  toggleModifier: (modifierId: ReplayModifierId) => void;
  clearModifiers: () => void;
  updateMissionLoadout: (config: Partial<MissionLoadoutConfig>) => void;
  applyLoadoutPreset: (presetId: string) => boolean;
  saveCustomLoadoutPreset: (name: string, config: MissionLoadoutConfig) => NamedLoadoutPreset;
  deleteCustomLoadoutPreset: (presetId: string) => boolean;
  unlockAttachment: (weaponId: WeaponId, attachmentId: string) => { ok: boolean; reason?: string };
  equipAttachment: (weaponId: WeaponId, slot: AttachmentSlot, attachmentId: string | null) => boolean;
  applyWeaponAttachmentsBulk: (weaponId: WeaponId, equipped: EquippedWeaponAttachments) => boolean;
  saveNamedWeaponBuild: (
    weaponId: WeaponId,
    name: string,
    attachments: EquippedWeaponAttachments
  ) => SavedWeaponBuild;
  deleteNamedWeaponBuild: (buildId: string) => boolean;
  unlockCosmetic: (kind: 'camo' | 'helmet' | 'patch', id: string) => boolean;
  setOperatorCustomization: (operatorId: string, customization: Partial<OperatorCustomization>) => void;
  setPlayerCustomization: (customization: Partial<OperatorCustomization>) => void;
  expediteOperatorRecovery: (operatorId: string) => boolean;
  toggleIronmanSquad: () => void;
  resetAllProgress: () => void;
}

const loaded = SaveManager.loadProgression();

export const progressionStore = createStore<ProgressionStoreState>()(
  subscribeWithSelector((set, get) => ({
    save: loaded.save,
    recoveredFromCorruption: loaded.recoveredFromCorruption,

    getUpgradeLevel: (weaponId, key) => {
      return get().save.weaponUpgrades[weaponId]?.[key] ?? 0;
    },

    toggleModifier: (modifierId) => {
      const nextSave = CampaignProgressionService.toggleReplayModifier(get().save, modifierId);
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
    },

    clearModifiers: () => {
      const current = get().save;
      if ((current.activeModifiers ?? []).length === 0) return;
      const nextSave = CampaignProgressionService.clearReplayModifiers(current);
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
    },

    spendRequisition: (amount) => {
      const { nextSave, ok } = ArmoryService.spendRequisitionFromSave(get().save, amount);
      if (!ok) return false;
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return true;
    },

    upgradeWeapon: (weaponId, key) => {
      const { nextSave, ok } = ArmoryService.upgradeWeaponStat(get().save, weaponId, key);
      if (!ok) return false;
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return true;
    },

    recordMissionResult: (result) => {
      const current = get().save;
      const { nextSave, outcome, combatLog } = CampaignProgressionService.computeMissionResultOutcome(
        current,
        result
      );
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      void SaveManager.appendCombatLog(combatLog);
      return outcome;
    },

    commitStagedCampaignRebase: (missionId, drafts) => {
      const { nextSave, committedCount } = CampaignProgressionService.applyStagedCampaignRebase(
        get().save,
        missionId,
        drafts
      );
      if (committedCount === 0) return 0;
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return committedCount;
    },

    updateMissionLoadout: (partial) => {
      const nextSave = LoadoutValidationService.updateActiveMissionLoadout(get().save, partial);
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
    },

    applyLoadoutPreset: (presetId) => {
      const { nextSave, ok } = LoadoutValidationService.applyPresetToSave(get().save, presetId);
      if (!ok) return false;
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return true;
    },

    saveCustomLoadoutPreset: (name, config) => {
      const { nextSave, preset } = LoadoutValidationService.createCustomLoadoutPreset(
        get().save,
        name,
        config
      );
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return preset;
    },

    deleteCustomLoadoutPreset: (presetId) => {
      const { nextSave, ok } = LoadoutValidationService.deleteCustomLoadoutPresetById(
        get().save,
        presetId
      );
      if (!ok) return false;
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return true;
    },

    unlockAttachment: (weaponId, attachmentId) => {
      const { nextSave, result } = ArmoryService.unlockWeaponAttachment(
        get().save,
        weaponId,
        attachmentId
      );
      if (result.ok && nextSave !== get().save) {
        set({ save: nextSave });
        SaveManager.saveProgression(nextSave);
      }
      return result;
    },

    equipAttachment: (weaponId, slot, attachmentId) => {
      const { nextSave, ok } = ArmoryService.equipWeaponAttachment(
        get().save,
        weaponId,
        slot,
        attachmentId
      );
      if (!ok) return false;
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return true;
    },

    applyWeaponAttachmentsBulk: (weaponId, equipped) => {
      const { nextSave, ok } = ArmoryService.applyWeaponAttachmentsBulkInSave(
        get().save,
        weaponId,
        equipped
      );
      if (!ok) return false;
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return true;
    },

    saveNamedWeaponBuild: (weaponId, name, attachments) => {
      const { nextSave, build } = ArmoryService.createNamedWeaponBuild(
        get().save,
        weaponId,
        name,
        attachments
      );
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return build;
    },

    deleteNamedWeaponBuild: (buildId) => {
      const { nextSave, ok } = ArmoryService.removeNamedWeaponBuild(get().save, buildId);
      if (!ok) return false;
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return true;
    },

    unlockCosmetic: (kind, id) => {
      const { nextSave, ok } = ArmoryService.unlockCosmeticItem(get().save, kind, id);
      if (!ok) return false;
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return true;
    },

    setOperatorCustomization: (operatorId, customization) => {
      const nextSave = LoadoutValidationService.updateOperatorCustomization(
        get().save,
        operatorId,
        customization
      );
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
    },

    setPlayerCustomization: (customization) => {
      const nextSave = LoadoutValidationService.updatePlayerCustomization(get().save, customization);
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
    },

    expediteOperatorRecovery: (operatorId) => {
      const { nextSave, ok } = CampaignProgressionService.expediteOperatorRecoveryInSave(
        get().save,
        operatorId
      );
      if (!ok) return false;
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
      return true;
    },

    toggleIronmanSquad: () => {
      const nextSave = CampaignProgressionService.toggleIronmanMode(get().save);
      set({ save: nextSave });
      SaveManager.saveProgression(nextSave);
    },

    resetAllProgress: () => {
      const fresh = SaveManager.resetProgression();
      set({ save: fresh, recoveredFromCorruption: false });
    },
  }))
);

export function useProgressionStore<T>(selector: (state: ProgressionStoreState) => T): T {
  return useStore(progressionStore, selector);
}
