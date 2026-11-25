import React from 'react';
import {
  Bomb,
  Heart,
  Radio,
  RefreshCw,
  Rocket,
  Shield,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { InputManager } from '@/src/engine/input/InputManager';
import { HudSnapshot, VEHICLE_CAMERA_MODE_LABELS } from '@/src/schemas/events.schema';
import { useGameSessionStore } from '@/src/stores/gameSessionStore';
import { useMissionSelectionStore } from '@/src/stores/missionSelectionStore';
import { useUIStore } from '@/src/stores/uiStore';
import { WeaponSilhouette } from '@/src/ui/features/armory/WeaponSilhouette';


export type BottomCenterPromptSelection =
  | { kind: 'critical_hint'; hint: NonNullable<HudSnapshot['activeTacticalHint']> }
  | { kind: 'interact'; text: string; showInlineFieldSwap: boolean }
  | { kind: 'vault'; text: string; showInlineFieldSwap: boolean }
  | { kind: 'field_swap' }
  | { kind: 'tactical_hint'; hint: NonNullable<HudSnapshot['activeTacticalHint']> }
  | { kind: 'none' };

/**
 * Pure single-slot priority arbitrator for the bottom-center HUD prompt rail.
 * Guarantees at most ONE prompt banner renders at a time (zero vertical overlap).
 * Priority: Critical Survival > Primary [E] Interact / Vault > Field Armory Swap > Tactical/Onboarding Hint.
 */
export function resolveBottomCenterPromptSlot(input: {
  downedActive: boolean;
  fieldSwapOpen: boolean;
  compactHud: boolean;
  inVehicle: boolean;
  canVault: boolean;
  interactPrompt: string | null;
  nearSupplySwapStation: boolean;
  canOpenFieldSwap: boolean;
  activeTacticalHint: HudSnapshot['activeTacticalHint'];
}): BottomCenterPromptSelection {
  if (input.downedActive || input.fieldSwapOpen) {
    return { kind: 'none' };
  }
  if (input.activeTacticalHint?.priority === 'critical') {
    return { kind: 'critical_hint', hint: input.activeTacticalHint };
  }
  const swapEligible = input.nearSupplySwapStation && !input.inVehicle && input.canOpenFieldSwap;
  if (!input.compactHud && input.interactPrompt) {
    return { kind: 'interact', text: input.interactPrompt, showInlineFieldSwap: swapEligible };
  }
  if (!input.compactHud && !input.inVehicle && input.canVault) {
    return { kind: 'vault', text: '[SPACE] VAULT', showInlineFieldSwap: swapEligible };
  }
  if (swapEligible) {
    return { kind: 'field_swap' };
  }
  if (input.activeTacticalHint) {
    return { kind: 'tactical_hint', hint: input.activeTacticalHint };
  }
  return { kind: 'none' };
}

export const HudBottomPromptsAndRadio = React.memo(function HudBottomPromptsAndRadio({
  compactHud,
  downedActive,
  fieldSwapOpen = false,
  onOpenFieldSwap,
}: {
  compactHud: boolean;
  downedActive: boolean;
  fieldSwapOpen?: boolean;
  onOpenFieldSwap?: () => void;
}) {
  const {
    activeTacticalHint,
    liftStatus,
    interactPrompt,
    canVault,
    inVehicle,
    nearSupplySwapStation,
    activeRadioSubtitle,
    subtitleText,
  } = useGameSessionStore(
    useShallow((s) => ({
      activeTacticalHint: s.hud.activeTacticalHint,
      liftStatus: s.hud.liftStatus,
      interactPrompt: s.hud.interactPrompt,
      canVault: s.hud.canVault,
      inVehicle: s.hud.inVehicle,
      nearSupplySwapStation: Boolean(s.hud.nearSupplySwapStation),
      activeRadioSubtitle: s.hud.activeRadioSubtitle,
      subtitleText: s.hud.subtitleText,
    }))
  );
  const dismissTacticalHint = useMissionSelectionStore((s) => s.dismissTacticalHint);

  const slot = resolveBottomCenterPromptSlot({
    downedActive,
    fieldSwapOpen,
    compactHud,
    inVehicle,
    canVault,
    interactPrompt,
    nearSupplySwapStation,
    canOpenFieldSwap: Boolean(onOpenFieldSwap),
    activeTacticalHint,
  });

  const tacticalKitOpen = useUIStore((s) => s.tacticalKitOpen);
  const tacticalOverviewOpen = useUIStore((s) => s.tacticalOverviewOpen);

  const slotPositionClass = compactHud
    ? 'bottom-20'
    : 'bottom-36';

  return (
    <>
      {liftStatus && !downedActive && !fieldSwapOpen && (
        <div
          data-testid="hud-lift-status"
          className={`absolute left-1/2 -translate-x-1/2 bg-[#0B0E11]/92 border border-cyan-400/60 px-3 py-1 rounded-sm font-mono text-[10px] text-zinc-100 shadow-lg flex items-center gap-2 whitespace-nowrap ${
            compactHud ? 'bottom-32' : 'bottom-48'
          }`}
        >
          <span className="text-cyan-400 font-bold uppercase">{liftStatus.liftName}</span>
          <span className="text-zinc-500">·</span>
          <span className="text-amber-300">
            {liftStatus.state === 'traveling' || liftStatus.state === 'doors_closing'
              ? `${liftStatus.currentFloorLabel} → ${liftStatus.targetFloorLabel}`
              : liftStatus.currentFloorLabel}
          </span>
          <span className="text-zinc-500">·</span>
          <span className="text-zinc-300 tabular-nums">
            {liftStatus.occupantCount}/{liftStatus.maxOccupants}
          </span>
        </div>
      )}

      {(slot.kind === 'critical_hint' || slot.kind === 'tactical_hint') && (
        <div
          data-testid="hud-tier1-tactical-hint"
          className={`absolute left-1/2 -translate-x-1/2 z-20 pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-sm font-mono text-[10px] sm:text-xs shadow-lg border whitespace-nowrap ${slotPositionClass} ${
            slot.hint.priority === 'critical'
              ? 'bg-red-950/92 border-red-500/80 text-red-200'
              : slot.hint.priority === 'tactical'
                ? 'bg-[#0B0E11]/92 border-amber-400/80 text-amber-200'
                : 'bg-[#0B0E11]/90 border-cyan-400/75 text-cyan-200'
          }`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {slot.hint.actionKey && (
            <span className="px-1.5 py-0.5 bg-zinc-950 border border-white/25 text-amber-300 font-bold rounded-xs text-[9px] sm:text-[10px]">
              [{slot.hint.actionKey}]
            </span>
          )}
          <span className="tracking-wide">{slot.hint.text}</span>
          {slot.hint.dismissible && (
            <button
              type="button"
              data-testid="dismiss-tactical-hint"
              onClick={(e) => {
                e.stopPropagation();
                dismissTacticalHint(slot.hint.id);
              }}
              className="ml-1 px-1.5 py-0.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[9px] uppercase rounded-xs cursor-pointer"
            >
              OK
            </button>
          )}
        </div>
      )}

      {(slot.kind === 'interact' || slot.kind === 'vault') && (
        <div
          data-testid={slot.kind === 'interact' ? 'hud-interact-prompt' : 'hud-vault-prompt'}
          className={`absolute ${slotPositionClass} left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5 bg-[#0B0E11]/92 px-4 py-1.5 rounded-sm font-mono text-xs tracking-wider shadow-lg whitespace-nowrap ${
            slot.kind === 'interact'
              ? 'border border-amber-500 text-amber-400'
              : 'border border-cyan-400/80 text-cyan-300'
          } ${slot.showInlineFieldSwap ? 'pointer-events-auto' : 'pointer-events-none'}`}
          onMouseDown={(e) => {
            if (slot.showInlineFieldSwap) e.stopPropagation();
          }}
          onPointerDown={(e) => {
            if (slot.showInlineFieldSwap) e.stopPropagation();
          }}
        >
          <span>{slot.text}</span>
          {slot.showInlineFieldSwap && onOpenFieldSwap && (
            <>
              <span className="text-zinc-600">|</span>
              <button
                type="button"
                data-testid="hud-field-swap-trigger"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenFieldSwap();
                }}
                className="px-2 py-0.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/60 rounded-xs text-[10px] text-amber-200 flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3 shrink-0" />
                <span>[H] ARMORY SWAP</span>
              </button>
            </>
          )}
        </div>
      )}

      {slot.kind === 'field_swap' && onOpenFieldSwap && (
        <div
          className={`absolute left-1/2 -translate-x-1/2 z-20 pointer-events-auto ${slotPositionClass}`}
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            data-testid="hud-field-swap-trigger"
            onClick={onOpenFieldSwap}
            className="min-h-[38px] px-3.5 py-1.5 bg-[#0B0E11]/92 hover:bg-[#141920] border border-amber-400/75 rounded-sm font-mono text-[11px] text-amber-300 flex items-center gap-2 whitespace-nowrap shadow-lg cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>{compactHud ? 'FIELD ARMORY SWAP' : '[H] FIELD ARMORY SWAP (60 REQ OR 60% AMMO)'}</span>
          </button>
        </div>
      )}

      {!(compactHud && (tacticalKitOpen || tacticalOverviewOpen)) &&
        (activeRadioSubtitle ? (
          <div
            data-testid="hud-squad-radio-subtitle"
            className={`absolute -translate-x-1/2 bg-[#0B0E11]/92 border-l-2 border-y border-r rounded-xs text-zinc-100 shadow-lg ${
              activeRadioSubtitle.priority === 'CRITICAL'
                ? 'border-l-red-500 border-red-500/40'
                : activeRadioSubtitle.priority === 'TACTICAL'
                  ? 'border-l-amber-400 border-zinc-700'
                  : 'border-l-cyan-400 border-zinc-800'
            } ${
              compactHud
                ? 'left-[43%] min-[780px]:left-1/2 bottom-[66px] w-[min(238px,38vw)] min-[780px]:w-[min(320px,46vw)] px-2 py-1 flex flex-col items-start gap-0.5 text-[9.5px]'
                : 'left-1/2 bottom-24 max-w-md sm:max-w-xl px-3 py-1.5 flex items-center gap-2 text-xs'
            }`}
          >
            <span className="inline-flex items-center gap-1.5 font-mono text-[9px] sm:text-[9.5px] uppercase font-bold text-amber-300 whitespace-nowrap shrink-0">
              <Radio
                className={`w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 ${
                  activeRadioSubtitle.priority === 'CRITICAL'
                    ? 'text-red-400'
                    : activeRadioSubtitle.priority === 'TACTICAL'
                      ? 'text-amber-400'
                      : 'text-cyan-400'
                }`}
              />
              [{activeRadioSubtitle.roleBadge}] {activeRadioSubtitle.callsign}
              {!compactHud && ':'}
            </span>
            <span className={`text-left leading-snug ${compactHud ? 'line-clamp-2 text-zinc-200' : ''}`}>
              {activeRadioSubtitle.text}
            </span>
          </div>
        ) : (
          subtitleText && (
            <div
              data-testid="hud-tier2-radio-subtitle"
              className={`absolute -translate-x-1/2 bg-[#0B0E11]/88 border border-zinc-800 px-2.5 py-1 rounded-sm flex items-center gap-1.5 text-[9.5px] sm:text-xs text-zinc-200 text-left ${
                compactHud
                  ? 'left-[43%] min-[780px]:left-1/2 bottom-[66px] max-w-[min(238px,38vw)] min-[780px]:max-w-[min(320px,46vw)]'
                  : 'left-1/2 bottom-24 max-w-md sm:max-w-xl text-center'
              }`}
            >
              <Radio className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className={compactHud ? 'line-clamp-2' : ''}>{subtitleText}</span>
            </div>
          )
        ))}
    </>
  );
});

export const HudDesktopVitalsPanel = React.memo(function HudDesktopVitalsPanel() {
  const { armor, maxArmor, health, maxHealth, isRegenerating } = useGameSessionStore(
    useShallow((s) => ({
      armor: s.hud.armor,
      maxArmor: s.hud.maxArmor,
      health: s.hud.health,
      maxHealth: s.hud.maxHealth,
      isRegenerating: s.hud.isRegenerating,
    }))
  );
  const criticalHp = health > 0 && health / Math.max(1, maxHealth) < 0.35;

  return (
    <div className="absolute bottom-3 left-3 xl:bottom-4 xl:left-4 bg-[#0B0E11]/85 border border-zinc-800 px-3 py-2.5 xl:px-4 xl:py-3 rounded-sm min-w-[204px] xl:min-w-[230px]">
      <div className="flex items-center justify-between text-xs font-mono mb-1.5">
        <span className="flex items-center gap-1.5 text-cyan-400">
          <Shield className="w-3.5 h-3.5" /> ARMOR
        </span>
        <span className="tabular-nums text-zinc-200">
          {armor}/{maxArmor}
        </span>
      </div>
      <div className="h-1.5 bg-zinc-800 mb-2 overflow-hidden">
        <div
          className="h-full bg-cyan-400 transition-all duration-150"
          style={{ width: `${Math.round((armor / Math.max(1, maxArmor)) * 100)}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-xs font-mono mb-1.5">
        <span className="flex items-center gap-1.5 text-emerald-400">
          <Heart className="w-3.5 h-3.5" /> HEALTH
          {isRegenerating && (
            <span
              data-testid="hud-regen-badge"
              className="text-[9px] px-1 py-0.2 bg-emerald-500/20 border border-emerald-400/60 text-emerald-300 rounded-xs"
            >
              +REGEN
            </span>
          )}
        </span>
        <span className={`tabular-nums font-bold ${criticalHp ? 'text-red-400' : 'text-zinc-100'}`}>
          {health}/{maxHealth}
        </span>
      </div>
      <div className="h-2 bg-zinc-800 overflow-hidden">
        <div
          className={`h-full transition-all duration-150 ${criticalHp ? 'bg-red-500' : 'bg-emerald-400'}`}
          style={{ width: `${Math.round((health / Math.max(1, maxHealth)) * 100)}%` }}
        />
      </div>
    </div>
  );
});

export const HudDesktopWeaponAndOrdnancePanel = React.memo(function HudDesktopWeaponAndOrdnancePanel({
  inputManager,
}: {
  inputManager: InputManager | null;
}) {
  const {
    ordnance,
    inVehicle,
    vehicleCameraMode,
    vehicleName,
    vehicleGear,
    vehicleSpeedKmh,
    vehicleHealth,
    vehicleTurretAmmo,
    vehicleMaxTurretAmmo,
    fireMode,
    weaponName,
    weaponId,
    ammoInMag,
    reserveAmmo,
    isReloading,
    reloadProgress,
    grenades,
    rpgEquipped,
    rpgAmmoInMag,
    rpgReserveAmmo,
  } = useGameSessionStore(
    useShallow((s) => ({
      ordnance: s.hud.ordnance,
      inVehicle: s.hud.inVehicle,
      vehicleCameraMode: s.hud.vehicleCameraMode,
      vehicleName: s.hud.vehicleName,
      vehicleGear: s.hud.vehicleGear,
      vehicleSpeedKmh: s.hud.vehicleSpeedKmh,
      vehicleHealth: s.hud.vehicleHealth,
      vehicleTurretAmmo: s.hud.vehicleTurretAmmo,
      vehicleMaxTurretAmmo: s.hud.vehicleMaxTurretAmmo,
      fireMode: s.hud.fireMode,
      weaponName: s.hud.weaponName,
      weaponId: s.hud.weaponId,
      ammoInMag: s.hud.ammoInMag,
      reserveAmmo: s.hud.reserveAmmo,
      isReloading: s.hud.isReloading,
      reloadProgress: s.hud.reloadProgress,
      grenades: s.hud.grenades,
      rpgEquipped: s.hud.rpgEquipped,
      rpgAmmoInMag: s.hud.rpgAmmoInMag,
      rpgReserveAmmo: s.hud.rpgReserveAmmo,
    }))
  );

  return (
    <div className="absolute bottom-3 right-3 xl:bottom-4 xl:right-4 flex items-end gap-3">
      {ordnance && (
        <div className="hidden xl:flex items-center gap-2 bg-[#0B0E11]/85 border border-zinc-800 px-3 py-2 rounded-sm font-mono text-[10px] shrink-0">
          <div className="flex flex-col pr-2 border-r border-zinc-800">
            <span className="text-zinc-400">[C] C4 PACK</span>
            <span className={ordnance.c4Deployed > 0 ? 'text-amber-400 font-bold' : 'text-zinc-200'}>
              INV {ordnance.c4Inventory} · SET {ordnance.c4Deployed}/{ordnance.c4MaxDeployed}
            </span>
          </div>

          <div className="flex flex-col px-2 border-r border-zinc-800">
            <span className="text-zinc-400 flex items-center gap-1">
              <Bomb className="w-3 h-3 text-amber-400" />
              [V]/[SH+V] {ordnance.selectedBombShort}
            </span>
            <span className={ordnance.bombCooldownSec > 0 ? 'text-red-400' : 'text-cyan-300'}>
              {ordnance.bombCooldownSec > 0
                ? `CD ${ordnance.bombCooldownSec.toFixed(1)}s`
                : ordnance.sandboxAuthorized
                  ? 'SANDBOX READY'
                  : `${ordnance.selectedBombCost} REQ`}
            </span>
          </div>

          <div className="flex flex-col pl-1">
            <span className="text-zinc-400">[N] TRIDENT-X</span>
            <span
              className={
                ordnance.nukeUsed
                  ? 'text-zinc-500'
                  : ordnance.sandboxAuthorized || ordnance.requisitionPoints >= ordnance.nukeCost
                    ? 'text-amber-400 font-bold'
                    : 'text-zinc-400'
              }
            >
              {ordnance.nukeUsed
                ? 'EXPENDED'
                : ordnance.sandboxAuthorized
                  ? 'SANDBOX READY'
                  : `${ordnance.nukeCost} REQ`}
            </span>
          </div>
        </div>
      )}

      <div className="bg-[#0B0E11]/85 border border-zinc-800 px-3 py-2.5 xl:px-4 xl:py-3 rounded-sm min-w-[228px] xl:min-w-[260px] flex flex-col items-end shrink-0">
        {inVehicle ? (
          <>
            <div className="font-mono text-[10px] uppercase tracking-widest text-emerald-400">
              CAM: {VEHICLE_CAMERA_MODE_LABELS[vehicleCameraMode]} [F]
            </div>
            <div className="font-display text-lg font-bold uppercase text-zinc-100 mt-0.5">
              {vehicleName}
            </div>
            <div className="flex items-baseline gap-3 mt-1 font-mono tabular-nums">
              <span
                className={`px-1.5 py-0.5 text-xs font-bold rounded-xs ${
                  vehicleGear === 'REVERSE'
                    ? 'bg-red-600/80 text-white'
                    : vehicleGear === 'BRAKING' || vehicleGear === 'NEUTRAL_HOLD'
                      ? 'bg-amber-500/80 text-zinc-950'
                      : 'bg-emerald-500/25 border border-emerald-400/60 text-emerald-300'
                }`}
              >
                {vehicleGear === 'REVERSE'
                  ? 'REV'
                  : vehicleGear === 'NEUTRAL_HOLD'
                    ? 'N'
                    : vehicleGear === 'BRAKING'
                      ? 'BRK'
                      : 'FWD'}
              </span>
              <span className="text-2xl font-bold text-amber-400 tabular-nums">{vehicleSpeedKmh} KM/H</span>
              <span
                className={`text-xs tabular-nums ${
                  vehicleHealth <= 35 ? 'text-red-400 font-semibold' : 'text-zinc-400'
                }`}
              >
                HULL {vehicleHealth}%
              </span>
              {vehicleMaxTurretAmmo > 0 && (
                <span
                  className={`text-xs tabular-nums ${
                    vehicleTurretAmmo <= 20 ? 'text-amber-300 font-semibold' : 'text-zinc-300'
                  }`}
                >
                  TURRET {vehicleTurretAmmo}/{vehicleMaxTurretAmmo}
                </span>
              )}
            </div>
            <div className="mt-1 font-mono text-[10px] text-zinc-400">
              [W/S] GAS/REV · [A/D] STEER · [SPACE] DRIFT · [E] SERVICE/EXIT
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3 w-full justify-between">
              <span className="font-mono text-[10px] uppercase tracking-widest px-1.5 py-0.5 bg-zinc-800 text-amber-400">
                {fireMode.toUpperCase()} [B]
              </span>
              <span className="font-display text-sm font-bold uppercase tracking-wider text-zinc-200">
                {weaponName}
              </span>
            </div>

            <div className="flex items-center justify-between w-full mt-1.5 gap-3 xl:gap-4">
              <WeaponSilhouette
                weaponId={weaponId}
                className="w-20 xl:w-28 h-7 xl:h-8 text-amber-400 drop-shadow-[0_0_6px_rgba(245,158,11,0.4)]"
              />
              <div className="text-right font-mono tabular-nums">
                <span className={`text-3xl font-bold ${ammoInMag === 0 ? 'text-red-400' : 'text-white'}`}>
                  {ammoInMag}
                </span>
                <span className="text-sm text-zinc-400 ml-1">/ {reserveAmmo}</span>
              </div>
            </div>

            {isReloading && (
              <div className="w-full mt-2">
                <div className="h-1 bg-zinc-800 overflow-hidden">
                  <div
                    className="h-full bg-amber-400"
                    style={{ width: `${Math.round(reloadProgress * 100)}%` }}
                  />
                </div>
                <div className="font-mono text-[10px] text-amber-400 text-right mt-0.5">RELOADING...</div>
              </div>
            )}

            <div className="flex items-center justify-between w-full gap-3 mt-1.5 font-mono text-[10px] text-zinc-400">
              <span>[1-9] WEAPONS · [G] FRAG x{grenades}</span>
              <button
                type="button"
                data-testid="desktop-btn-rpg"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  inputManager?.queueWeaponSlot(rpgEquipped ? 1 : 7);
                }}
                className={`pointer-events-auto px-2 py-0.5 rounded-xs border flex items-center gap-1 font-bold transition-colors ${
                  rpgEquipped
                    ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                    : 'bg-[#141920] border-amber-500/50 text-amber-300 hover:border-amber-400'
                }`}
              >
                <Rocket className="w-3 h-3" />
                <span>[7] RPG {rpgAmmoInMag}/{rpgReserveAmmo}</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
});
