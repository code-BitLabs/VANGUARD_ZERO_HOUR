import { useEffect } from 'react';
import type { InputManager } from '@/src/engine/input/InputManager';

export interface TouchEngineResetDeps {
  inputManager: InputManager | null;
  /** Local gesture/HUD reset; InputManager has already cleared its own virtual inputs. */
  resetLocalTouchState(): void;
}

/**
 * Subscribe to InputManager's virtual-input resets (pause, death, restart, blur) so the touch layer
 * drops its pointer ownership whenever the engine drops the inputs those pointers were driving.
 *
 * Registered before the pointer bridge so the subscription exists for every frame in which the
 * bridge can dispatch gestures.
 */
export function useTouchEngineResetSubscription(deps: TouchEngineResetDeps): void {
  const { inputManager, resetLocalTouchState } = deps;

  useEffect(() => {
    if (!inputManager) return;
    return inputManager.onVirtualInputsCleared(resetLocalTouchState);
  }, [inputManager, resetLocalTouchState]);
}

export interface TouchLifecycleResetDeps {
  health: number;
  inVehicle: boolean;
  releaseAllVirtual(): void;
  setTacticalOpen(open: boolean): void;
}

/**
 * Release every touch input when the player can no longer act on it: death and vehicle
 * enter/exit both invalidate the whole button/gesture set, and a vehicle transition also closes
 * the tactical kit drawer. Registered after the pointer bridge to preserve effect ordering.
 */
export function useTouchLifecycleResets(deps: TouchLifecycleResetDeps): void {
  const { health, inVehicle, releaseAllVirtual, setTacticalOpen } = deps;

  useEffect(() => {
    if (health <= 0) {
      releaseAllVirtual();
    }
  }, [health, releaseAllVirtual]);

  useEffect(() => {
    releaseAllVirtual();
    setTacticalOpen(false);
  }, [inVehicle, releaseAllVirtual, setTacticalOpen]);
}
