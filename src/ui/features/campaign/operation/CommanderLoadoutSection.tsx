import { Check, Crosshair } from 'lucide-react';
import { ATTACHMENT_BY_ID, TACTICAL_EQUIPMENT_CATALOG } from '@/src/data/attachments';
import { SoloMissionPreparationSummary } from '@/src/campaign/DeploymentConfigValidator';
import { DeploymentMode } from '@/src/schemas/campaign.schema';
import { WeaponId } from '@/src/schemas/weapon.schema';
import { useProgressionStore } from '@/src/stores/progressionStore';
import { CommanderPresetStrip } from './CommanderPresetStrip';
import {
  HEAVY_WEAPON_CANDIDATES,
  PRIMARY_WEAPON_CANDIDATES,
  SECONDARY_WEAPON_CANDIDATES,
  TACTICAL_EQUIPMENT_IDS,
} from './operationConfig';
import { WeaponSlotCard } from './WeaponSlotCard';

interface CommanderLoadoutSectionProps {
  deploymentMode: DeploymentMode;
  isCompactLandscape: boolean;
  missionRecommendationSummary: string | undefined;
  soloPreparation: SoloMissionPreparationSummary;
  onOpenWorkbench: (weaponId: WeaponId, slotLabel: string) => void;
  presetFeedback: string | null;
  onPresetFeedback: (message: string | null) => void;
  onUiClick: () => void;
}

export function CommanderLoadoutSection({
  deploymentMode,
  isCompactLandscape,
  missionRecommendationSummary,
  soloPreparation,
  onOpenWorkbench,
  presetFeedback,
  onPresetFeedback,
  onUiClick,
}: CommanderLoadoutSectionProps) {
  const loadout = useProgressionStore((s) => s.save.activeMissionLoadout);
  const weaponAttachments = useProgressionStore((s) => s.save.weaponAttachments);
  const updateMissionLoadout = useProgressionStore((s) => s.updateMissionLoadout);

  const getWeaponAttachmentNames = (weaponId: WeaponId): string[] => {
    const equipped = weaponAttachments?.[weaponId] ?? {};
    return Object.values(equipped)
      .filter((id): id is string => Boolean(id))
      .map((id) => ATTACHMENT_BY_ID[id]?.name ?? id);
  };

  return (
    <section
      data-testid="commander-loadout-section"
      aria-label="Commander Loadout"
      className={isCompactLandscape ? 'space-y-2' : 'space-y-3'}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
        <div className="flex items-center gap-2">
          <Crosshair className="w-4 h-4 text-amber-400 shrink-0" />
          <div>
            <h3 className="font-display text-sm sm:text-base font-bold uppercase text-white leading-tight">
              Commander Loadout
            </h3>
            <p className="font-mono text-[9.5px] sm:text-[10.5px] text-zinc-400">
              {deploymentMode === 'solo'
                ? `Recommended Solo kit: ${soloPreparation.recommendedPrimaryRole} — ${soloPreparation.tacticalBrief}`
                : missionRecommendationSummary ??
                  'Configure Primary, Secondary, Heavy, and Tactical Equipment.'}
            </p>
          </div>
        </div>

        {/* Non-blocking Role Kit Presets + custom preset lifecycle */}
        <CommanderPresetStrip
          deploymentMode={deploymentMode}
          isCompactLandscape={isCompactLandscape}
          onPresetFeedback={onPresetFeedback}
          onUiClick={onUiClick}
        />
      </div>

      {/* Solo has no fireteam section to host the shared feedback banner */}
      {deploymentMode === 'solo' && presetFeedback && (
        <div
          data-testid="loadout-preset-feedback"
          role="status"
          className="bg-cyan-500/10 border border-cyan-500/30 rounded-xs px-2.5 py-1.5 font-mono text-[10.5px] text-cyan-200"
        >
          {presetFeedback}
        </div>
      )}

      {/* 3 Weapon Slots */}
      <div
        className={
          isCompactLandscape
            ? 'grid grid-cols-1 sm:grid-cols-3 gap-2'
            : 'grid grid-cols-1 lg:grid-cols-3 gap-3'
        }
      >
        <WeaponSlotCard
          slotKey="primary"
          slotLabel="Primary Weapon"
          selectedWeaponId={loadout.primaryWeapon}
          candidates={PRIMARY_WEAPON_CANDIDATES}
          attachmentNames={getWeaponAttachmentNames(loadout.primaryWeapon)}
          isCompactLandscape={isCompactLandscape}
          onSelectWeapon={(weaponId) => updateMissionLoadout({ primaryWeapon: weaponId })}
          onOpenWorkbench={onOpenWorkbench}
          onUiClick={onUiClick}
        />
        <WeaponSlotCard
          slotKey="secondary"
          slotLabel="Secondary Weapon"
          selectedWeaponId={loadout.secondaryWeapon}
          candidates={SECONDARY_WEAPON_CANDIDATES}
          attachmentNames={getWeaponAttachmentNames(loadout.secondaryWeapon)}
          isCompactLandscape={isCompactLandscape}
          onSelectWeapon={(weaponId) => updateMissionLoadout({ secondaryWeapon: weaponId })}
          onOpenWorkbench={onOpenWorkbench}
          onUiClick={onUiClick}
        />
        <WeaponSlotCard
          slotKey="heavy"
          slotLabel="Heavy / Ordnance"
          selectedWeaponId={loadout.heavyWeapon}
          candidates={HEAVY_WEAPON_CANDIDATES}
          attachmentNames={getWeaponAttachmentNames(loadout.heavyWeapon)}
          isCompactLandscape={isCompactLandscape}
          onSelectWeapon={(weaponId) => updateMissionLoadout({ heavyWeapon: weaponId })}
          onOpenWorkbench={onOpenWorkbench}
          onUiClick={onUiClick}
        />
      </div>

      {/* 4th Slot: Tactical Equipment */}
      <div
        className={
          isCompactLandscape
            ? 'bg-[#141920] border border-zinc-800 rounded-sm p-2.5 space-y-1.5'
            : 'bg-[#141920] border border-zinc-800 rounded-sm p-3.5 space-y-2.5'
        }
      >
        <div className="flex items-center justify-between gap-2">
          <div className="font-mono text-[9.5px] uppercase tracking-wider text-zinc-400">
            Tactical Equipment
          </div>
          <div className="font-mono text-[10px] text-amber-300">
            {TACTICAL_EQUIPMENT_CATALOG[loadout.tacticalEquipment]?.name}
          </div>
        </div>

        <div
          className={
            isCompactLandscape
              ? 'grid grid-cols-2 sm:grid-cols-4 gap-1.5'
              : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2'
          }
          role="group"
          aria-label="Select tactical equipment"
        >
          {TACTICAL_EQUIPMENT_IDS.map((eqId) => {
            const eq = TACTICAL_EQUIPMENT_CATALOG[eqId];
            const isSelected = loadout.tacticalEquipment === eqId;
            return (
              <button
                key={eqId}
                type="button"
                data-testid={`tactical-equip-${eqId}`}
                aria-pressed={isSelected}
                onClick={() => {
                  onUiClick();
                  updateMissionLoadout({ tacticalEquipment: eqId });
                }}
                className={`min-h-[36px] sm:min-h-[40px] text-left p-1.5 sm:p-2 rounded-xs border transition-colors motion-reduce:transition-none cursor-pointer ${
                  isSelected
                    ? 'bg-amber-500/15 border-amber-400 text-white'
                    : 'bg-[#0B0E11] border-zinc-800 text-zinc-300 hover:border-zinc-600'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-display text-[11px] sm:text-xs font-bold uppercase">
                    {eq.shortName}
                  </span>
                  {isSelected && <Check className="w-3 h-3 text-amber-400" />}
                </div>
                <p className="text-[10px] text-zinc-400 mt-0.5 leading-tight line-clamp-1">
                  {eq.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
