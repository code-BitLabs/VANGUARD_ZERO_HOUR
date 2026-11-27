import { ignoreSafely } from '@/src/core/safeIgnore';
import type { ExtendedInputAction, InputManager } from '@/src/engine/input/InputManager';
import type { HudSnapshot } from '@/src/schemas/events.schema';
import type { TouchAdsMode } from '@/src/schemas/settings.schema';
import type { ComputedTouchControlRect } from '@/src/ui/features/hud/mobileHudLayoutEngine';
import {
  keepsStickBaseAnchored,
  resolveBoxCenter,
  resolveLayoutStickRadius,
  resolveStickHitRadius,
} from '@/src/ui/features/touch/touchControlMath';
import { isInteractiveTouchTarget } from '@/src/ui/features/touch/touchTargets';
import type { HeldVirtualActions } from '@/src/ui/features/touch/useHeldVirtualActions';
import type { LookGesture } from '@/src/ui/features/touch/useLookGesture';
import type { StickGesture } from '@/src/ui/features/touch/useStickGesture';

export interface TouchPointerHandlerDeps {
  inputManager: InputManager | null;
  hud: HudSnapshot;
  inVehicleRef: React.MutableRefObject<boolean>;
  touchAdsMode: TouchAdsMode;
  padSize: number;
  stickRect: ComputedTouchControlRect;
  stickBaseRef: React.RefObject<HTMLDivElement | null>;
  /** Set by the move handlers so the window bridge skips events already applied here. */
  lastHandledMoveEvent: React.MutableRefObject<Event | null>;
  stick: StickGesture;
  look: LookGesture;
  vehicle: {
    vehSteerPointers: React.MutableRefObject<Map<number, 'left' | 'right'>>;
    vehPedalPointers: React.MutableRefObject<Map<number, 'gas' | 'brakeReverse' | 'handbrake'>>;
    wheelPointerId: React.MutableRefObject<number | null>;
  };
  held: HeldVirtualActions;
  adsToggled: boolean;
  setAdsToggled: React.Dispatch<React.SetStateAction<boolean>>;
  adsToggledRef: React.MutableRefObject<boolean>;
}

/**
 * DOM pointer adapters for the infantry touch surfaces.
 *
 * These handlers own pointer capture, propagation stopping and the ordering of "capture → claim
 * the pointer → apply the gesture". Gesture state itself lives in the gesture hooks; this file
 * deliberately re-creates the handlers every render (like the original component) so they always
 * see the current props, settings and HUD values.
 */
export interface TouchPointerHandlers {
  handleStickPointerDown(e: React.PointerEvent<HTMLDivElement>): void;
  handleLeftZonePointerDown(e: React.PointerEvent<HTMLDivElement>): void;
  handleStickPointerMove(e: React.PointerEvent<HTMLDivElement>): void;
  handleStickPointerEnd(e: React.PointerEvent<HTMLDivElement>): void;
  handleLookPointerDown(e: React.PointerEvent<HTMLDivElement>): void;
  handleLookPointerMove(e: React.PointerEvent<HTMLDivElement>): void;
  handleLookPointerEnd(e: React.PointerEvent<HTMLDivElement>): void;
  startHoldActions(
    e: React.PointerEvent<HTMLButtonElement>,
    actions: ExtendedInputAction[],
    fireSide?: 'left' | 'right'
  ): void;
  endHoldActions(e: React.PointerEvent<HTMLButtonElement>): void;
  fireTapAction(e: React.PointerEvent<HTMLButtonElement>, action: ExtendedInputAction): void;
  handleRpgQuickEquip(e: React.PointerEvent<HTMLButtonElement>): void;
  handleAdsPointerDown(e: React.PointerEvent<HTMLButtonElement>): void;
  handleAdsPointerEnd(e: React.PointerEvent<HTMLButtonElement>): void;
  /** Latches or releases the manual sprint lock and mirrors it into the engine. */
  handleSprintToggle(e: React.PointerEvent<HTMLButtonElement>): void;
}

export function useTouchPointerHandlers(deps: TouchPointerHandlerDeps): TouchPointerHandlers {
  const {
    inputManager,
    hud,
    inVehicleRef,
    touchAdsMode,
    padSize,
    stickRect,
    stickBaseRef,
    lastHandledMoveEvent,
    stick,
    look,
    vehicle,
    held,
    adsToggled,
    setAdsToggled,
    adsToggledRef,
  } = deps;

  const {
    stickPointerId,
    stickCenterRef,
    applyStickPosition,
    endStickByPointerId,
    setStickActive,
    setFloatingOrigin,
  } = stick;
  const {
    lookPointerId,
    startLookGesture,
    moveLookByPointerId,
    endLookByPointerId,
    beginFireLook,
  } = look;
  const { vehSteerPointers, vehPedalPointers, wheelPointerId } = vehicle;
  const { heldButtonPointers, heldFireSides, syncUiHeldSet, endHoldByPointerId } = held;

  const startHoldActions = (
    e: React.PointerEvent<HTMLButtonElement>,
    actions: ExtendedInputAction[],
    fireSide?: 'left' | 'right'
  ) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (error) {
      ignoreSafely('touch:action-capture', error);
    }
    heldButtonPointers.current.set(e.pointerId, actions);
    if (fireSide) {
      heldFireSides.current.set(e.pointerId, fireSide);
      if (fireSide === 'right' && !inVehicleRef.current) {
        beginFireLook(e.pointerId, e.clientX, e.clientY);
      }
    }
    for (const a of actions) {
      inputManager?.setVirtualActionState(a, true);
    }
    syncUiHeldSet();
  };

  const endHoldActions = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!heldButtonPointers.current.has(e.pointerId)) return;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch (error) {
      ignoreSafely('touch:action-release', error);
    }
    endHoldByPointerId(e.pointerId);
  };

  const handleStickPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (
      e.pointerId === lookPointerId.current ||
      e.pointerId === wheelPointerId.current ||
      heldButtonPointers.current.has(e.pointerId) ||
      (stickPointerId.current !== null && stickPointerId.current !== e.pointerId)
    ) {
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (error) {
      ignoreSafely('touch:stick-capture', error);
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const radius = resolveStickHitRadius(rect.width, rect.height, padSize);
    const center = resolveBoxCenter(rect, stickRect);
    stickCenterRef.current = { x: center.x, y: center.y, radius };
    setFloatingOrigin(null);
    stickPointerId.current = e.pointerId;
    setStickActive(true);
    applyStickPosition(e.clientX, e.clientY);
  };

  const handleLeftZonePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (heldButtonPointers.current.has(e.pointerId)) return;
    if (isInteractiveTouchTarget(e.target) && e.target !== e.currentTarget) return;

    // If left joystick is already held by another finger, route a second finger to camera look
    if (
      stickPointerId.current !== null &&
      stickPointerId.current !== e.pointerId &&
      lookPointerId.current === null
    ) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch (error) {
        ignoreSafely('touch:look-capture', error);
      }
      startLookGesture(e.pointerId, e.clientX, e.clientY);
      return;
    }

    if (e.pointerId === lookPointerId.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (error) {
      ignoreSafely('touch:look-capture', error);
    }
    const halfPad = padSize / 2;
    const radius = resolveLayoutStickRadius(padSize);

    // FND-14 Fix: If the player touches inside or near the visible joystick ring (within 1.45x radius),
    // keep the joystick base anchored at its default center so tapping Left/Right/Up/Down on the stick
    // immediately produces directional movement without requiring a second drag!
    if (
      keepsStickBaseAnchored(
        e.clientX - stickRect.centerX,
        e.clientY - stickRect.centerY,
        radius
      )
    ) {
      stickCenterRef.current = { x: stickRect.centerX, y: stickRect.centerY, radius };
      setFloatingOrigin(null);
    } else {
      stickCenterRef.current = { x: e.clientX, y: e.clientY, radius };
      const headerHeight = stickBaseRef.current?.offsetTop ?? 0;
      setFloatingOrigin({ left: e.clientX - halfPad, top: e.clientY - halfPad - headerHeight });
    }

    stickPointerId.current = e.pointerId;
    setStickActive(true);
    applyStickPosition(e.clientX, e.clientY);
  };

  const handleStickPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    lastHandledMoveEvent.current = e.nativeEvent;
    if (e.pointerId === stickPointerId.current) {
      e.stopPropagation();
      applyStickPosition(e.clientX, e.clientY);
    } else if (e.pointerId === lookPointerId.current) {
      e.stopPropagation();
      moveLookByPointerId(e.pointerId, e.clientX, e.clientY);
    }
  };

  const handleStickPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId === stickPointerId.current) {
      e.stopPropagation();
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch (error) {
        ignoreSafely('touch:stick-release', error);
      }
      endStickByPointerId(e.pointerId);
    } else if (e.pointerId === lookPointerId.current) {
      e.stopPropagation();
      endLookByPointerId(e.pointerId);
    }
  };

  const handleLookPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (
      e.pointerId === stickPointerId.current ||
      e.pointerId === wheelPointerId.current ||
      heldButtonPointers.current.has(e.pointerId) ||
      vehSteerPointers.current.has(e.pointerId) ||
      vehPedalPointers.current.has(e.pointerId)
    ) {
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (error) {
      ignoreSafely('touch:look-capture', error);
    }
    startLookGesture(e.pointerId, e.clientX, e.clientY);
  };

  const handleLookPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    lastHandledMoveEvent.current = e.nativeEvent;
    if (lookPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    moveLookByPointerId(e.pointerId, e.clientX, e.clientY);
  };

  const handleLookPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch (error) {
      ignoreSafely('touch:look-release', error);
    }
    endLookByPointerId(e.pointerId);
  };

  const fireTapAction = (
    e: React.PointerEvent<HTMLButtonElement>,
    action: ExtendedInputAction
  ) => {
    e.stopPropagation();
    inputManager?.triggerVirtualActionPress(action);
  };

  const handleRpgQuickEquip = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!inputManager) return;
    if (hud.rpgEquipped) {
      if (hud.rpgAmmoInMag === 0 && hud.rpgReserveAmmo > 0) {
        inputManager.triggerVirtualActionPress('reload');
      } else {
        inputManager.queueWeaponSlot(1);
      }
    } else {
      inputManager.queueWeaponSlot(7);
    }
  };

  const handleAdsPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (touchAdsMode === 'hold') {
      startHoldActions(e, ['ads']);
      return;
    }
    const next = !adsToggled;
    setAdsToggled(next);
    adsToggledRef.current = next;
    inputManager?.setVirtualActionState('ads', next);
  };

  const handleAdsPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (touchAdsMode === 'hold') {
      endHoldActions(e);
    } else {
      e.stopPropagation();
    }
  };

  const handleSprintToggle = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const next = !stick.sprintLocked;
    stick.setSprintLocked(next);
    stick.sprintLockedRef.current = next;
    inputManager?.setVirtualActionState('sprint', next);
  };

  return {
    handleStickPointerDown,
    handleLeftZonePointerDown,
    handleStickPointerMove,
    handleStickPointerEnd,
    handleLookPointerDown,
    handleLookPointerMove,
    handleLookPointerEnd,
    startHoldActions,
    endHoldActions,
    fireTapAction,
    handleRpgQuickEquip,
    handleAdsPointerDown,
    handleAdsPointerEnd,
    handleSprintToggle,
  };
}
