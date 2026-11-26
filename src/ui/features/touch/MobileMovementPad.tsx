import React from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Zap } from 'lucide-react';
import type { ComputedTouchControlRect } from '@/src/ui/features/hud/mobileHudLayoutEngine';

/**
 * Presentational left-hand movement cluster (floating move zone, sprint grip and analog stick).
 * Pointer ownership, capture and InputManager calls stay in MobileTouchControls; this component
 * only wires the handler/ref props it is given so gesture state is never duplicated here.
 */
export interface MobileMovementPadProps {
  moveZoneTopPx: number;
  stickRect: ComputedTouchControlRect;
  padSize: number;
  knobSize: number;
  floatingOrigin: { left: number; top: number } | null;
  stickOffset: { x: number; y: number };
  stickActive: boolean;
  autoSprintEngaged: boolean;
  sprintLocked: boolean;
  isSprinting: boolean;
  showManualSprintButton: boolean;
  stickBaseRef: React.RefObject<HTMLDivElement | null>;
  stickThumbRef: React.RefObject<HTMLDivElement | null>;
  onMoveZonePointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onStickPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onStickPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onStickPointerEnd: (e: React.PointerEvent<HTMLDivElement>) => void;
  onSprintToggle: (e: React.PointerEvent<HTMLButtonElement>) => void;
}

export const MobileMovementPad: React.FC<MobileMovementPadProps> = React.memo(
  function MobileMovementPad({
    moveZoneTopPx,
    stickRect,
    padSize,
    knobSize,
    floatingOrigin,
    stickOffset,
    stickActive,
    autoSprintEngaged,
    sprintLocked,
    isSprinting,
    showManualSprintButton,
    stickBaseRef,
    stickThumbRef,
    onMoveZonePointerDown,
    onStickPointerDown,
    onStickPointerMove,
    onStickPointerEnd,
    onSprintToggle,
  }) {
    return (
      <>
        {/* Left Floating Movement Zone */}
        <div
          data-testid="touch-move-zone"
          aria-label="Movement Touch Zone"
          style={{
            top: `${moveZoneTopPx}px`,
            touchAction: 'none',
          }}
          className="pointer-events-auto touch-none touch-none-surface fixed left-0 right-[60%] bottom-0"
          onPointerDown={onMoveZonePointerDown}
          onPointerMove={onStickPointerMove}
          onPointerUp={onStickPointerEnd}
          onPointerCancel={onStickPointerEnd}
          onLostPointerCapture={onStickPointerEnd}
        />

        {/* Left Movement Thumbstick with N/S/E/W Directional Guides */}
        <div
          className="pointer-events-none fixed flex flex-col items-center gap-1.5"
          style={
            floatingOrigin
              ? {
                  left: `${floatingOrigin.left}px`,
                  top: `${floatingOrigin.top}px`,
                  zIndex: stickRect.zIndex,
                }
              : {
                  left: `${stickRect.left}px`,
                  top: `${stickRect.top}px`,
                  zIndex: stickRect.zIndex,
                }
          }
        >
          {autoSprintEngaged && !showManualSprintButton && (
            <div className="pointer-events-none flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/25 border border-amber-400/70 font-mono text-[9px] font-bold uppercase text-amber-200">
              <ChevronUp className="w-3 h-3" />
              <span>SPRINT</span>
            </div>
          )}

          {showManualSprintButton && (
            <button
              type="button"
              data-testid="touch-btn-sprint"
              aria-label="Toggle Sprint"
              aria-pressed={sprintLocked || isSprinting}
              style={{ touchAction: 'none' }}
              onPointerDown={onSprintToggle}
              className={`pointer-events-auto touch-none touch-none-surface min-w-[44px] min-h-[44px] px-2.5 rounded-full border font-mono text-[10px] font-bold uppercase flex items-center gap-1 transition-colors ${
                sprintLocked || isSprinting
                  ? 'bg-amber-500/35 border-amber-400 text-amber-100'
                  : 'bg-[#0B0E11]/75 border-white/15 text-zinc-200'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>SPRINT</span>
            </button>
          )}

          <div
            ref={stickBaseRef}
            data-testid="touch-move-stick"
            data-control-id="move_joystick"
            aria-label="Movement Analog Stick"
            onPointerDown={onStickPointerDown}
            onPointerMove={onStickPointerMove}
            onPointerUp={onStickPointerEnd}
            onPointerCancel={onStickPointerEnd}
            onLostPointerCapture={onStickPointerEnd}
            style={{ width: `${padSize}px`, height: `${padSize}px`, touchAction: 'none' }}
            className={`pointer-events-auto touch-none touch-none-surface relative rounded-full border flex items-center justify-center transition-colors ${
              stickActive
                ? 'bg-[#141920]/75 border-amber-400/85'
                : 'bg-[#0B0E11]/55 border-white/25'
            }`}
          >
            {/* Directional N/S/E/W Chevrons for Immediate Left/Right Strafe Clarity */}
            <ChevronUp className="absolute top-1.5 w-3.5 h-3.5 text-white/35 pointer-events-none" />
            <ChevronDown className="absolute bottom-1.5 w-3.5 h-3.5 text-white/35 pointer-events-none" />
            <ChevronLeft className="absolute left-1.5 w-3.5 h-3.5 text-amber-300/55 pointer-events-none" />
            <ChevronRight className="absolute right-1.5 w-3.5 h-3.5 text-amber-300/55 pointer-events-none" />
            <div className="absolute inset-4 rounded-full border border-white/10 pointer-events-none" />
            <div
              ref={stickThumbRef}
              style={{
                width: `${knobSize}px`,
                height: `${knobSize}px`,
                transform: `translate3d(${stickOffset.x}px, ${stickOffset.y}px, 0)`,
              }}
              className={`rounded-full border pointer-events-none ${
                stickActive
                  ? 'bg-amber-400/85 border-amber-100 shadow-lg'
                  : 'bg-zinc-200/35 border-white/35'
              }`}
            />
          </div>
        </div>
      </>
    );
  }
);
