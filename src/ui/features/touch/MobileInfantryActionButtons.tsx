import React from 'react';
import { ArrowDown, ArrowUp, Crosshair, RefreshCw, Target } from 'lucide-react';
import type { ComputedTouchControlRect } from '@/src/ui/features/hud/mobileHudLayoutEngine';

/**
 * Infantry combat action buttons (FIRE / ADS / RELOAD / CROUCH / JUMP).
 * Multi-touch ownership, hold-action bookkeeping and virtual action dispatch remain in
 * MobileTouchControls; every press/release here is a prop callback.
 */
export interface MobileInfantryActionButtonsProps {
  controlProfile: string;
  fireLeftRect: ComputedTouchControlRect;
  fireRightRect: ComputedTouchControlRect;
  adsRect: ComputedTouchControlRect;
  reloadRect: ComputedTouchControlRect;
  crouchRect: ComputedTouchControlRect;
  jumpRect: ComputedTouchControlRect;
  leftFireTestId: string;
  isLeftFiring: boolean;
  isRightFiring: boolean;
  showAdsActive: boolean;
  isCrouchHeld: boolean;
  isJumpHeld: boolean;
  ammoInMag: number;
  isReloading: boolean;
  canVault: boolean;
  onFireLeftDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onFireRightDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onFireRightMove: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onFireUp: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onAdsDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onAdsUp: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onReloadDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onCrouchDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onCrouchUp: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onJumpDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onJumpUp: (e: React.PointerEvent<HTMLButtonElement>) => void;
}

export const MobileInfantryActionButtons: React.FC<MobileInfantryActionButtonsProps> = React.memo(
  function MobileInfantryActionButtons({
    controlProfile,
    fireLeftRect,
    fireRightRect,
    adsRect,
    reloadRect,
    crouchRect,
    jumpRect,
    leftFireTestId,
    isLeftFiring,
    isRightFiring,
    showAdsActive,
    isCrouchHeld,
    isJumpHeld,
    ammoInMag,
    isReloading,
    canVault,
    onFireLeftDown,
    onFireRightDown,
    onFireRightMove,
    onFireUp,
    onAdsDown,
    onAdsUp,
    onReloadDown,
    onCrouchDown,
    onCrouchUp,
    onJumpDown,
    onJumpUp,
  }) {
    return (
      <>
        {/* Dedicated Left-Side Claw FIRE Button */}
        {fireLeftRect.visible && (
          <button
            type="button"
            data-testid={leftFireTestId}
            data-control-id="fire_left"
            data-fire-side="left"
            data-profile={controlProfile}
            data-pressed={isLeftFiring ? 'true' : 'false'}
            aria-label="Left Fire Weapon"
            aria-pressed={isLeftFiring}
            onPointerDown={onFireLeftDown}
            onPointerUp={onFireUp}
            onPointerCancel={onFireUp}
            onLostPointerCapture={onFireUp}
            style={{
              left: `${fireLeftRect.left}px`,
              top: `${fireLeftRect.top}px`,
              width: `${fireLeftRect.width}px`,
              height: `${fireLeftRect.height}px`,
              zIndex: fireLeftRect.zIndex,
              touchAction: 'none',
            }}
            className={`pointer-events-auto touch-none touch-none-surface fixed rounded-full border-2 font-mono text-[10px] font-bold uppercase flex flex-col items-center justify-center transition-transform duration-75 ${
              isLeftFiring
                ? 'bg-red-600/90 border-amber-200 text-white scale-94 ring-4 ring-amber-400/35 shadow-[0_0_22px_rgba(239,68,68,0.65)]'
                : ammoInMag === 0
                  ? 'bg-red-950/75 border-red-400/85 text-red-100 shadow-lg'
                  : 'bg-amber-500/42 border-amber-300 text-amber-50 shadow-xl'
            }`}
          >
            <div
              className={`pointer-events-none absolute inset-1.5 rounded-full border ${
                isLeftFiring ? 'border-white/50' : 'border-amber-200/25'
              }`}
            />
            <Crosshair className={`w-5 h-5 ${isLeftFiring ? 'scale-110' : ''} transition-transform`} />
            <span className="mt-0.5 leading-none">FIRE</span>
          </button>
        )}

        {/* Dedicated Right-Side Thumb FIRE Button */}
        {fireRightRect.visible && (
          <button
            type="button"
            data-testid="touch-btn-fire"
            data-control-id="fire_right"
            data-fire-side="right"
            data-profile={controlProfile}
            data-pressed={isRightFiring ? 'true' : 'false'}
            aria-label="Fire Weapon"
            aria-pressed={isRightFiring}
            onPointerDown={onFireRightDown}
            onPointerMove={onFireRightMove}
            onPointerUp={onFireUp}
            onPointerCancel={onFireUp}
            onLostPointerCapture={onFireUp}
            style={{
              left: `${fireRightRect.left}px`,
              top: `${fireRightRect.top}px`,
              width: `${fireRightRect.width}px`,
              height: `${fireRightRect.height}px`,
              zIndex: fireRightRect.zIndex,
              touchAction: 'none',
            }}
            className={`pointer-events-auto touch-none touch-none-surface fixed rounded-full border-2 font-mono text-[11px] font-bold uppercase flex flex-col items-center justify-center transition-transform duration-75 ${
              isRightFiring
                ? 'bg-red-600/90 border-amber-200 text-white scale-94 ring-4 ring-amber-400/35 shadow-[0_0_22px_rgba(239,68,68,0.65)]'
                : ammoInMag === 0
                  ? 'bg-red-950/75 border-red-400/85 text-red-100 shadow-lg'
                  : 'bg-amber-500/38 border-amber-400 text-amber-50 shadow-xl'
            }`}
          >
            <div
              className={`pointer-events-none absolute inset-1.5 rounded-full border ${
                isRightFiring ? 'border-white/50' : 'border-amber-200/25'
              }`}
            />
            <Crosshair className={`w-5 h-5 ${isRightFiring ? 'scale-110' : ''} transition-transform`} />
            <span className="mt-0.5 leading-none">FIRE</span>
          </button>
        )}

        {/* Primary ADS Button */}
        {adsRect.visible && (
          <button
            type="button"
            data-testid="touch-btn-ads"
            data-control-id="ads"
            aria-label="Aim Down Sights"
            aria-pressed={showAdsActive}
            onPointerDown={onAdsDown}
            onPointerUp={onAdsUp}
            onPointerCancel={onAdsUp}
            onLostPointerCapture={onAdsUp}
            style={{
              left: `${adsRect.left}px`,
              top: `${adsRect.top}px`,
              width: `${adsRect.width}px`,
              height: `${adsRect.height}px`,
              zIndex: adsRect.zIndex,
              touchAction: 'none',
            }}
            className={`pointer-events-auto touch-none touch-none-surface fixed rounded-full border font-mono text-[10px] font-bold flex flex-col items-center justify-center transition-transform duration-75 ${
              showAdsActive
                ? 'bg-cyan-500/55 border-cyan-200 text-white scale-95 ring-2 ring-cyan-300/40 shadow-lg'
                : 'bg-[#0B0E11]/78 border-white/25 text-cyan-200 shadow-md'
            }`}
          >
            <Target className="w-4 h-4" />
            <span className="leading-none mt-0.5 text-[9px]">ADS</span>
          </button>
        )}

        {/* Secondary Right-Thumb Ergonomic Arc Controls: Reload, Crouch/Slide, Jump */}
        {reloadRect.visible && (
          <button
            type="button"
            data-testid="touch-btn-reload"
            data-control-id="reload"
            aria-label="Reload Weapon"
            onPointerDown={onReloadDown}
            style={{
              left: `${reloadRect.left}px`,
              top: `${reloadRect.top}px`,
              width: `${reloadRect.width}px`,
              height: `${reloadRect.height}px`,
              zIndex: reloadRect.zIndex,
              touchAction: 'none',
            }}
            className={`pointer-events-auto touch-none touch-none-surface fixed rounded-full border flex flex-col items-center justify-center ${
              isReloading
                ? 'bg-amber-500/35 border-amber-400 text-amber-200'
                : 'bg-[#0B0E11]/78 border-white/20 text-zinc-100'
            }`}
          >
            <RefreshCw className={`w-4 h-4 ${isReloading ? 'animate-spin' : ''}`} />
          </button>
        )}

        {crouchRect.visible && (
          <button
            type="button"
            data-testid="touch-btn-crouch"
            data-control-id="crouch"
            aria-label="Crouch or Slide"
            onPointerDown={onCrouchDown}
            onPointerUp={onCrouchUp}
            onPointerCancel={onCrouchUp}
            onLostPointerCapture={onCrouchUp}
            style={{
              left: `${crouchRect.left}px`,
              top: `${crouchRect.top}px`,
              width: `${crouchRect.width}px`,
              height: `${crouchRect.height}px`,
              zIndex: crouchRect.zIndex,
              touchAction: 'none',
            }}
            className={`pointer-events-auto touch-none touch-none-surface fixed rounded-full border flex flex-col items-center justify-center ${
              isCrouchHeld
                ? 'bg-cyan-500/35 border-cyan-400 text-cyan-200'
                : 'bg-[#0B0E11]/78 border-white/20 text-zinc-200'
            }`}
          >
            <ArrowDown className="w-4 h-4" />
          </button>
        )}

        {jumpRect.visible && (
          <button
            type="button"
            data-testid="touch-btn-jump"
            data-control-id="jump"
            aria-label={canVault ? 'Vault Obstacle' : 'Jump'}
            onPointerDown={onJumpDown}
            onPointerUp={onJumpUp}
            onPointerCancel={onJumpUp}
            onLostPointerCapture={onJumpUp}
            style={{
              left: `${jumpRect.left}px`,
              top: `${jumpRect.top}px`,
              width: `${jumpRect.width}px`,
              height: `${jumpRect.height}px`,
              zIndex: jumpRect.zIndex,
              touchAction: 'none',
            }}
            className={`pointer-events-auto touch-none touch-none-surface fixed rounded-full border flex flex-col items-center justify-center ${
              isJumpHeld
                ? 'bg-amber-500/35 border-amber-400 text-amber-200'
                : canVault
                  ? 'bg-cyan-500/35 border-cyan-300 text-cyan-100 ring-2 ring-cyan-400/40'
                  : 'bg-[#0B0E11]/78 border-white/20 text-zinc-200'
            }`}
          >
            <ArrowUp className={canVault ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
            {canVault && (
              <span className="font-mono text-[8px] font-bold leading-none mt-0.5 tracking-tight">
                VAULT
              </span>
            )}
          </button>
        )}
      </>
    );
  }
);
