import { useEffect } from 'react';
import type { InputManager } from '@/src/engine/input/InputManager';
import {
  isLeftMoveZoneTouch,
  resolveLayoutStickRadius,
} from '@/src/ui/features/touch/touchControlMath';
import { isInteractiveTouchTarget } from '@/src/ui/features/touch/touchTargets';
import type { HeldVirtualActions } from '@/src/ui/features/touch/useHeldVirtualActions';
import type { LookGesture } from '@/src/ui/features/touch/useLookGesture';
import type { StickGesture } from '@/src/ui/features/touch/useStickGesture';
import type { VehiclePointerInput } from '@/src/ui/features/touch/useVehiclePointerInput';

export interface TouchPointerBridgeDeps {
  rootRef: React.MutableRefObject<HTMLDivElement | null>;
  inputManagerRef: React.MutableRefObject<InputManager | null>;
  inVehicleRef: React.MutableRefObject<boolean>;
  /** Set by the element-level move handlers so the window listener does not apply a move twice. */
  lastHandledMoveEvent: React.MutableRefObject<Event | null>;
  padSize: number;
  stick: Pick<
    StickGesture,
    | 'stickPointerId'
    | 'stickTouchFallbackId'
    | 'stickCenterRef'
    | 'applyStickPosition'
    | 'endStickByPointerId'
    | 'setStickActive'
    | 'setFloatingOrigin'
    | 'setAutoSprintEngaged'
    | 'sprintLockedRef'
  >;
  look: Pick<
    LookGesture,
    | 'lookPointerId'
    | 'fireLookPointerId'
    | 'moveLookByPointerId'
    | 'moveFireLookByPointerId'
    | 'endLookByPointerId'
  >;
  vehicle: Pick<
    VehiclePointerInput,
    'wheelPointerId' | 'applyWheelPosition' | 'endVehiclePointerId'
  >;
  held: Pick<HeldVirtualActions, 'heldButtonPointers' | 'endHoldByPointerId'>;
  releaseAllVirtual(): void;
}

/**
 * The gesture layer's window-level bridge.
 *
 * Pointer moves/ends are handled on `window` (not on each surface) so a finger that leaves its
 * hitbox — or has its capture stolen by a browser edge gesture — still owns its gesture until it
 * lifts. Element-level move handlers mark the native event they already applied, and this bridge
 * skips exactly that event so a move is never applied twice.
 *
 * Touch events on the root act as a fallback for browsers that drop PointerEvents mid-drag. They
 * are installed after the window pointer listeners so a real pointer event always wins the turn,
 * and cleanup releases every virtual input before the listeners disappear.
 *
 * The layout-derived fallback values (pad size) and the gesture refs are captured once per
 * registration, matching the original component: re-registering on resize would tear down every
 * active gesture through that cleanup release.
 */
export function useTouchPointerBridge(deps: TouchPointerBridgeDeps): void {
  const {
    rootRef,
    inputManagerRef,
    inVehicleRef,
    lastHandledMoveEvent,
    padSize,
    stick,
    look,
    vehicle,
    held,
    releaseAllVirtual,
  } = deps;

  const {
    stickPointerId,
    stickTouchFallbackId,
    stickCenterRef,
    applyStickPosition,
    endStickByPointerId,
    setStickActive,
    setFloatingOrigin,
    setAutoSprintEngaged,
    sprintLockedRef,
  } = stick;
  const {
    lookPointerId,
    fireLookPointerId,
    moveLookByPointerId,
    moveFireLookByPointerId,
    endLookByPointerId,
  } = look;
  const { wheelPointerId, applyWheelPosition, endVehiclePointerId } = vehicle;
  const { heldButtonPointers, endHoldByPointerId } = held;

  useEffect(() => {
    const onWindowPointerMove = (e: PointerEvent) => {
      if (lastHandledMoveEvent.current === e) return;
      if (e.pointerId === stickPointerId.current) {
        applyStickPosition(e.clientX, e.clientY);
      } else if (e.pointerId === wheelPointerId.current) {
        applyWheelPosition(e.clientX);
      } else if (e.pointerId === lookPointerId.current) {
        moveLookByPointerId(e.pointerId, e.clientX, e.clientY);
      } else if (e.pointerId === fireLookPointerId.current) {
        moveFireLookByPointerId(e.pointerId, e.clientX, e.clientY);
      }
    };

    const onWindowPointerEnd = (e: PointerEvent) => {
      if (e.pointerId === stickPointerId.current) {
        // If pointerup (normal lift), also clear touch fallback ID.
        // If pointercancel (e.g., mobile browser edge swipe interception), allow touchmove fallback to finish if finger is still down.
        if (e.type === 'pointerup') {
          stickTouchFallbackId.current = null;
        }
        endStickByPointerId(e.pointerId);
      }
      if (e.pointerId === lookPointerId.current) {
        endLookByPointerId(e.pointerId);
      }
      if (heldButtonPointers.current.has(e.pointerId)) {
        endHoldByPointerId(e.pointerId);
      }
      endVehiclePointerId(e.pointerId);
    };

    const handleVisibilityOrBlur = () => {
      if (document.hidden) {
        releaseAllVirtual();
      }
    };

    window.addEventListener('pointermove', onWindowPointerMove, { passive: true });
    window.addEventListener('pointerup', onWindowPointerEnd, { passive: true });
    window.addEventListener('pointercancel', onWindowPointerEnd, { passive: true });
    window.addEventListener('blur', releaseAllVirtual);
    document.addEventListener('visibilitychange', handleVisibilityOrBlur);

    const rootEl = rootRef.current;
    const onRootTouchStart = (e: TouchEvent) => {
      const interactive = isInteractiveTouchTarget(e.target);
      if (e.cancelable && !interactive) {
        e.preventDefault();
      }
      if (interactive || inVehicleRef.current || stickTouchFallbackId.current !== null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (isLeftMoveZoneTouch(t.clientX, window.innerWidth)) {
          stickTouchFallbackId.current = t.identifier;
          stickCenterRef.current = {
            x: t.clientX,
            y: t.clientY,
            radius: resolveLayoutStickRadius(padSize),
          };
          break;
        }
      }
    };

    const onRootTouchMove = (e: TouchEvent) => {
      if (e.cancelable && !isInteractiveTouchTarget(e.target)) {
        e.preventDefault();
      }
      // Compatibility fallback: only process TouchMove when PointerEvents dropped (stickPointerId === null)
      // while the physical finger (stickTouchFallbackId) is still active on the screen.
      if (
        !inVehicleRef.current &&
        stickPointerId.current === null &&
        stickTouchFallbackId.current !== null
      ) {
        for (let i = 0; i < e.changedTouches.length; i++) {
          const t = e.changedTouches[i];
          if (t.identifier === stickTouchFallbackId.current) {
            setStickActive(true);
            applyStickPosition(t.clientX, t.clientY);
            break;
          }
        }
      }
    };

    const onRootTouchEnd = (e: TouchEvent) => {
      if (stickTouchFallbackId.current !== null) {
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i].identifier === stickTouchFallbackId.current) {
            stickTouchFallbackId.current = null;
            if (stickPointerId.current === null) {
              setStickActive(false);
              setFloatingOrigin(null);
              setAutoSprintEngaged(false);
              inputManagerRef.current?.setVirtualMoveAxes(0, 0);
              if (!sprintLockedRef.current) {
                inputManagerRef.current?.setVirtualActionState('sprint', false);
              }
            }
            break;
          }
        }
      }
    };

    rootEl?.addEventListener('touchstart', onRootTouchStart, { passive: false });
    rootEl?.addEventListener('touchmove', onRootTouchMove, { passive: false });
    rootEl?.addEventListener('touchend', onRootTouchEnd, { passive: true });
    rootEl?.addEventListener('touchcancel', onRootTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('pointermove', onWindowPointerMove);
      window.removeEventListener('pointerup', onWindowPointerEnd);
      window.removeEventListener('pointercancel', onWindowPointerEnd);
      window.removeEventListener('blur', releaseAllVirtual);
      document.removeEventListener('visibilitychange', handleVisibilityOrBlur);
      rootEl?.removeEventListener('touchstart', onRootTouchStart);
      rootEl?.removeEventListener('touchmove', onRootTouchMove);
      rootEl?.removeEventListener('touchend', onRootTouchEnd);
      rootEl?.removeEventListener('touchcancel', onRootTouchEnd);
      releaseAllVirtual();
    };
    // `padSize` is intentionally absent: it is read only by the touch fallback, and the original
    // listeners captured the pad size that was current when they were installed. Re-registering on
    // a layout change would run the cleanup release and drop an in-flight gesture.
  }, [
    applyStickPosition,
    applyWheelPosition,
    endHoldByPointerId,
    endLookByPointerId,
    endStickByPointerId,
    endVehiclePointerId,
    fireLookPointerId,
    heldButtonPointers,
    inVehicleRef,
    inputManagerRef,
    lastHandledMoveEvent,
    lookPointerId,
    moveFireLookByPointerId,
    moveLookByPointerId,
    releaseAllVirtual,
    rootRef,
    setAutoSprintEngaged,
    setFloatingOrigin,
    setStickActive,
    sprintLockedRef,
    stickCenterRef,
    stickPointerId,
    stickTouchFallbackId,
    wheelPointerId,
  ]);
}
