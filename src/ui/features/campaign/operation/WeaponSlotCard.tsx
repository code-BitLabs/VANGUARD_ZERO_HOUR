import { Wrench } from 'lucide-react';
import { WEAPON_BY_ID } from '@/src/data/weapons';
import { WeaponId } from '@/src/schemas/weapon.schema';
import { WeaponSilhouette } from '@/src/ui/features/armory/WeaponSilhouette';
import { Button } from '@/src/ui/primitives/Button';
import { WeaponSlotKey } from './operationConfig';

interface WeaponSlotCardProps {
  slotKey: WeaponSlotKey;
  slotLabel: string;
  selectedWeaponId: WeaponId;
  candidates: readonly WeaponId[];
  attachmentNames: readonly string[];
  isCompactLandscape: boolean;
  onSelectWeapon: (weaponId: WeaponId) => void;
  onOpenWorkbench: (weaponId: WeaponId, slotLabel: string) => void;
  onUiClick: () => void;
}

export function WeaponSlotCard({
  slotKey,
  slotLabel,
  selectedWeaponId,
  candidates,
  attachmentNames,
  isCompactLandscape,
  onSelectWeapon,
  onOpenWorkbench,
  onUiClick,
}: WeaponSlotCardProps) {
  const weapon = WEAPON_BY_ID[selectedWeaponId];

  return (
    <div
      data-testid={`loadout-slot-${slotKey}`}
      className={
        isCompactLandscape
          ? 'bg-[#141920] border border-zinc-800 rounded-sm p-2.5 flex flex-col justify-between gap-1.5'
          : 'bg-[#141920] border border-zinc-800 rounded-sm p-3.5 flex flex-col justify-between gap-3'
      }
    >
      <div className="flex items-start justify-between gap-1.5">
        <div>
          <div className="font-mono text-[9px] uppercase tracking-wider text-zinc-400">
            {slotLabel}
          </div>
          <div className="font-display text-sm sm:text-base font-bold uppercase text-white mt-0.5">
            {weapon.name}
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid={`edit-build-${slotKey}`}
          onClick={() => {
            onUiClick();
            onOpenWorkbench(selectedWeaponId, slotLabel);
          }}
          className={
            isCompactLandscape
              ? 'min-h-[30px] sm:min-h-[32px] px-2 py-0.5 text-[9.5px] sm:text-[10px] shrink-0'
              : 'min-h-[44px] sm:min-h-[36px] shrink-0'
          }
        >
          <Wrench className="w-3 h-3 mr-1" />
          Edit Build
        </Button>
      </div>

      <div
        className={
          isCompactLandscape
            ? 'bg-[#0B0E11] border border-zinc-800/80 rounded-xs px-2 py-1 flex items-center justify-between gap-2'
            : 'bg-[#0B0E11] border border-zinc-800/80 rounded-xs px-3 py-2 flex items-center justify-between gap-3'
        }
      >
        <div
          className={
            isCompactLandscape
              ? 'w-16 h-7 flex items-center justify-center shrink-0'
              : 'w-24 h-10 flex items-center justify-center shrink-0'
          }
        >
          <WeaponSilhouette weaponId={selectedWeaponId} className="w-full h-full" />
        </div>
        <div className="flex-1 min-w-0 font-mono text-[9.5px] sm:text-[10px] text-zinc-400 tabular-nums space-y-0.5 text-right">
          <div>
            DMG <span className="text-zinc-200">{weapon.damage}</span> · MAG{' '}
            <span className="text-zinc-200">{weapon.magazineSize}</span>
          </div>
          <div className="truncate text-zinc-400 text-[9px]">
            {attachmentNames.length > 0
              ? `${attachmentNames.length} mod${attachmentNames.length > 1 ? 's' : ''}: ${attachmentNames.slice(0, 2).join(', ')}${attachmentNames.length > 2 ? '…' : ''}`
              : 'Factory iron build'}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1" role="group" aria-label={`Select ${slotLabel} weapon`}>
        {candidates.map((candId) => {
          const cand = WEAPON_BY_ID[candId];
          const isSelected = candId === selectedWeaponId;
          return (
            <button
              key={candId}
              type="button"
              aria-pressed={isSelected}
              data-testid={`select-${slotKey}-${candId}`}
              onClick={() => {
                onUiClick();
                onSelectWeapon(candId);
              }}
              className={
                isCompactLandscape
                  ? `min-h-[30px] px-2 py-0.5 rounded-xs border font-mono text-[9.5px] uppercase transition-colors motion-reduce:transition-none cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500/15 border-amber-400 text-amber-200 font-bold'
                        : 'bg-[#0B0E11] border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                    }`
                  : `min-h-[44px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xs border font-mono text-[10.5px] uppercase transition-colors motion-reduce:transition-none cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500/15 border-amber-400 text-amber-200 font-bold'
                        : 'bg-[#0B0E11] border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
                    }`
              }
            >
              {cand.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}
