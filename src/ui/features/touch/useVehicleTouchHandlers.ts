import { ignoreSafely } from '@/src/core/safeIgnore';
import type { ComputedMobileVehicleHudLayout } from '@/src/ui/features/hud/mobileVehicleHudLayoutEngine';
import {
  resolveBoxCenter,
  resolveWheelHitRadius,
} from '@/src/ui/features/touch/touchControlMath';
import type { VehiclePointerInput } from '@/src/ui/features/touch/useVehiclePointerInput';

export interface VehicleTouchHandlerDeps {
  vehicle: VehiclePointerInput;
  vehicleLayout: ComputedMobileVehicleHudLayout;
  /** Set by the move handler so the window bridge skips events already applied here. */
  lastHandledMoveEvent: React.MutableRefObject<Event | null>;
}

/**
 * DOM pointer adapters for the vehicle driving HUD: two-finger steer, pedals and the steering
 * wheel disc. Each control is claimed by pointerId so a thumb on the wheel never steals the thumb
 * on a pedal. Handlers are re-created every render to stay current with layout and HUD values.
 */
export interface VehicleTouchHandlers {
  handleVehSteerDown(e: React.PointerEvent<HTMLButtonElement>, dir: 'left' | 'right'): void;
  handleVehSteerUp(e: React.PointerEvent<HTMLButtonElement>): void;
  handleVehPedalDown(
    e: React.PointerEvent<HTMLButtonElement>,
    pedal: 'gas' | 'brakeReverse' | 'handbrake'
  ): void;
  handleVehPedalUp(e: React.PointerEvent<HTMLButtonElement>): void;
  handleWheelDown(e: React.PointerEvent<HTMLDivElement>): void;
  handleWheelMove(e: React.PointerEvent<HTMLDivElement>): void;
  handleWheelUp(e: React.PointerEvent<HTMLDivElement>): void;
}

export function useVehicleTouchHandlers(deps: VehicleTouchHandlerDeps): VehicleTouchHandlers {
  const { vehicle, vehicleLayout, lastHandledMoveEvent } = deps;

  const {
    vehSteerPointers,
    vehPedalPointers,
    wheelPointerId,
    wheelCenterRef,
    syncVehicleControlsToEngine,
    applyWheelPosition,
    endWheelByPointerId,
  } = vehicle;

  const handleVehSteerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    dir: 'left' | 'right'
  ) => {
    e.stopPropagation();
    if (
      wheelPointerId.current === e.pointerId ||
      vehSteerPointers.current.has(e.pointerId) ||
      vehPedalPointers.current.has(e.pointerId)
    ) {
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (error) {
      ignoreSafely('touch:vehicle-steer-capture', error);
    }
    vehSteerPointers.current.set(e.pointerId, dir);
    syncVehicleControlsToEngine();
  };

  const handleVehSteerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!vehSteerPointers.current.has(e.pointerId)) return;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch (error) {
      ignoreSafely('touch:vehicle-steer-release', error);
    }
    vehSteerPointers.current.delete(e.pointerId);
    syncVehicleControlsToEngine();
  };

  const handleVehPedalDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    pedal: 'gas' | 'brakeReverse' | 'handbrake'
  ) => {
    e.stopPropagation();
    if (
      wheelPointerId.current === e.pointerId ||
      vehSteerPointers.current.has(e.pointerId) ||
      vehPedalPointers.current.has(e.pointerId)
    ) {
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (error) {
      ignoreSafely('touch:vehicle-pedal-capture', error);
    }
    vehPedalPointers.current.set(e.pointerId, pedal);
    syncVehicleControlsToEngine();
  };

  const handleVehPedalUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!vehPedalPointers.current.has(e.pointerId)) return;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch (error) {
      ignoreSafely('touch:vehicle-pedal-release', error);
    }
    vehPedalPointers.current.delete(e.pointerId);
    syncVehicleControlsToEngine();
  };

  const handleWheelDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (
      (wheelPointerId.current !== null && wheelPointerId.current !== e.pointerId) ||
      vehSteerPointers.current.has(e.pointerId) ||
      vehPedalPointers.current.has(e.pointerId)
    ) {
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (error) {
      ignoreSafely('touch:wheel-capture', error);
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const center = resolveBoxCenter(rect, vehicleLayout.controls.veh_steer_left);
    wheelCenterRef.current = {
      x: center.x,
      y: center.y,
      radius: resolveWheelHitRadius(rect.width),
    };
    wheelPointerId.current = e.pointerId;
    applyWheelPosition(e.clientX);
  };

  const handleWheelMove = (e: React.PointerEvent<HTMLDivElement>) => {
    lastHandledMoveEvent.current = e.nativeEvent;
    if (wheelPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    applyWheelPosition(e.clientX);
  };

  const handleWheelUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (wheelPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch (error) {
      ignoreSafely('touch:wheel-release', error);
    }
    endWheelByPointerId(e.pointerId);
  };

  return {
    handleVehSteerDown,
    handleVehSteerUp,
    handleVehPedalDown,
    handleVehPedalUp,
    handleWheelDown,
    handleWheelMove,
    handleWheelUp,
  };
}
