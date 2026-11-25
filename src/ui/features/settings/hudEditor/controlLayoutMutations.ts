import {
  cloneControlLayoutMap,
  cloneVehicleControlLayoutMap,
  DEFAULT_THREE_FINGER_ADS_POS,
  DEFAULT_THREE_FINGER_CONTROL_MAP,
  DEFAULT_THREE_FINGER_FIRE_POS,
  DEFAULT_TWO_FINGER_ADS_POS,
  DEFAULT_TWO_FINGER_CONTROL_MAP,
  DEFAULT_TWO_FINGER_FIRE_POS,
  DEFAULT_VEHICLE_CONTROL_MAP,
  TouchControlId,
  VehicleTouchControlId,
} from '@/src/schemas/settings.schema';
import { settingsStore } from '@/src/stores/settingsStore';
import { uiStore } from '@/src/stores/uiStore';
import {
  resolveActiveControlMap,
  resolveActiveVehicleControlMap,
} from '@/src/ui/features/hud/mobileHudLayoutEngine';

export function applyControlMoveToStore(
  controlId: TouchControlId,
  normX: number,
  normY: number
) {
  const state = settingsStore.getState();
  const input = state.input;
  const activeMap = cloneControlLayoutMap(resolveActiveControlMap(input));

  const x = Number(Math.max(0.05, Math.min(0.95, normX)).toFixed(2));
  const y = Number(Math.max(0.1, Math.min(0.92, normY)).toFixed(2));

  activeMap[controlId] = {
    ...activeMap[controlId],
    x,
    y,
  };

  const patch: Parameters<typeof state.updateInput>[0] = {
    touchControlProfile: 'custom',
    touchCustomLayout: activeMap,
  };

  if (controlId === 'fire_left') {
    patch.touchFirePosThreeFinger = { x, y };
  } else if (controlId === 'fire_right') {
    patch.touchFirePosTwoFinger = { x, y };
  } else if (controlId === 'ads') {
    patch.touchAdsPosTwoFinger = { x, y };
    patch.touchAdsPosThreeFinger = { x, y };
  }

  state.updateInput(patch);
}

export function applyVehicleControlMoveToStore(
  controlId: VehicleTouchControlId,
  normX: number,
  normY: number
) {
  const state = settingsStore.getState();
  const input = state.input;
  const activeMap = cloneVehicleControlLayoutMap(resolveActiveVehicleControlMap(input));

  const x = Number(Math.max(0.05, Math.min(0.95, normX)).toFixed(2));
  const y = Number(Math.max(0.12, Math.min(0.92, normY)).toFixed(2));

  activeMap[controlId] = {
    ...activeMap[controlId],
    x,
    y,
  };

  state.updateInput({
    touchVehicleLayout: activeMap,
  });
}

export function resetMobileControlSettingsToDefaults() {
  const state = settingsStore.getState();
  const profile = state.input.touchControlProfile;
  const isThree = profile === 'three_finger';
  state.updateInput({
    touchControlProfile: isThree ? 'three_finger' : 'two_finger',
    leftFireEnabled: isThree,
    rightFireEnabled: !isThree,
    touchSensitivity: 1.15,
    touchLookSmoothing: 0,
    touchJoystickScale: 1.0,
    touchDeadzone: 0.1,
    touchButtonScale: 1.0,
    touchFireButtonScale: 1.0,
    touchButtonOpacity: 0.72,
    touchFirePosTwoFinger: { ...DEFAULT_TWO_FINGER_FIRE_POS },
    touchFirePosThreeFinger: { ...DEFAULT_THREE_FINGER_FIRE_POS },
    touchAdsPosTwoFinger: { ...DEFAULT_TWO_FINGER_ADS_POS },
    touchAdsPosThreeFinger: { ...DEFAULT_THREE_FINGER_ADS_POS },
    touchCustomLayout: cloneControlLayoutMap(
      isThree ? DEFAULT_THREE_FINGER_CONTROL_MAP : DEFAULT_TWO_FINGER_CONTROL_MAP
    ),
    touchVehicleSteeringMode: 'buttons',
    touchVehicleLeftHanded: false,
    touchVehicleButtonScale: 1.0,
    touchVehicleButtonOpacity: 0.78,
    touchVehicleLayout: cloneVehicleControlLayoutMap(DEFAULT_VEHICLE_CONTROL_MAP),
    touchFireOffsetX: 0,
    touchFireOffsetY: 0,
    touchAdsOffsetX: 0,
    touchAdsOffsetY: 0,
  });
  uiStore
    .getState()
    .showToast('Mobile Controls Reset', 'Infantry and Vehicle HUD layouts restored to defaults.', 'info');
}
