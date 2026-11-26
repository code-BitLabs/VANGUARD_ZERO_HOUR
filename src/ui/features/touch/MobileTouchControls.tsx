import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExtendedInputAction, InputManager } from '@/src/engine/input/InputManager';
import { HudSnapshot, SquadCommandSource, SquadOrderType } from '@/src/schemas/events.schema';
import { useMissionSelectionStore } from '@/src/stores/missionSelectionStore';
import { useSettingsStore } from '@/src/stores/settingsStore';
import { uiStore, useUIStore } from '@/src/stores/uiStore';
import { useViewportMode } from '@/src/ui/app/useViewportMode';
import {
  computeMobileHudLayout,
  computeMobileSquadStripRect,
  computeMobileVehicleHudLayout,
} from '@/src/ui/features/hud/mobileHudLayoutEngine';
import { MobileSquadCommandStrip } from '@/src/ui/features/hud/MobileSquadCommandStrip';
import { MobileVehicleControlsOverlay } from './MobileVehicleControlsOverlay';
import { MobileWeaponActionBar } from './MobileWeaponActionBar';
import { MobileLookZone } from './MobileLookZone';
import { MobileMovementPad } from './MobileMovementPad';
import { MobileContextPrompts } from './MobileContextPrompts';
import { MobileInfantryActionButtons } from './MobileInfantryActionButtons';
import {
  resolveStickVector,
  resolveWheelSteer,
  shouldEngageAutoSprint,
} from './touchGestureMath';

function isInteractiveTouchTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest('button, a, input, select, textarea, [role="button"], [data-touch-interactive]') !==
      null
  );
}

interface MobileTouchControlsProps {
  inputManager: InputManager | null;
  hud: HudSnapshot;
  onIssueSquadCommand?: (
    order: SquadOrderType,
    source: SquadCommandSource,
    operatorId?: string
  ) => void;
}

export const MobileTouchControls = React.memo(function MobileTouchControls({
  inputManager,
  hud,
  onIssueSquadCommand,
}: MobileTouchControlsProps) {
  const inputSettings = useSettingsStore((s) => s.input);
  const {
    touchControlProfile,
    touchDeadzone,
    touchButtonOpacity: touchOpacity,
    touchVehicleButtonOpacity: vehicleOpacity,
    autoSprint,
    touchAutoSprintThreshold: autoSprintThreshold,
    touchManualSprintButton,
    touchAdsMode,
    touchFireBehavior,
  } = inputSettings;

  const hasSeenVehicleHint = useMissionSelectionStore((s) => s.hasSeenVehicleControlHint);
  const markVehicleHintSeen = useMissionSelectionStore((s) => s.markVehicleControlHintSeen);

  const viewport = useViewportMode();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const stickBaseRef = useRef<HTMLDivElement | null>(null);

  // Refs for latest reactive values so window-level multi-touch listeners never go stale or detach mid-gesture
  const inputManagerRef = useRef<InputManager | null>(inputManager);
  const inVehicleRef = useRef<boolean>(hud.inVehicle);
  const touchDeadzoneRef = useRef<number>(touchDeadzone);
  const autoSprintRef = useRef<boolean>(autoSprint);
  const autoSprintThresholdRef = useRef<number>(autoSprintThreshold);

  const stickPointerId = useRef<number | null>(null);
  const stickTouchFallbackId = useRef<number | null>(null);
  const stickCenterRef = useRef<{ x: number; y: number; radius: number }>({ x: 0, y: 0, radius: 52 });
  const stickThumbRef = useRef<HTMLDivElement | null>(null);
  const wheelDiscRef = useRef<HTMLDivElement | null>(null);
  const [stickActive, setStickActive] = useState(false);
  const [floatingOrigin, setFloatingOrigin] = useState<{ left: number; top: number } | null>(null);
  const [sprintLocked, setSprintLocked] = useState(false);
  const sprintLockedRef = useRef(false);
  const [autoSprintEngaged, setAutoSprintEngaged] = useState(false);
  const [adsToggled, setAdsToggled] = useState(false);
  const adsToggledRef = useRef(false);
  const [tacticalOpen, setTacticalOpenState] = useState(false);
  const tacticalOverviewOpen = useUIStore((s) => s.tacticalOverviewOpen);

  const setTacticalOpen = useCallback((nextOrUpdater: boolean | ((prev: boolean) => boolean)) => {
    setTacticalOpenState((prev) => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
      queueMicrotask(() => {
        uiStore.getState().setTacticalKitOpen(next);
      });
      return next;
    });
  }, []);

  useEffect(() => {
    if (tacticalOverviewOpen) {
      setTacticalOpenState(false);
    }
  }, [tacticalOverviewOpen]);

  useEffect(() => {
    return () => {
      uiStore.getState().setTacticalKitOpen(false);
    };
  }, []);

  useEffect(() => {
    inputManagerRef.current = inputManager;
    inVehicleRef.current = hud.inVehicle;
    touchDeadzoneRef.current = touchDeadzone;
    autoSprintRef.current = autoSprint;
    autoSprintThresholdRef.current = autoSprintThreshold;
  }, [inputManager, hud.inVehicle, touchDeadzone, autoSprint, autoSprintThreshold]);

  useEffect(() => {
    sprintLockedRef.current = sprintLocked;
  }, [sprintLocked]);

  useEffect(() => {
    adsToggledRef.current = adsToggled;
  }, [adsToggled]);

  useEffect(() => {
    if (touchAdsMode === 'toggle') return;
    if (!adsToggledRef.current) return;
    adsToggledRef.current = false;
    setAdsToggled(false);
    inputManagerRef.current?.setVirtualActionState('ads', false);
  }, [touchAdsMode]);

  const lookPointerId = useRef<number | null>(null);
  const lookLastPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const fireLookPointerId = useRef<number | null>(null);
  const fireLookStartPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const fireLookLastPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const fireLookDragEngaged = useRef<boolean>(false);

  const lastHandledMoveEvent = useRef<Event | null>(null);
  const heldButtonPointers = useRef<Map<number, ExtendedInputAction[]>>(new Map());
  const heldFireSides = useRef<Map<number, 'left' | 'right'>>(new Map());
  const [heldActionsUi, setHeldActionsUi] = useState<Set<ExtendedInputAction>>(new Set());
  const [firingSidesUi, setFiringSidesUi] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  // Vehicle multi-touch pointer ownership maps (independent of lookPointerId)
  const vehSteerPointers = useRef<Map<number, 'left' | 'right'>>(new Map());
  const vehPedalPointers = useRef<Map<number, 'gas' | 'brakeReverse' | 'handbrake'>>(new Map());
  const wheelPointerId = useRef<number | null>(null);
  const wheelCenterRef = useRef<{ x: number; y: number; radius: number }>({ x: 0, y: 0, radius: 56 });
  const [vehUiState, setVehUiState] = useState<{
    steerLeft: boolean;
    steerRight: boolean;
    gas: boolean;
    brakeReverse: boolean;
    handbrake: boolean;
  }>({
    steerLeft: false,
    steerRight: false,
    gas: false,
    brakeReverse: false,
    handbrake: false,
  });

  const c4DeployedCount = hud.ordnance?.c4Deployed ?? 0;

  // Compute unified collision-free layout only when viewport, touch settings, or HUD slots actually change
  const layout = useMemo(
    () =>
      computeMobileHudLayout(
        inputSettings,
        {
          width: viewport.width,
          height: viewport.height,
          safeTop: viewport.safeTop,
          safeBottom: viewport.safeBottom,
          safeLeft: viewport.safeLeft,
          safeRight: viewport.safeRight,
        },
        {
          inVehicle: hud.inVehicle,
          grenadeCount: hud.grenades,
          c4DeployedCount,
        }
      ),
    [
      inputSettings,
      viewport.width,
      viewport.height,
      viewport.safeTop,
      viewport.safeBottom,
      viewport.safeLeft,
      viewport.safeRight,
      hud.inVehicle,
      hud.grenades,
      c4DeployedCount,
    ]
  );

  const vehicleLayout = useMemo(
    () =>
      computeMobileVehicleHudLayout(inputSettings, {
        width: viewport.width,
        height: viewport.height,
        safeTop: viewport.safeTop,
        safeBottom: viewport.safeBottom,
        safeLeft: viewport.safeLeft,
        safeRight: viewport.safeRight,
      }),
    [
      inputSettings,
      viewport.width,
      viewport.height,
      viewport.safeTop,
      viewport.safeBottom,
      viewport.safeLeft,
      viewport.safeRight,
    ]
  );

  const squadStripRect = useMemo(() => computeMobileSquadStripRect(layout), [layout]);

  const stickRect = layout.controls.move_joystick;
  const fireLeftRect = layout.controls.fire_left;
  const fireRightRect = layout.controls.fire_right;
  const adsRect = layout.controls.ads;
  const reloadRect = layout.controls.reload;
  const crouchRect = layout.controls.crouch;
  const jumpRect = layout.controls.jump;
  const weaponBarRect = layout.controls.weapon_bar;

  const padSize = stickRect.width;
  const knobSize = Math.round(padSize * 0.4);

  const syncUiHeldSet = useCallback(() => {
    const next = new Set<ExtendedInputAction>();
    for (const actions of heldButtonPointers.current.values()) {
      for (const a of actions) next.add(a);
    }
    setHeldActionsUi(next);

    let left = false;
    let right = false;
    for (const side of heldFireSides.current.values()) {
      if (side === 'left') left = true;
      if (side === 'right') right = true;
    }
    setFiringSidesUi({ left, right });
  }, []);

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
  }, []);

  const releaseAllVirtual = useCallback(() => {
    stickPointerId.current = null;
    stickTouchFallbackId.current = null;
    lookPointerId.current = null;
    fireLookPointerId.current = null;
    fireLookDragEngaged.current = false;
    wheelPointerId.current = null;
    vehSteerPointers.current.clear();
    vehPedalPointers.current.clear();
    setVehUiState({
      steerLeft: false,
      steerRight: false,
      gas: false,
      brakeReverse: false,
      handbrake: false,
    });
    setStickActive(false);
    setFloatingOrigin(null);
    if (stickThumbRef.current) {
      stickThumbRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    }
    if (wheelDiscRef.current) {
      wheelDiscRef.current.style.transform = 'rotate(0deg)';
    }
    setSprintLocked(false);
    sprintLockedRef.current = false;
    setAutoSprintEngaged(false);
    setAdsToggled(false);
    adsToggledRef.current = false;

    const im = inputManagerRef.current;
    if (im) {
      im.setVirtualMoveAxes(0, 0);
      im.clearVirtualVehicleInputs();
      im.setVirtualActionState('sprint', false);
      im.setVirtualActionState('fire', false);
      im.setVirtualActionState('ads', false);
      im.setVirtualActionState('jump', false);
      im.setVirtualActionState('crouch', false);
    }
    heldButtonPointers.current.clear();
    heldFireSides.current.clear();
    setHeldActionsUi(new Set());
    setFiringSidesUi({ left: false, right: false });
  }, []);

  const applyStickPosition = useCallback((clientX: number, clientY: number) => {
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
  }, []);

  const endStickByPointerId = useCallback((pointerId: number) => {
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
  }, []);

  const applyWheelPosition = useCallback((clientX: number) => {
    const { x: cx, radius } = wheelCenterRef.current;
    const effective = resolveWheelSteer(clientX - cx, radius);
    if (wheelDiscRef.current) {
      wheelDiscRef.current.style.transform = `rotate(${Math.round(effective * 65)}deg)`;
    }
    inputManagerRef.current?.setVirtualVehicleSteerAxis(effective);
  }, []);

  const endWheelByPointerId = useCallback((pointerId: number) => {
    if (wheelPointerId.current !== pointerId) return;
    wheelPointerId.current = null;
    if (wheelDiscRef.current) {
      wheelDiscRef.current.style.transform = 'rotate(0deg)';
    }
    inputManagerRef.current?.setVirtualVehicleSteerAxis(0);
  }, []);

  const startLookGesture = useCallback((pointerId: number, clientX: number, clientY: number) => {
    lookPointerId.current = pointerId;
    lookLastPos.current = { x: clientX, y: clientY };
  }, []);

  const moveLookByPointerId = useCallback((pointerId: number, clientX: number, clientY: number) => {
    if (lookPointerId.current !== pointerId) return;
    const dx = clientX - lookLastPos.current.x;
    const dy = clientY - lookLastPos.current.y;
    lookLastPos.current = { x: clientX, y: clientY };
    if (dx !== 0 || dy !== 0) {
      inputManagerRef.current?.addVirtualLookDelta(dx, dy);
    }
  }, []);

  const endLookByPointerId = useCallback((pointerId: number) => {
    if (lookPointerId.current !== pointerId) return;
    lookPointerId.current = null;
  }, []);

  const moveFireLookByPointerId = useCallback((pointerId: number, clientX: number, clientY: number) => {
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
  }, []);

  const endHoldByPointerId = useCallback(
    (pointerId: number) => {
      if (fireLookPointerId.current === pointerId) {
        fireLookPointerId.current = null;
        fireLookDragEngaged.current = false;
      }
      const actions = heldButtonPointers.current.get(pointerId);
      heldFireSides.current.delete(pointerId);
      if (!actions) {
        syncUiHeldSet();
        return;
      }
      heldButtonPointers.current.delete(pointerId);
      const im = inputManagerRef.current;
      for (const a of actions) {
        if (a === 'ads' && adsToggledRef.current) continue;
        const stillHeldByAnotherPointer = Array.from(heldButtonPointers.current.values()).some((arr) =>
          arr.includes(a)
        );
        if (!stillHeldByAnotherPointer) {
          im?.setVirtualActionState(a, false);
        }
      }
      syncUiHeldSet();
    },
    [syncUiHeldSet]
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

  // Subscribe to InputManager virtual input resets (pause, death, restart, blur)
  useEffect(() => {
    if (!inputManager) return;
    return inputManager.onVirtualInputsCleared(() => {
      stickPointerId.current = null;
      stickTouchFallbackId.current = null;
      lookPointerId.current = null;
      fireLookPointerId.current = null;
      fireLookDragEngaged.current = false;
      wheelPointerId.current = null;
      vehSteerPointers.current.clear();
      vehPedalPointers.current.clear();
      heldButtonPointers.current.clear();
      heldFireSides.current.clear();
      setVehUiState({
        steerLeft: false,
        steerRight: false,
        gas: false,
        brakeReverse: false,
        handbrake: false,
      });
      setStickActive(false);
      setFloatingOrigin(null);
      if (stickThumbRef.current) {
        stickThumbRef.current.style.transform = 'translate3d(0px, 0px, 0)';
      }
      if (wheelDiscRef.current) {
        wheelDiscRef.current.style.transform = 'rotate(0deg)';
      }
      setSprintLocked(false);
      sprintLockedRef.current = false;
      setAutoSprintEngaged(false);
      setAdsToggled(false);
      adsToggledRef.current = false;
      setHeldActionsUi(new Set());
      setFiringSidesUi({ left: false, right: false });
    });
  }, [inputManager]);

  // Global window pointer tracking + deduplicated TouchEvent fallback for mobile screen-edge gestures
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
        if (t.clientX <= window.innerWidth * 0.42) {
          stickTouchFallbackId.current = t.identifier;
          stickCenterRef.current = {
            x: t.clientX,
            y: t.clientY,
            radius: Math.max(44, padSize * 0.44),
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
  }, [
    applyStickPosition,
    applyWheelPosition,
    endHoldByPointerId,
    endLookByPointerId,
    endStickByPointerId,
    endVehiclePointerId,
    moveFireLookByPointerId,
    moveLookByPointerId,
    releaseAllVirtual,
  ]);

  // Clear all active inputs if player dies or switches vehicle state
  useEffect(() => {
    if (hud.health <= 0) {
      releaseAllVirtual();
    }
  }, [hud.health, releaseAllVirtual]);

  useEffect(() => {
    releaseAllVirtual();
    setTacticalOpen(false);
  }, [hud.inVehicle, releaseAllVirtual]);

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
    } catch {
      // Synthetic pointer events in tests may not support pointer capture
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const radius = Math.max(44, Math.min(rect.width || padSize, rect.height || padSize) * 0.44);
    const cx = rect.width > 0 ? rect.left + rect.width / 2 : stickRect.centerX;
    const cy = rect.height > 0 ? rect.top + rect.height / 2 : stickRect.centerY;
    stickCenterRef.current = { x: cx, y: cy, radius };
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
      } catch {
        // Ignore
      }
      startLookGesture(e.pointerId, e.clientX, e.clientY);
      return;
    }

    if (e.pointerId === lookPointerId.current) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture limitations
    }
    const halfPad = padSize / 2;
    const radius = Math.max(44, padSize * 0.44);

    // FND-14 Fix: If the player touches inside or near the visible joystick ring (within 1.45x radius),
    // keep the joystick base anchored at its default center so tapping Left/Right/Up/Down on the stick
    // immediately produces directional movement without requiring a second drag!
    const distFromDefaultBase = Math.hypot(
      e.clientX - stickRect.centerX,
      e.clientY - stickRect.centerY
    );
    if (distFromDefaultBase <= radius * 1.45) {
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
      } catch {
        // Ignore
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
    } catch {
      // Ignore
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
    } catch {
      // Ignore
    }
    endLookByPointerId(e.pointerId);
  };

  const startHoldActions = (
    e: React.PointerEvent<HTMLButtonElement>,
    actions: ExtendedInputAction[],
    fireSide?: 'left' | 'right'
  ) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    heldButtonPointers.current.set(e.pointerId, actions);
    if (fireSide) {
      heldFireSides.current.set(e.pointerId, fireSide);
      if (fireSide === 'right' && !inVehicleRef.current) {
        fireLookPointerId.current = e.pointerId;
        fireLookStartPos.current = { x: e.clientX, y: e.clientY };
        fireLookLastPos.current = { x: e.clientX, y: e.clientY };
        fireLookDragEngaged.current = false;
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
    } catch {
      // Ignore
    }
    endHoldByPointerId(e.pointerId);
  };

  // Vehicle Steering & Pedal Multitouch Handlers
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
    } catch {
      // Ignore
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
    } catch {
      // Ignore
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
    } catch {
      // Ignore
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
    } catch {
      // Ignore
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
    } catch {
      // Ignore
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.width > 0 ? rect.left + rect.width / 2 : vehicleLayout.controls.veh_steer_left.centerX;
    const cy = rect.height > 0 ? rect.top + rect.height / 2 : vehicleLayout.controls.veh_steer_left.centerY;
    const radius = Math.max(48, (rect.width || 120) / 2);
    wheelCenterRef.current = { x: cx, y: cy, radius };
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
    } catch {
      // Ignore
    }
    endWheelByPointerId(e.pointerId);
  };

  const fireTapAction = (e: React.PointerEvent<HTMLButtonElement>, action: ExtendedInputAction) => {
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

  const fireActions: ExtendedInputAction[] =
    touchFireBehavior === 'ads_on_fire' && !hud.inVehicle ? ['ads', 'fire'] : ['fire'];

  const isFiring = heldActionsUi.has('fire');
  const isLeftFiring = firingSidesUi.left || (isFiring && !fireRightRect.visible);
  const isRightFiring = firingSidesUi.right || (isFiring && !fireLeftRect.visible);
  const showAdsActive = adsToggled || heldActionsUi.has('ads') || hud.isAds;

  const leftFireTestId = fireRightRect.visible ? 'touch-btn-fire-left' : 'touch-btn-fire';

  const effectiveOpacity = hud.inVehicle
    ? Math.max(0.35, Math.min(0.95, vehicleOpacity ?? touchOpacity))
    : Math.max(0.35, Math.min(0.95, touchOpacity));

  return (
    <div
      ref={rootRef}
      data-testid="mobile-touch-controls"
      data-viewport={`${layout.viewportWidth}x${layout.viewportHeight}`}
      data-control-profile={touchControlProfile}
      data-vehicle-mode={hud.inVehicle ? 'true' : 'false'}
      data-left-fire-enabled={fireLeftRect.visible ? 'true' : 'false'}
      data-right-fire-enabled={fireRightRect.visible ? 'true' : 'false'}
      className="fixed inset-0 z-20 pointer-events-none select-none touch-none touch-none-surface"
      style={{
        opacity: effectiveOpacity,
        touchAction: 'none',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* VEHICLE MODE: PUBG Mobile-Inspired Dedicated Driving HUD */}
      {hud.inVehicle ? (
        <MobileVehicleControlsOverlay
          hud={hud}
          vehicleLayout={vehicleLayout}
          hasSeenVehicleHint={hasSeenVehicleHint}
          markVehicleHintSeen={markVehicleHintSeen}
          wheelDiscRef={wheelDiscRef}
          vehUiState={vehUiState}
          isFiring={isFiring}
          handleLookPointerDown={handleLookPointerDown}
          handleLookPointerMove={handleLookPointerMove}
          handleLookPointerEnd={handleLookPointerEnd}
          handleWheelDown={handleWheelDown}
          handleWheelMove={handleWheelMove}
          handleWheelUp={handleWheelUp}
          handleVehSteerDown={handleVehSteerDown}
          handleVehSteerUp={handleVehSteerUp}
          handleVehPedalDown={handleVehPedalDown}
          handleVehPedalUp={handleVehPedalUp}
          startHoldActions={startHoldActions}
          endHoldActions={endHoldActions}
          fireTapAction={fireTapAction}
        />
      ) : (
        /* INFANTRY MODE: 8-Way Immediate Analog Stick + 360° Look + Claw/Thumb Fire + 1-Tap RPG Bar */
        <>
          <MobileLookZone
            onPointerDown={handleLookPointerDown}
            onPointerMove={handleLookPointerMove}
            onPointerEnd={handleLookPointerEnd}
          />

          <MobileMovementPad
            moveZoneTopPx={layout.leftMoveZoneTopPx}
            stickRect={stickRect}
            padSize={padSize}
            knobSize={knobSize}
            floatingOrigin={floatingOrigin}
            stickActive={stickActive}
            autoSprintEngaged={autoSprintEngaged}
            sprintLocked={sprintLocked}
            isSprinting={hud.isSprinting}
            showManualSprintButton={touchManualSprintButton}
            stickBaseRef={stickBaseRef}
            stickThumbRef={stickThumbRef}
            onMoveZonePointerDown={handleLeftZonePointerDown}
            onStickPointerDown={handleStickPointerDown}
            onStickPointerMove={handleStickPointerMove}
            onStickPointerEnd={handleStickPointerEnd}
            onSprintToggle={(e) => {
              e.stopPropagation();
              const next = !sprintLocked;
              setSprintLocked(next);
              sprintLockedRef.current = next;
              inputManager?.setVirtualActionState('sprint', next);
            }}
          />

          <MobileContextPrompts
            bottomPx={Math.max(66, layout.viewportHeight - weaponBarRect.top + 8)}
            nukePendingConfirmSec={hud.ordnance?.nukePendingConfirmSec ?? 0}
            interactPrompt={hud.interactPrompt}
            onConfirmNuke={(e) => fireTapAction(e, 'confirmNuke')}
            onCancelNuke={(e) => fireTapAction(e, 'cancelNuke')}
            onInteract={(e) => fireTapAction(e, 'interact')}
          />

          <MobileInfantryActionButtons
            controlProfile={touchControlProfile}
            fireLeftRect={fireLeftRect}
            fireRightRect={fireRightRect}
            adsRect={adsRect}
            reloadRect={reloadRect}
            crouchRect={crouchRect}
            jumpRect={jumpRect}
            leftFireTestId={leftFireTestId}
            isLeftFiring={isLeftFiring}
            isRightFiring={isRightFiring}
            showAdsActive={showAdsActive}
            isCrouchHeld={heldActionsUi.has('crouch') || hud.isCrouching}
            isJumpHeld={heldActionsUi.has('jump')}
            ammoInMag={hud.ammoInMag}
            isReloading={hud.isReloading}
            canVault={hud.canVault}
            onFireLeftDown={(e) => startHoldActions(e, fireActions, 'left')}
            onFireRightDown={(e) => startHoldActions(e, fireActions, 'right')}
            onFireRightMove={(e) => {
              if (fireLookPointerId.current === e.pointerId) {
                e.stopPropagation();
                moveFireLookByPointerId(e.pointerId, e.clientX, e.clientY);
              }
            }}
            onFireUp={endHoldActions}
            onAdsDown={handleAdsPointerDown}
            onAdsUp={handleAdsPointerEnd}
            onReloadDown={(e) => fireTapAction(e, 'reload')}
            onCrouchDown={(e) => startHoldActions(e, ['crouch'])}
            onCrouchUp={endHoldActions}
            onJumpDown={(e) => startHoldActions(e, ['jump'])}
            onJumpUp={endHoldActions}
          />

          {/* Bottom-Center Tactical Weapon, 1-Tap RPG & Ordnance Bar */}
          <MobileWeaponActionBar
            weaponBarRect={weaponBarRect}
            hud={hud}
            tacticalOpen={tacticalOpen}
            setTacticalOpen={setTacticalOpen}
            fireTapAction={fireTapAction}
            handleRpgQuickEquip={handleRpgQuickEquip}
            onQueueWeaponSlot={(slot) => inputManager?.queueWeaponSlot(slot)}
            onCycleWeapon={(delta) => inputManager?.cycleWeapon(delta)}
          />

          {onIssueSquadCommand && (
            <MobileSquadCommandStrip
              hud={hud}
              stripRect={squadStripRect}
              onIssueCommand={(order, source, opId) => onIssueSquadCommand(order, source, opId)}
            />
          )}
        </>
      )}
    </div>
  );
});
