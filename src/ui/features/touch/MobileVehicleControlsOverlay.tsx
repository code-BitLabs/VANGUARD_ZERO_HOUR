import React from 'react';
import {
  Crosshair,
  Camera,
  Disc,
  ArrowLeft,
  ArrowRight,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';
import type { ComputedMobileVehicleHudLayout } from '@/src/ui/features/hud/mobileVehicleHudLayoutEngine';
import type { HudSnapshot } from '@/src/schemas/events.schema';
import type { ExtendedInputAction } from '@/src/engine/input/InputManager';

export interface MobileVehicleControlsOverlayProps {
  hud: HudSnapshot;
  vehicleLayout: ComputedMobileVehicleHudLayout;
  hasSeenVehicleHint: boolean;
  markVehicleHintSeen: () => void;
  wheelDiscRef: React.RefObject<HTMLDivElement | null>;
  vehUiState: {
    steerLeft: boolean;
    steerRight: boolean;
    gas: boolean;
    brakeReverse: boolean;
    handbrake: boolean;
  };
  isFiring: boolean;
  handleLookPointerDown: (e: React.PointerEvent<any>) => void;
  handleLookPointerMove: (e: React.PointerEvent<any>) => void;
  handleLookPointerEnd: (e: React.PointerEvent<any>) => void;
  handleWheelDown: (e: React.PointerEvent<any>) => void;
  handleWheelMove: (e: React.PointerEvent<any>) => void;
  handleWheelUp: (e: React.PointerEvent<any>) => void;
  handleVehSteerDown: (e: React.PointerEvent<any>, dir: 'left' | 'right') => void;
  handleVehSteerUp: (e: React.PointerEvent<any>) => void;
  handleVehPedalDown: (e: React.PointerEvent<any>, pedal: 'gas' | 'brakeReverse' | 'handbrake') => void;
  handleVehPedalUp: (e: React.PointerEvent<any>) => void;
  startHoldActions: (e: React.PointerEvent<any>, actions: ExtendedInputAction[], finger?: 'left' | 'right') => void;
  endHoldActions: (e: React.PointerEvent<any>) => void;
  fireTapAction: (e: React.PointerEvent<any>, action: ExtendedInputAction) => void;
}

export const MobileVehicleControlsOverlay: React.FC<MobileVehicleControlsOverlayProps> = React.memo(
  function MobileVehicleControlsOverlay({
    hud,
    vehicleLayout,
    hasSeenVehicleHint,
    markVehicleHintSeen,
    wheelDiscRef,
    vehUiState,
    isFiring,
    handleLookPointerDown,
    handleLookPointerMove,
    handleLookPointerEnd,
    handleWheelDown,
    handleWheelMove,
    handleWheelUp,
    handleVehSteerDown,
    handleVehSteerUp,
    handleVehPedalDown,
    handleVehPedalUp,
    startHoldActions,
    endHoldActions,
    fireTapAction,
  }) {
    const vControls = vehicleLayout.controls;

    return (
      <div data-testid="mobile-vehicle-hud" className="fixed inset-0 pointer-events-none">
        {/* Full-Screen Independent 360° Vehicle Camera Look Surface */}
        <div
          data-testid="touch-look-zone"
          aria-label="Vehicle Camera Look Surface"
          style={{ touchAction: 'none' }}
          className="pointer-events-auto touch-none touch-none-surface fixed inset-0 z-10"
          onPointerDown={handleLookPointerDown}
          onPointerMove={handleLookPointerMove}
          onPointerUp={handleLookPointerEnd}
          onPointerCancel={handleLookPointerEnd}
          onLostPointerCapture={handleLookPointerEnd}
        />

        {/* First-Time Dismissible Vehicle Control Hint */}
        {!hasSeenVehicleHint && (
          <div
            data-testid="vehicle-control-hint"
            className="pointer-events-auto fixed left-1/2 -translate-x-1/2 top-14 z-40 bg-[#0B0E11]/95 border border-amber-400/80 px-3 py-1.5 rounded-sm shadow-xl flex items-center gap-2.5 max-w-[92vw]"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <span className="font-mono text-[10px] text-zinc-100 leading-tight">
              <strong className="text-amber-400">DRIVING CONTROLS:</strong> Left/Right Steer · Hold{' '}
              <span className="text-emerald-300 font-bold">GAS</span> to Accelerate · Hold{' '}
              <span className="text-red-300 font-bold">BRAKE/REV</span> to Stop &amp; Reverse · Drag Screen to Look
            </span>
            <button
              type="button"
              data-testid="dismiss-vehicle-hint"
              data-touch-interactive
              onPointerDown={(e) => {
                e.stopPropagation();
                markVehicleHintSeen();
              }}
              onClick={(e) => {
                e.stopPropagation();
                markVehicleHintSeen();
              }}
              className="px-2 py-0.5 bg-amber-500 text-zinc-950 font-mono text-[10px] font-bold uppercase rounded-xs shrink-0"
            >
              Got It
            </button>
          </div>
        )}

        {/* Steering Controls: Dedicated Left/Right Buttons OR Virtual Steering Wheel */}
        {vehicleLayout.steeringMode === 'wheel' ? (
          <div
            data-testid="touch-veh-wheel"
            data-control-id="veh_steer_left"
            aria-label="Virtual Steering Wheel"
            onPointerDown={handleWheelDown}
            onPointerMove={handleWheelMove}
            onPointerUp={handleWheelUp}
            onPointerCancel={handleWheelUp}
            onLostPointerCapture={handleWheelUp}
            style={{
              left: `${vControls.veh_steer_left.left}px`,
              top: `${vControls.veh_steer_left.top}px`,
              width: `${vControls.veh_steer_left.width}px`,
              height: `${vControls.veh_steer_left.height}px`,
              zIndex: vControls.veh_steer_left.zIndex,
              touchAction: 'none',
            }}
            className="pointer-events-auto touch-none touch-none-surface fixed rounded-full bg-[#0B0E11]/75 border-2 border-amber-400/80 flex items-center justify-center shadow-2xl"
          >
            <div
              ref={wheelDiscRef}
              data-testid="touch-wheel-disc"
              data-touch-interactive
              className="w-[82%] h-[82%] rounded-full border-4 border-zinc-200/75 flex items-center justify-center transition-transform duration-75"
            >
              <Disc className="w-7 h-7 text-amber-400" />
            </div>
            <span className="absolute -top-5 font-mono text-[9px] text-amber-300 font-bold uppercase">
              STEER {hud.vehicleSteerDeg}°
            </span>
          </div>
        ) : (
          <>
            <button
              type="button"
              data-testid="touch-veh-steer-left"
              data-control-id="veh_steer_left"
              aria-label="Steer Left"
              aria-pressed={vehUiState.steerLeft}
              onPointerDown={(e) => handleVehSteerDown(e, 'left')}
              onPointerUp={handleVehSteerUp}
              onPointerCancel={handleVehSteerUp}
              onLostPointerCapture={handleVehSteerUp}
              style={{
                left: `${vControls.veh_steer_left.left}px`,
                top: `${vControls.veh_steer_left.top}px`,
                width: `${vControls.veh_steer_left.width}px`,
                height: `${vControls.veh_steer_left.height}px`,
                zIndex: vControls.veh_steer_left.zIndex,
                touchAction: 'none',
              }}
              className={`pointer-events-auto touch-none touch-none-surface fixed rounded-xl border-2 font-mono text-[10px] font-bold uppercase flex flex-col items-center justify-center transition-transform duration-75 ${
                vehUiState.steerLeft
                  ? 'bg-amber-500/75 border-white text-zinc-950 scale-95 shadow-lg'
                  : 'bg-[#0B0E11]/82 border-amber-400/75 text-amber-100 shadow-md'
              }`}
            >
              <ArrowLeft className="w-6 h-6" />
              <span className="text-[9px] leading-none mt-0.5">LEFT</span>
            </button>

            <button
              type="button"
              data-testid="touch-veh-steer-right"
              data-control-id="veh_steer_right"
              aria-label="Steer Right"
              aria-pressed={vehUiState.steerRight}
              onPointerDown={(e) => handleVehSteerDown(e, 'right')}
              onPointerUp={handleVehSteerUp}
              onPointerCancel={handleVehSteerUp}
              onLostPointerCapture={handleVehSteerUp}
              style={{
                left: `${vControls.veh_steer_right.left}px`,
                top: `${vControls.veh_steer_right.top}px`,
                width: `${vControls.veh_steer_right.width}px`,
                height: `${vControls.veh_steer_right.height}px`,
                zIndex: vControls.veh_steer_right.zIndex,
                touchAction: 'none',
              }}
              className={`pointer-events-auto touch-none touch-none-surface fixed rounded-xl border-2 font-mono text-[10px] font-bold uppercase flex flex-col items-center justify-center transition-transform duration-75 ${
                vehUiState.steerRight
                  ? 'bg-amber-500/75 border-white text-zinc-950 scale-95 shadow-lg'
                  : 'bg-[#0B0E11]/82 border-amber-400/75 text-amber-100 shadow-md'
              }`}
            >
              <ArrowRight className="w-6 h-6" />
              <span className="text-[9px] leading-none mt-0.5">RIGHT</span>
            </button>
          </>
        )}

        {/* Hold-to-Accelerate GAS Pedal */}
        <button
          type="button"
          data-testid="touch-veh-gas"
          data-control-id="veh_gas"
          aria-label="Accelerate Gas Pedal"
          aria-pressed={vehUiState.gas}
          onPointerDown={(e) => handleVehPedalDown(e, 'gas')}
          onPointerUp={handleVehPedalUp}
          onPointerCancel={handleVehPedalUp}
          onLostPointerCapture={handleVehPedalUp}
          style={{
            left: `${vControls.veh_gas.left}px`,
            top: `${vControls.veh_gas.top}px`,
            width: `${vControls.veh_gas.width}px`,
            height: `${vControls.veh_gas.height}px`,
            zIndex: vControls.veh_gas.zIndex,
            touchAction: 'none',
          }}
          className={`pointer-events-auto touch-none touch-none-surface fixed rounded-xl border-2 font-mono text-xs font-bold uppercase flex flex-col items-center justify-center transition-transform duration-75 ${
            vehUiState.gas
              ? 'bg-emerald-500/85 border-white text-zinc-950 scale-95 shadow-[0_0_20px_rgba(16,185,129,0.65)]'
              : 'bg-emerald-950/80 border-emerald-400/85 text-emerald-100 shadow-xl'
          }`}
        >
          <ChevronUp className="w-6 h-6 -mb-1" />
          <span>GAS</span>
          <span className="text-[8px] opacity-80 mt-0.5">{hud.vehicleSpeedKmh} KM/H</span>
        </button>

        {/* Separate Hold Brake / Reverse Pedal with Hysteresis Gear State Badge */}
        <button
          type="button"
          data-testid="touch-veh-brake-reverse"
          data-control-id="veh_brake_reverse"
          aria-label="Brake and Reverse Pedal"
          aria-pressed={vehUiState.brakeReverse}
          onPointerDown={(e) => handleVehPedalDown(e, 'brakeReverse')}
          onPointerUp={handleVehPedalUp}
          onPointerCancel={handleVehPedalUp}
          onLostPointerCapture={handleVehPedalUp}
          style={{
            left: `${vControls.veh_brake_reverse.left}px`,
            top: `${vControls.veh_brake_reverse.top}px`,
            width: `${vControls.veh_brake_reverse.width}px`,
            height: `${vControls.veh_brake_reverse.height}px`,
            zIndex: vControls.veh_brake_reverse.zIndex,
            touchAction: 'none',
          }}
          className={`pointer-events-auto touch-none touch-none-surface fixed rounded-xl border-2 font-mono text-[10px] font-bold uppercase flex flex-col items-center justify-center transition-transform duration-75 ${
            vehUiState.brakeReverse
              ? hud.vehicleGear === 'REVERSE'
                ? 'bg-red-600/90 border-amber-200 text-white scale-95 shadow-[0_0_18px_rgba(239,68,68,0.65)]'
                : 'bg-amber-500/85 border-white text-zinc-950 scale-95'
              : 'bg-[#1b1212]/85 border-red-400/80 text-red-100 shadow-lg'
          }`}
        >
          <ChevronDown className="w-5 h-5 -mb-0.5" />
          <span>{hud.vehicleGear === 'REVERSE' ? 'REV' : 'BRAKE'}</span>
          <span className="text-[8px] opacity-80">
            {hud.vehicleGear === 'REVERSE'
              ? 'REVERSING'
              : hud.vehicleGear === 'NEUTRAL_HOLD'
                ? 'SHIFTING...'
                : 'HOLD REV'}
          </span>
        </button>

        {/* Handbrake Button */}
        <button
          type="button"
          data-testid="touch-veh-handbrake"
          data-control-id="veh_handbrake"
          aria-label="Vehicle Handbrake"
          aria-pressed={vehUiState.handbrake}
          onPointerDown={(e) => handleVehPedalDown(e, 'handbrake')}
          onPointerUp={handleVehPedalUp}
          onPointerCancel={handleVehPedalUp}
          onLostPointerCapture={handleVehPedalUp}
          style={{
            left: `${vControls.veh_handbrake.left}px`,
            top: `${vControls.veh_handbrake.top}px`,
            width: `${vControls.veh_handbrake.width}px`,
            height: `${vControls.veh_handbrake.height}px`,
            zIndex: vControls.veh_handbrake.zIndex,
            touchAction: 'none',
          }}
          className={`pointer-events-auto touch-none touch-none-surface fixed rounded-full border font-mono text-[9px] font-bold uppercase flex flex-col items-center justify-center ${
            vehUiState.handbrake || hud.vehicleHandbrake
              ? 'bg-amber-500/80 border-white text-zinc-950 scale-95'
              : 'bg-[#0B0E11]/82 border-white/25 text-zinc-200'
          }`}
        >
          <span>DRIFT</span>
          <span className="text-[8px] text-amber-300">BRAKE</span>
        </button>

        {/* Roof Turret Fire Button */}
        <button
          type="button"
          data-testid="touch-btn-fire"
          data-control-id="veh_fire"
          aria-label="Fire Vehicle Turret"
          aria-pressed={isFiring}
          onPointerDown={(e) => startHoldActions(e, ['fire'], 'right')}
          onPointerUp={endHoldActions}
          onPointerCancel={endHoldActions}
          onLostPointerCapture={endHoldActions}
          style={{
            left: `${vControls.veh_fire.left}px`,
            top: `${vControls.veh_fire.top}px`,
            width: `${vControls.veh_fire.width}px`,
            height: `${vControls.veh_fire.height}px`,
            zIndex: vControls.veh_fire.zIndex,
            touchAction: 'none',
          }}
          className={`pointer-events-auto touch-none touch-none-surface fixed rounded-full border-2 font-mono text-[10px] font-bold uppercase flex flex-col items-center justify-center ${
            isFiring
              ? 'bg-red-600/90 border-amber-200 text-white scale-95'
              : 'bg-amber-500/42 border-amber-300 text-amber-50'
          }`}
        >
          <Crosshair className="w-5 h-5" />
          <span className="text-[9px] mt-0.5">GUN</span>
        </button>

        {/* Upper-Right Vehicle Camera & Exit Buttons */}
        <button
          type="button"
          data-testid="touch-btn-veh-cam"
          data-control-id="veh_camera"
          aria-label="Switch Vehicle Camera"
          onPointerDown={(e) => fireTapAction(e, 'vehicleCamera')}
          style={{
            left: `${vControls.veh_camera.left}px`,
            top: `${vControls.veh_camera.top}px`,
            width: `${vControls.veh_camera.width}px`,
            height: `${vControls.veh_camera.height}px`,
            zIndex: vControls.veh_camera.zIndex,
            touchAction: 'none',
          }}
          className="pointer-events-auto touch-none touch-none-surface fixed bg-[#0B0E11]/85 border border-white/25 rounded-full font-mono text-[10px] font-bold text-emerald-300 flex items-center justify-center gap-1"
        >
          <Camera className="w-3.5 h-3.5" />
          <span>CAM</span>
        </button>

        <button
          type="button"
          data-testid="touch-btn-veh-exit"
          data-control-id="veh_exit"
          aria-label="Exit Vehicle"
          onPointerDown={(e) => fireTapAction(e, 'interact')}
          style={{
            left: `${vControls.veh_exit.left}px`,
            top: `${vControls.veh_exit.top}px`,
            width: `${vControls.veh_exit.width}px`,
            height: `${vControls.veh_exit.height}px`,
            zIndex: vControls.veh_exit.zIndex,
            touchAction: 'none',
          }}
          className="pointer-events-auto touch-none touch-none-surface fixed bg-[#0B0E11]/90 border-2 border-amber-400 rounded-full font-mono text-[10px] text-amber-300 font-bold flex items-center justify-center"
        >
          EXIT
        </button>
      </div>
    );
  }
);
