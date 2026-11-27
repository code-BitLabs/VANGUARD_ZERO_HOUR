import { useCallback } from 'react';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { ExtendedInputAction } from '@/src/engine/input/InputManager';

export interface VirtualInputReleaseDeps {
  inputManagerRef: React.MutableRefObject<InputManager | null>;
  adsToggledRef: React.MutableRefObject<boolean>;
  setAdsToggled: React.Dispatch<React.SetStateAction<boolean>>;
  clearHeldActions(): void;
  releaseStick(): void;
  releaseLookPointers(): void;
  releaseVehiclePointers(): void;
}

export interface VirtualInputRelease {
  /**
   * Local gesture/HUD reset only. Used when InputManager reports that it already cleared its own
   * virtual inputs, so re-writing every virtual channel would be redundant.
   */
  resetLocalTouchState(): void;
  /** Panic release: local state plus every virtual channel on InputManager. */
  releaseAllVirtual(): void;
}

/** Virtual action channels the touch layer is allowed to write directly. */
const TOUCH_VIRTUAL_ACTIONS: ExtendedInputAction[] = ['sprint', 'fire', 'ads', 'jump', 'crouch'];

/**
 * Single owner of "drop every touch input".
 *
 * Blur, visibility loss, death, mission unload, vehicle transitions and InputManager resets all
 * need the same guaranteed zero-state; centralising it keeps every gesture family, the ADS latch,
 * the held-action mirror and the engine channels from drifting apart.
 */
export function useVirtualInputRelease(deps: VirtualInputReleaseDeps): VirtualInputRelease {
  const {
    inputManagerRef,
    adsToggledRef,
    setAdsToggled,
    clearHeldActions,
    releaseStick,
    releaseLookPointers,
    releaseVehiclePointers,
  } = deps;

  const resetLocalTouchState = useCallback(() => {
    releaseStick();
    releaseLookPointers();
    releaseVehiclePointers();
    clearHeldActions();
    setAdsToggled(false);
    adsToggledRef.current = false;
  }, [
    adsToggledRef,
    clearHeldActions,
    releaseLookPointers,
    releaseStick,
    releaseVehiclePointers,
    setAdsToggled,
  ]);

  const releaseAllVirtual = useCallback(() => {
    resetLocalTouchState();
    const im = inputManagerRef.current;
    if (!im) return;
    im.setVirtualMoveAxes(0, 0);
    im.clearVirtualVehicleInputs();
    for (const action of TOUCH_VIRTUAL_ACTIONS) {
      im.setVirtualActionState(action, false);
    }
  }, [inputManagerRef, resetLocalTouchState]);

  return { resetLocalTouchState, releaseAllVirtual };
}
