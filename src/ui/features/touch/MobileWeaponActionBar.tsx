import React from 'react';
import { X, Bomb, Flame, Rocket, Repeat, Layers } from 'lucide-react';
import { WEAPON_CATALOG } from '@/src/data/weapons';
import { uiStore } from '@/src/stores/uiStore';
import type { ComputedTouchControlRect } from '@/src/ui/features/hud/mobileHudLayoutEngine';
import type { HudSnapshot } from '@/src/schemas/events.schema';
import type { ExtendedInputAction } from '@/src/engine/input/InputManager';

export interface MobileWeaponActionBarProps {
  weaponBarRect: ComputedTouchControlRect;
  hud: HudSnapshot;
  tacticalOpen: boolean;
  setTacticalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  fireTapAction: (e: React.PointerEvent<any>, action: ExtendedInputAction) => void;
  handleRpgQuickEquip: (e: React.PointerEvent<any>) => void;
  onQueueWeaponSlot: (slot: number) => void;
  onCycleWeapon: (delta: -1 | 1) => void;
}

export const MobileWeaponActionBar: React.FC<MobileWeaponActionBarProps> = React.memo(
  function MobileWeaponActionBar({
    weaponBarRect,
    hud,
    tacticalOpen,
    setTacticalOpen,
    fireTapAction,
    handleRpgQuickEquip,
    onQueueWeaponSlot,
    onCycleWeapon,
  }) {
    return (
      <div
        data-testid="touch-weapon-bar"
        data-control-id="weapon_bar"
        className="pointer-events-none fixed flex flex-col items-center"
        style={{
          left: `${weaponBarRect.left}px`,
          top: `${weaponBarRect.top}px`,
          width: `${weaponBarRect.width}px`,
          height: `${weaponBarRect.height}px`,
          zIndex: weaponBarRect.zIndex,
        }}
      >
        {tacticalOpen && (
          <>
            <div
              data-testid="touch-tactical-drawer-backdrop"
              aria-hidden="true"
              className="fixed inset-0 z-24 pointer-events-auto bg-black/25"
              style={{ touchAction: 'none' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                setTacticalOpen(false);
              }}
            />
            <div
              data-testid="touch-tactical-drawer"
              style={{
                bottom: `${weaponBarRect.height + 8}px`,
                touchAction: 'none',
                zIndex: 25,
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              className="pointer-events-auto absolute left-[46%] md:left-1/2 -translate-x-1/2 bg-[#0B0E11]/95 border border-white/15 rounded-md p-2 flex flex-col gap-1.5 shadow-2xl w-[min(284px,calc(100vw-24px))] md:w-[344px] max-h-[calc(100dvh-134px)] overflow-y-auto"
            >
              <div className="flex items-center justify-between gap-2 border-b border-zinc-800 pb-1 shrink-0">
                <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                  Kit &amp; Ordnance
                </span>
                <button
                  type="button"
                  aria-label="Close Tactical Kit"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setTacticalOpen(false);
                  }}
                  className="min-w-[32px] min-h-[28px] flex items-center justify-center text-zinc-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex flex-nowrap overflow-x-auto gap-1 shrink-0 pb-0.5">
                <button
                  type="button"
                  data-testid="touch-btn-firemode"
                  aria-label="Cycle Fire Mode"
                  onPointerDown={(e) => fireTapAction(e, 'fireMode')}
                  className="touch-none touch-none-surface min-w-[44px] min-h-[38px] px-2.5 bg-[#141920] border border-zinc-700 rounded-sm font-mono text-[10px] font-bold uppercase text-zinc-200 shrink-0"
                >
                  {hud.fireMode}
                </button>

                {hud.ordnance && (
                  <>
                    <button
                      type="button"
                      data-testid="touch-btn-c4"
                      aria-label={hud.ordnance.c4Deployed > 0 ? 'Detonate C4' : 'Place C4'}
                      onPointerDown={(e) => {
                        fireTapAction(e, hud.ordnance && hud.ordnance.c4Deployed > 0 ? 'c4Detonate' : 'c4');
                        setTacticalOpen(false);
                      }}
                      className="touch-none touch-none-surface min-w-[44px] min-h-[38px] px-2.5 bg-[#141920] border border-amber-500/50 rounded-sm font-mono text-[10px] font-bold text-amber-300 whitespace-nowrap shrink-0"
                    >
                      {hud.ordnance.c4Deployed > 0 ? 'DET C4' : `C4 (${hud.ordnance.c4Inventory})`}
                    </button>
                    <button
                      type="button"
                      data-testid="touch-btn-strike"
                      aria-label="Call Bomb Strike"
                      onPointerDown={(e) => {
                        fireTapAction(e, 'bombStrike');
                        setTacticalOpen(false);
                      }}
                      className="touch-none touch-none-surface min-w-[44px] min-h-[38px] px-2.5 bg-[#141920] border border-cyan-500/50 rounded-sm font-mono text-[10px] font-bold text-cyan-300 flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Bomb className="w-3.5 h-3.5" />
                      <span>{hud.ordnance.selectedBombShort}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="touch-btn-cycle-bomb"
                      aria-label="Cycle Bomb Type"
                      onPointerDown={(e) => fireTapAction(e, 'cycleBomb')}
                      className="touch-none touch-none-surface min-w-[44px] min-h-[38px] px-2 bg-[#141920] border border-zinc-700 rounded-sm font-mono text-[10px] text-zinc-300 whitespace-nowrap shrink-0"
                    >
                      TYPE
                    </button>
                    {!hud.ordnance.nukeUsed &&
                      (hud.ordnance.sandboxAuthorized ||
                        hud.ordnance.requisitionPoints >= hud.ordnance.nukeCost) && (
                        <button
                          type="button"
                          data-testid="touch-btn-nuke"
                          aria-label="Request Strategic Strike"
                          onPointerDown={(e) => {
                            fireTapAction(e, 'strategicNuke');
                            setTacticalOpen(false);
                          }}
                          className="touch-none touch-none-surface min-w-[44px] min-h-[38px] px-2.5 bg-red-950/90 border border-red-500 rounded-sm font-mono text-[10px] font-bold text-red-200 whitespace-nowrap shrink-0"
                        >
                          TRIDENT
                        </button>
                      )}
                  </>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1">
                {WEAPON_CATALOG.map((w) => {
                  const active = w.id === hud.weaponId;
                  return (
                    <button
                      key={w.id}
                      type="button"
                      data-testid={`touch-slot-${w.slot}`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onQueueWeaponSlot(w.slot);
                        setTacticalOpen(false);
                      }}
                      className={`touch-none touch-none-surface min-h-[34px] px-1.5 rounded-sm border font-mono text-[9px] font-bold uppercase truncate ${
                        active
                          ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                          : 'bg-[#141920] border-zinc-800 text-zinc-300'
                      }`}
                    >
                      {w.slot}. {w.shortName}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        <div className="pointer-events-none flex items-center justify-center gap-1 w-full h-full">
          {hud.ordnance && hud.ordnance.c4Deployed > 0 && (
            <button
              type="button"
              data-testid="touch-btn-c4-detonate"
              aria-label="Detonate Planted C4"
              style={{ height: `${weaponBarRect.height}px`, touchAction: 'none' }}
              onPointerDown={(e) => fireTapAction(e, 'c4Detonate')}
              className="pointer-events-auto touch-none touch-none-surface min-w-[44px] min-h-[44px] px-2 bg-red-950/85 border border-red-400 rounded-full font-mono text-[10px] font-bold text-red-200 flex items-center justify-center"
            >
              DET
            </button>
          )}

          {hud.grenades > 0 && (
            <button
              type="button"
              data-testid="touch-btn-grenade"
              aria-label="Throw Frag Grenade"
              onPointerDown={(e) => fireTapAction(e, 'grenade')}
              style={{
                height: `${weaponBarRect.height}px`,
                minWidth: `${weaponBarRect.height}px`,
                touchAction: 'none',
              }}
              className="pointer-events-auto touch-none touch-none-surface min-w-[44px] min-h-[44px] px-2 bg-[#0B0E11]/80 border border-amber-400/50 rounded-full font-mono text-[10px] font-bold text-amber-300 flex items-center justify-center gap-1"
            >
              <Flame className="w-3.5 h-3.5" />
              <span className="tabular-nums">{hud.grenades}</span>
            </button>
          )}

          {/* Dedicated 1-Tap RPG / Bazooka Quick-Equip Button (FND-19) */}
          <button
            type="button"
            data-testid="touch-btn-rpg"
            aria-label="Quick Equip RPG-7V Bazooka"
            aria-pressed={hud.rpgEquipped}
            onPointerDown={handleRpgQuickEquip}
            style={{
              height: `${weaponBarRect.height}px`,
              touchAction: 'none',
            }}
            className={`pointer-events-auto touch-none touch-none-surface min-w-[54px] min-h-[44px] px-2.5 rounded-full border font-mono text-[10px] font-bold uppercase flex items-center justify-center gap-1 transition-colors ${
              hud.rpgEquipped
                ? 'bg-amber-500/40 border-amber-300 text-amber-100 ring-2 ring-amber-400/40'
                : hud.rpgAvailable
                  ? 'bg-[#0B0E11]/85 border-amber-500/70 text-amber-300'
                  : 'bg-[#0B0E11]/65 border-zinc-700 text-zinc-500'
            }`}
          >
            <Rocket className="w-3.5 h-3.5 shrink-0" />
            <span className="tabular-nums">
              {hud.rpgAvailable ? `${hud.rpgAmmoInMag}/${hud.rpgReserveAmmo}` : '0/0'}
            </span>
          </button>

          <button
            type="button"
            data-testid="touch-btn-weapon-switch"
            aria-label="Switch Weapon"
            onPointerDown={(e) => {
              e.stopPropagation();
              onCycleWeapon(1);
            }}
            style={{ height: `${weaponBarRect.height}px`, touchAction: 'none' }}
            className="pointer-events-auto touch-none touch-none-surface min-w-[74px] min-h-[44px] px-2 bg-[#0B0E11]/80 border border-white/20 rounded-full font-mono text-[9.5px] font-bold uppercase text-zinc-100 flex items-center justify-center gap-1"
          >
            <Repeat className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="truncate max-w-[72px]">{hud.weaponName}</span>
          </button>

          <button
            type="button"
            data-testid="touch-btn-tactical-drawer"
            aria-label="Toggle Tactical Kit"
            aria-expanded={tacticalOpen}
            onPointerDown={(e) => {
              e.stopPropagation();
              setTacticalOpen((v) => {
                const next = !v;
                if (next) {
                  uiStore.getState().setTacticalOverviewOpen(false);
                }
                return next;
              });
            }}
            style={{
              width: `${weaponBarRect.height}px`,
              height: `${weaponBarRect.height}px`,
              touchAction: 'none',
            }}
            className={`pointer-events-auto touch-none touch-none-surface min-w-[44px] min-h-[44px] rounded-full border flex items-center justify-center ${
              tacticalOpen
                ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                : 'bg-[#0B0E11]/80 border-white/20 text-zinc-300'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }
);
