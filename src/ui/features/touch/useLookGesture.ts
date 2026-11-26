import { useCallback, useRef } from 'react';
import type { InputManager } from '@/src/engine/input/InputManager';

type Vec2 = { x: number; y: number };

/**
 * Camera-look pointer ownership.
 *
 * Two independent look gestures exist: the dedicated look zone, and "fire-drag" look that only
 * engages once the finger has moved past a small dead zone. They are mutually exclusive per frame:
 * while a look-zone pointer is down, fire-drag look is ignored.
 *
 * State is refs rather than React state because the window-level pointer listeners read it on every
 * move and must never see a stale render value.
 */
export interface LookGesture {
  lookPointerId: React.MutableRefObject<number | null>;
  fireLookPointerId: React.MutableRefObject<number | null>;
  fireLookStartPos: React.MutableRefObject<Vec2>;
  fireLookLastPos: React.MutableRefObject<Vec2>;
  fireLookDragEngaged: React.MutableRefObject<boolean>;
  startLookGesture(pointerId: number, clientX: number, clientY: number): void;
  moveLookByPointerId(pointerId: number, clientX: number, clientY: number): void;
  endLookByPointerId(pointerId: number): void;
  beginFireLook(pointerId: number, clientX: number, clientY: number): void;
  moveFireLookByPointerId(pointerId: number, clientX: number, clientY: number): void;
  endFireLookByPointerId(pointerId: number): void;
  /** Clears every look pointer without touching other gesture families. */
  releaseLookPointers(): void;
}

export function useLookGesture(
  inputManagerRef: React.MutableRefObject<InputManager | null>
): LookGesture {
  const lookPointerId = useRef<number | null>(null);
  const lookLastPos = useRef<Vec2>({ x: 0, y: 0 });
  const fireLookPointerId = useRef<number | null>(null);
  const fireLookStartPos = useRef<Vec2>({ x: 0, y: 0 });
  const fireLookLastPos = useRef<Vec2>({ x: 0, y: 0 });
  const fireLookDragEngaged = useRef(false);

  const startLookGesture = useCallback((pointerId: number, clientX: number, clientY: number) => {
    lookPointerId.current = pointerId;
    lookLastPos.current = { x: clientX, y: clientY };
  }, []);

  const moveLookByPointerId = useCallback(
    (pointerId: number, clientX: number, clientY: number) => {
      if (lookPointerId.current !== pointerId) return;
      const dx = clientX - lookLastPos.current.x;
      const dy = clientY - lookLastPos.current.y;
      lookLastPos.current = { x: clientX, y: clientY };
      if (dx !== 0 || dy !== 0) {
        inputManagerRef.current?.addVirtualLookDelta(dx, dy);
      }
    },
    [inputManagerRef]
  );

  const endLookByPointerId = useCallback((pointerId: number) => {
    if (lookPointerId.current !== pointerId) return;
    lookPointerId.current = null;
  }, []);

  const beginFireLook = useCallback((pointerId: number, clientX: number, clientY: number) => {
    fireLookPointerId.current = pointerId;
    fireLookStartPos.current = { x: clientX, y: clientY };
    fireLookLastPos.current = { x: clientX, y: clientY };
    fireLookDragEngaged.current = false;
  }, []);

  const moveFireLookByPointerId = useCallback(
    (pointerId: number, clientX: number, clientY: number) => {
      if (fireLookPointerId.current !== pointerId) return;
      const dx = clientX - fireLookLastPos.current.x;
      const dy = clientY - fireLookLastPos.current.y;
      fireLookLastPos.current = { x: clientX, y: clientY };
      if (lookPointerId.current !== null) return;
      if (!fireLookDragEngaged.current) {
        const dist = Math.hypot(
          clientX - fireLookStartPos.current.x,
          clientY - fireLookStartPos.current.y
        );
        if (dist <= 4) return;
        fireLookDragEngaged.current = true;
      }
      if (dx !== 0 || dy !== 0) {
        inputManagerRef.current?.addVirtualLookDelta(dx, dy);
      }
    },
    [inputManagerRef]
  );

  const endFireLookByPointerId = useCallback((pointerId: number) => {
    if (fireLookPointerId.current !== pointerId) return;
    fireLookPointerId.current = null;
    fireLookDragEngaged.current = false;
  }, []);

  const releaseLookPointers = useCallback(() => {
    lookPointerId.current = null;
    fireLookPointerId.current = null;
    fireLookDragEngaged.current = false;
  }, []);

  return {
    lookPointerId,
    fireLookPointerId,
    fireLookStartPos,
    fireLookLastPos,
    fireLookDragEngaged,
    startLookGesture,
    moveLookByPointerId,
    endLookByPointerId,
    beginFireLook,
    moveFireLookByPointerId,
    endFireLookByPointerId,
    releaseLookPointers,
  };
}
