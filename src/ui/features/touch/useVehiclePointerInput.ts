import { useCallback, useRef, useState } from 'react';
import type { InputManager } from '@/src/engine/input/InputManager';
import { resolveWheelSteer } from './touchGestureMath';

export interface VehicleUiState {
  steerLeft: boolean;
  steerRight: boolean;
  gas: boolean;
  brakeReverse: boolean;
  handbrake: boolean;
}

export interface VehiclePointerInput {
  vehSteerPointers: React.MutableRefObject<Map<number, 'left' | 'right'>>;
  vehPedalPointers: React.MutableRefObject<
    Map<number, 'gas' | 'brakeReverse' | 'handbrake'>
  >;
  wheelPointerId: React.MutableRefObject<number | null>;
  wheelCenterRef: React.MutableRefObject<{ x: number; y: number; radius: number }>;
  vehUiState: VehicleUiState;
  syncVehicleControlsToEngine(): void;
  applyWheelPosition(clientX: number): void;
  endWheelByPointerId(pointerId: number): void;
  endVehiclePointerId(pointerId: number): void;
  /** Clears wheel, steer and pedal ownership plus the rendered HUD state. */
  releaseVehiclePointers(): void;
}

const IDLE_VEHICLE_UI: VehicleUiState = {
  steerLeft: false,
  steerRight: false,
  gas: false,
  brakeReverse: false,
  handbrake: false,
};

/**
 * Vehicle touch input: per-pointer steer/pedal ownership, the steering wheel axis, and the HUD
 * mirror of what is currently held.
 *
 * Ownership maps are keyed by pointerId so a second finger on a pedal never steals the steer
 * pointer, and releasing one finger only clears the controls it actually owned.
 */
export function useVehiclePointerInput(
  inputManagerRef: React.MutableRefObject<InputManager | null>,
  wheelDiscRef: React.MutableRefObject<HTMLDivElement | null>
): VehiclePointerInput {
  const vehSteerPointers = useRef<Map<number, 'left' | 'right'>>(new Map());
  const vehPedalPointers = useRef<Map<number, 'gas' | 'brakeReverse' | 'handbrake'>>(new Map());
  const wheelPointerId = useRef<number | null>(null);
  const wheelCenterRef = useRef<{ x: number; y: number; radius: number }>({
    x: 0,
    y: 0,
    radius: 56,
  });
  const [vehUiState, setVehUiState] = useState<VehicleUiState>(IDLE_VEHICLE_UI);

  const syncVehicleControlsToEngine = useCallback(() => {
    const im = inputManagerRef.current;
    let steerLeft = false;
    let steerRight = false;
    for (const dir of vehSteerPointers.current.values()) {
      if (dir === 'left') steerLeft = true;
      if (dir === 'right') steerRight = true;
    }
    let gas = false;
    let brakeReverse = false;
    let handbrake = false;
    for (const pedal of vehPedalPointers.current.values()) {
      if (pedal === 'gas') gas = true;
      if (pedal === 'brakeReverse') brakeReverse = true;
      if (pedal === 'handbrake') handbrake = true;
    }
    if (im) {
      im.setVirtualVehicleSteerButton('left', steerLeft);
      im.setVirtualVehicleSteerButton('right', steerRight);
      im.setVirtualVehiclePedal('gas', gas ? 1 : 0);
      im.setVirtualVehiclePedal('brakeReverse', brakeReverse ? 1 : 0);
      im.setVirtualVehicleHandbrake(handbrake);
    }
    setVehUiState({ steerLeft, steerRight, gas, brakeReverse, handbrake });
  }, [inputManagerRef]);

  const applyWheelPosition = useCallback(
    (clientX: number) => {
      const { x: cx, radius } = wheelCenterRef.current;
      const effective = resolveWheelSteer(clientX - cx, radius);
      if (wheelDiscRef.current) {
        wheelDiscRef.current.style.transform = `rotate(${Math.round(effective * 65)}deg)`;
      }
      inputManagerRef.current?.setVirtualVehicleSteerAxis(effective);
    },
    [inputManagerRef, wheelDiscRef]
  );

  const endWheelByPointerId = useCallback(
    (pointerId: number) => {
      if (wheelPointerId.current !== pointerId) return;
      wheelPointerId.current = null;
      if (wheelDiscRef.current) {
        wheelDiscRef.current.style.transform = 'rotate(0deg)';
      }
      inputManagerRef.current?.setVirtualVehicleSteerAxis(0);
    },
    [inputManagerRef, wheelDiscRef]
  );

  const endVehiclePointerId = useCallback(
    (pointerId: number) => {
      let changed = false;
      if (vehSteerPointers.current.delete(pointerId)) changed = true;
      if (vehPedalPointers.current.delete(pointerId)) changed = true;
      if (changed) {
        syncVehicleControlsToEngine();
      }
      if (wheelPointerId.current === pointerId) {
        endWheelByPointerId(pointerId);
      }
    },
    [endWheelByPointerId, syncVehicleControlsToEngine]
  );

  const releaseVehiclePointers = useCallback(() => {
    wheelPointerId.current = null;
    vehSteerPointers.current.clear();
    vehPedalPointers.current.clear();
    if (wheelDiscRef.current) {
      wheelDiscRef.current.style.transform = 'rotate(0deg)';
    }
    setVehUiState(IDLE_VEHICLE_UI);
  }, [wheelDiscRef]);

  return {
    vehSteerPointers,
    vehPedalPointers,
    wheelPointerId,
    wheelCenterRef,
    vehUiState,
    syncVehicleControlsToEngine,
    applyWheelPosition,
    endWheelByPointerId,
    endVehiclePointerId,
    releaseVehiclePointers,
  };
}
