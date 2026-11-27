import React from 'react';
import { ExtendedInputAction, InputManager } from '@/src/engine/input/InputManager';
import { HudSnapshot, SquadCommandSource, SquadOrderType } from '@/src/schemas/events.schema';
import { useMissionSelectionStore } from '@/src/stores/missionSelectionStore';
import { useUIStore } from '@/src/stores/uiStore';
import { MobileSquadCommandStrip } from '@/src/ui/features/hud/MobileSquadCommandStrip';
import {
  resolveContextPromptBottomPx,
  resolveControlOpacity,
  resolveFireActions,
  resolveFiringDisplay,
  resolveKnobSize,
} from '@/src/ui/features/touch/touchControlMath';
import { useHeldVirtualActions } from '@/src/ui/features/touch/useHeldVirtualActions';
import { useTouchControlEnvironment } from '@/src/ui/features/touch/useTouchControlEnvironment';
import { useTouchControlLayout } from '@/src/ui/features/touch/useTouchControlLayout';
import {
  useTouchEngineResetSubscription,
  useTouchLifecycleResets,
} from '@/src/ui/features/touch/useTouchInputResets';
import { useTouchPointerBridge } from '@/src/ui/features/touch/useTouchPointerBridge';
import { useTouchPointerHandlers } from '@/src/ui/features/touch/useTouchPointerHandlers';
import { useVirtualInputRelease } from '@/src/ui/features/touch/useVirtualInputRelease';
import { useVehicleTouchHandlers } from '@/src/ui/features/touch/useVehicleTouchHandlers';
import { MobileVehicleControlsOverlay } from './MobileVehicleControlsOverlay';
import { useTacticalOverlay, useTouchAdsToggle } from './useTouchOverlayState';
import { useLookGesture } from './useLookGesture';
import { useStickGesture } from './useStickGesture';
import { useVehiclePointerInput } from './useVehiclePointerInput';
import { MobileWeaponActionBar } from './MobileWeaponActionBar';
import { MobileLookZone } from './MobileLookZone';
import { MobileMovementPad } from './MobileMovementPad';
import { MobileContextPrompts } from './MobileContextPrompts';
import { MobileInfantryActionButtons } from './MobileInfantryActionButtons';

interface MobileTouchControlsProps {
  inputManager: InputManager | null;
  hud: HudSnapshot;
  onIssueSquadCommand?: (
    order: SquadOrderType,
    source: SquadCommandSource,
    operatorId?: string
  ) => void;
}

/**
 * Mobile touch HUD orchestration.
 *
 * This component wires the gesture families together and lays them out; it does not implement
 * gesture bookkeeping itself. Responsibilities live in:
 * - `useStickGesture` / `useLookGesture` / `useVehiclePointerInput` — pointer ownership per family.
 * - `useHeldVirtualActions` — which pointer holds which virtual action, and the HUD mirror.
 * - `useVirtualInputRelease` — the single guaranteed "drop every touch input" path.
 * - `useTouchPointerBridge` — window pointer listeners and the TouchEvent fallback.
 * - `useTouchPointerHandlers` / `useVehicleTouchHandlers` — DOM adapters (capture, stopPropagation).
 * - `useTouchControlLayout` — collision-free HUD geometry.
 * - `touchControlMath` — pure ergonomics/opacity/label maths.
 */
export const MobileTouchControls = React.memo(function MobileTouchControls({
  inputManager,
  hud,
  onIssueSquadCommand,
}: MobileTouchControlsProps) {
  const {
    inputSettings,
    viewport,
    rootRef,
    stickBaseRef,
    wheelDiscRef,
    lastHandledMoveEvent,
    inputManagerRef,
    inVehicleRef,
    touchDeadzoneRef,
    autoSprintRef,
    autoSprintThresholdRef,
  } = useTouchControlEnvironment(inputManager, hud.inVehicle);
  const {
    touchControlProfile,
    touchButtonOpacity: touchOpacity,
    touchVehicleButtonOpacity: vehicleOpacity,
    touchManualSprintButton,
    touchAdsMode,
    touchFireBehavior,
  } = inputSettings;

  const hasSeenVehicleHint = useMissionSelectionStore((s) => s.hasSeenVehicleControlHint);
  const markVehicleHintSeen = useMissionSelectionStore((s) => s.markVehicleControlHintSeen);
  const tacticalOverviewOpen = useUIStore((s) => s.tacticalOverviewOpen);

  const stick = useStickGesture({
    inputManagerRef,
    inVehicleRef,
    touchDeadzoneRef,
    autoSprintRef,
    autoSprintThresholdRef,
  });
  const { adsToggled, setAdsToggled, adsToggledRef } = useTouchAdsToggle(
    touchAdsMode,
    inputManagerRef
  );
  const { tacticalOpen, setTacticalOpen } = useTacticalOverlay(tacticalOverviewOpen);
  const look = useLookGesture(inputManagerRef);
  const held = useHeldVirtualActions({
    inputManagerRef,
    adsToggledRef,
    endFireLookByPointerId: look.endFireLookByPointerId,
  });
  const vehicle = useVehiclePointerInput(inputManagerRef, wheelDiscRef);

  const c4DeployedCount = hud.ordnance?.c4Deployed ?? 0;
  const { layout, vehicleLayout, squadStripRect } = useTouchControlLayout({
    inputSettings,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
    safeTop: viewport.safeTop,
    safeBottom: viewport.safeBottom,
    safeLeft: viewport.safeLeft,
    safeRight: viewport.safeRight,
    inVehicle: hud.inVehicle,
    grenadeCount: hud.grenades,
    c4DeployedCount,
  });

  const stickRect = layout.controls.move_joystick;
  const fireLeftRect = layout.controls.fire_left;
  const fireRightRect = layout.controls.fire_right;
  const adsRect = layout.controls.ads;
  const reloadRect = layout.controls.reload;
  const crouchRect = layout.controls.crouch;
  const jumpRect = layout.controls.jump;
  const weaponBarRect = layout.controls.weapon_bar;

  const padSize = stickRect.width;
  const knobSize = resolveKnobSize(padSize);

  const { floatingOrigin, stickActive, autoSprintEngaged, sprintLocked } = stick;
  const { releaseStick, stickThumbRef } = stick;
  const { fireLookPointerId, moveFireLookByPointerId, releaseLookPointers } = look;
  const { heldActionsUi, firingSidesUi, clearHeldActions } = held;
  const { vehUiState, releaseVehiclePointers } = vehicle;

  const { resetLocalTouchState, releaseAllVirtual } = useVirtualInputRelease({
    inputManagerRef,
    adsToggledRef,
    setAdsToggled,
    clearHeldActions,
    releaseStick,
    releaseLookPointers,
    releaseVehiclePointers,
  });

  useTouchEngineResetSubscription({ inputManager, resetLocalTouchState });

  useTouchPointerBridge({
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
  });

  useTouchLifecycleResets({
    health: hud.health,
    inVehicle: hud.inVehicle,
    releaseAllVirtual,
    setTacticalOpen,
  });

  const handlers = useTouchPointerHandlers({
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
  });
  const vehicleHandlers = useVehicleTouchHandlers({ vehicle, vehicleLayout, lastHandledMoveEvent });

  const fireActions: ExtendedInputAction[] = resolveFireActions(touchFireBehavior, hud.inVehicle);
  const isFiring = heldActionsUi.has('fire');
  const { isLeftFiring, isRightFiring } = resolveFiringDisplay({
    heldFire: isFiring,
    leftFiringSide: firingSidesUi.left,
    rightFiringSide: firingSidesUi.right,
    leftFireVisible: fireLeftRect.visible,
    rightFireVisible: fireRightRect.visible,
  });
  const showAdsActive = adsToggled || heldActionsUi.has('ads') || hud.isAds;
  const leftFireTestId = fireRightRect.visible ? 'touch-btn-fire-left' : 'touch-btn-fire';
  const effectiveOpacity = resolveControlOpacity(hud.inVehicle, vehicleOpacity, touchOpacity);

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
          handleLookPointerDown={handlers.handleLookPointerDown}
          handleLookPointerMove={handlers.handleLookPointerMove}
          handleLookPointerEnd={handlers.handleLookPointerEnd}
          handleWheelDown={vehicleHandlers.handleWheelDown}
          handleWheelMove={vehicleHandlers.handleWheelMove}
          handleWheelUp={vehicleHandlers.handleWheelUp}
          handleVehSteerDown={vehicleHandlers.handleVehSteerDown}
          handleVehSteerUp={vehicleHandlers.handleVehSteerUp}
          handleVehPedalDown={vehicleHandlers.handleVehPedalDown}
          handleVehPedalUp={vehicleHandlers.handleVehPedalUp}
          startHoldActions={handlers.startHoldActions}
          endHoldActions={handlers.endHoldActions}
          fireTapAction={handlers.fireTapAction}
        />
      ) : (
        /* INFANTRY MODE: 8-Way Immediate Analog Stick + 360° Look + Claw/Thumb Fire + 1-Tap RPG Bar */
        <>
          <MobileLookZone
            onPointerDown={handlers.handleLookPointerDown}
            onPointerMove={handlers.handleLookPointerMove}
            onPointerEnd={handlers.handleLookPointerEnd}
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
            onMoveZonePointerDown={handlers.handleLeftZonePointerDown}
            onStickPointerDown={handlers.handleStickPointerDown}
            onStickPointerMove={handlers.handleStickPointerMove}
            onStickPointerEnd={handlers.handleStickPointerEnd}
            onSprintToggle={handlers.handleSprintToggle}
          />

          <MobileContextPrompts
            bottomPx={resolveContextPromptBottomPx(
              layout.viewportHeight,
              weaponBarRect.top
            )}
            nukePendingConfirmSec={hud.ordnance?.nukePendingConfirmSec ?? 0}
            interactPrompt={hud.interactPrompt}
            onConfirmNuke={(e) => handlers.fireTapAction(e, 'confirmNuke')}
            onCancelNuke={(e) => handlers.fireTapAction(e, 'cancelNuke')}
            onInteract={(e) => handlers.fireTapAction(e, 'interact')}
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
            onFireLeftDown={(e) => handlers.startHoldActions(e, fireActions, 'left')}
            onFireRightDown={(e) => handlers.startHoldActions(e, fireActions, 'right')}
            onFireRightMove={(e) => {
              if (fireLookPointerId.current === e.pointerId) {
                e.stopPropagation();
                moveFireLookByPointerId(e.pointerId, e.clientX, e.clientY);
              }
            }}
            onFireUp={handlers.endHoldActions}
            onAdsDown={handlers.handleAdsPointerDown}
            onAdsUp={handlers.handleAdsPointerEnd}
            onReloadDown={(e) => handlers.fireTapAction(e, 'reload')}
            onCrouchDown={(e) => handlers.startHoldActions(e, ['crouch'])}
            onCrouchUp={handlers.endHoldActions}
            onJumpDown={(e) => handlers.startHoldActions(e, ['jump'])}
            onJumpUp={handlers.endHoldActions}
          />

          {/* Bottom-Center Tactical Weapon, 1-Tap RPG & Ordnance Bar */}
          <MobileWeaponActionBar
            weaponBarRect={weaponBarRect}
            hud={hud}
            tacticalOpen={tacticalOpen}
            setTacticalOpen={setTacticalOpen}
            fireTapAction={handlers.fireTapAction}
            handleRpgQuickEquip={handlers.handleRpgQuickEquip}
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
