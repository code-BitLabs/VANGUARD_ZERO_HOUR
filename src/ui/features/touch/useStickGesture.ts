import { useCallback, useEffect, useRef, useState } from 'react';
import type { InputManager } from '@/src/engine/input/InputManager';
import { resolveStickVector, shouldEngageAutoSprint } from './touchGestureMath';

type StickCenter = { x: number; y: number; radius: number };
type FloatingOrigin = { left: number; top: number } | null;

export interface StickGestureDeps {
  inputManagerRef: React.MutableRefObject<InputManager | null>;
  inVehicleRef: React.MutableRefObject<boolean>;
  touchDeadzoneRef: React.MutableRefObject<number>;
  autoSprintRef: React.MutableRefObject<boolean>;
  autoSprintThresholdRef: React.MutableRefObject<number>;
}

/**
 * Movement-stick pointer ownership, auto-sprint engagement and the sprint latch.
 *
 * Refs are returned because the root touch fallback and pointer handlers read them synchronously;
 * React state would be one frame stale during multi-touch.
 */
export interface StickGesture {
  stickPointerId: React.MutableRefObject<number | null>;
  stickTouchFallbackId: React.MutableRefObject<number | null>;
  stickCenterRef: React.MutableRefObject<StickCenter>;
  stickThumbRef: React.MutableRefObject<HTMLDivElement | null>;
  stickActive: boolean;
  setStickActive: React.Dispatch<React.SetStateAction<boolean>>;
  floatingOrigin: FloatingOrigin;
  setFloatingOrigin: React.Dispatch<React.SetStateAction<FloatingOrigin>>;
  sprintLocked: boolean;
  setSprintLocked: React.Dispatch<React.SetStateAction<boolean>>;
  sprintLockedRef: React.MutableRefObject<boolean>;
  autoSprintEngaged: boolean;
  setAutoSprintEngaged: React.Dispatch<React.SetStateAction<boolean>>;
  applyStickPosition(clientX: number, clientY: number): void;
  endStickByPointerId(pointerId: number): void;
  /** Clears stick pointer, visuals, sprint and auto-sprint. Leaves other families alone. */
  releaseStick(): void;
}

export function useStickGesture(deps: StickGestureDeps): StickGesture {
  const {
    inputManagerRef,
    inVehicleRef,
    touchDeadzoneRef,
    autoSprintRef,
    autoSprintThresholdRef,
  } = deps;

  const stickPointerId = useRef<number | null>(null);
  const stickTouchFallbackId = useRef<number | null>(null);
  const stickCenterRef = useRef<StickCenter>({ x: 0, y: 0, radius: 52 });
  const stickThumbRef = useRef<HTMLDivElement | null>(null);
  const [stickActive, setStickActive] = useState(false);
  const [floatingOrigin, setFloatingOrigin] = useState<FloatingOrigin>(null);
  const [sprintLocked, setSprintLocked] = useState(false);
  const sprintLockedRef = useRef(false);
  const [autoSprintEngaged, setAutoSprintEngaged] = useState(false);

  useEffect(() => {
    sprintLockedRef.current = sprintLocked;
  }, [sprintLocked]);

  const applyStickPosition = useCallback(
    (clientX: number, clientY: number) => {
      const im = inputManagerRef.current;
      const { x: cx, y: cy, radius } = stickCenterRef.current;
      const stick = resolveStickVector(
        clientX - cx,
        clientY - cy,
        radius,
        touchDeadzoneRef.current
      );
      if (stickThumbRef.current) {
        stickThumbRef.current.style.transform = `translate3d(${stick.knobX}px, ${stick.knobY}px, 0)`;
      }

      im?.setVirtualMoveAxes(stick.forward, stick.right);

      // Auto-sprint when pushing into the forward/diagonal-forward sector beyond threshold
      const forwardSprintEngaged = shouldEngageAutoSprint({
        magnitude: stick.magnitude,
        threshold: autoSprintThresholdRef.current,
        forward: stick.forward,
        right: stick.right,
        inVehicle: inVehicleRef.current,
        autoSprintEnabled: autoSprintRef.current,
      });

      setAutoSprintEngaged(forwardSprintEngaged);
      if (forwardSprintEngaged) {
        im?.setVirtualActionState('sprint', true);
      } else if (!sprintLockedRef.current) {
        im?.setVirtualActionState('sprint', false);
      }
    },
    [autoSprintRef, autoSprintThresholdRef, inVehicleRef, inputManagerRef, touchDeadzoneRef]
  );

  const endStickByPointerId = useCallback(
    (pointerId: number) => {
      if (stickPointerId.current !== pointerId) return;
      stickPointerId.current = null;
      setStickActive(false);
      setFloatingOrigin(null);
      if (stickThumbRef.current) {
        stickThumbRef.current.style.transform = 'translate3d(0px, 0px, 0)';
      }
      setAutoSprintEngaged(false);
      const im = inputManagerRef.current;
      im?.setVirtualMoveAxes(0, 0);
      if (!sprintLockedRef.current) {
        im?.setVirtualActionState('sprint', false);
      }
    },
    [inputManagerRef]
  );

  const releaseStick = useCallback(() => {
    stickPointerId.current = null;
    stickTouchFallbackId.current = null;
    setStickActive(false);
    setFloatingOrigin(null);
    if (stickThumbRef.current) {
      stickThumbRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
    setSprintLocked(false);
    sprintLockedRef.current = false;
    setAutoSprintEngaged(false);
  }, []);

  return {
    stickPointerId,
    stickTouchFallbackId,
    stickCenterRef,
    stickThumbRef,
    stickActive,
    setStickActive,
    floatingOrigin,
    setFloatingOrigin,
    sprintLocked,
    setSprintLocked,
    sprintLockedRef,
    autoSprintEngaged,
    setAutoSprintEngaged,
    applyStickPosition,
    endStickByPointerId,
    releaseStick,
  };
}
