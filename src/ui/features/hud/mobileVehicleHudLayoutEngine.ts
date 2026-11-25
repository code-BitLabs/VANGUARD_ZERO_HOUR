import {
  DEFAULT_VEHICLE_CONTROL_MAP,
  InputSettings,
  LEFT_HANDED_VEHICLE_CONTROL_MAP,
  VehicleTouchControlId,
  VehicleTouchControlLayoutMap,
  TouchControlNodeConfig,
} from '@/src/schemas/settings.schema';
import { clamp } from '@/src/core/math/scalar';
export interface HudLayoutViewportInput {
  width: number;
  height: number;
  safeTop?: number;
  safeBottom?: number;
  safeLeft?: number;
  safeRight?: number;
}

export interface ComputedVehicleTouchControlRect {
  id: VehicleTouchControlId;
  label: string;
  shortLabel: string;
  visible: boolean;
  zIndex: number;
  minHitboxPx: number;
  priority: number;
  normalized: TouchControlNodeConfig;
  width: number;
  height: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  centerX: number;
  centerY: number;
}

export interface ComputedMobileVehicleHudLayout {
  viewportWidth: number;
  viewportHeight: number;
  safeBounds: {
    left: number;
    top: number;
    right: number;
    bottom: number;
  };
  topHudKeepOutBottomPx: number;
  steeringMode: 'buttons' | 'wheel';
  leftHanded: boolean;
  controls: Record<VehicleTouchControlId, ComputedVehicleTouchControlRect>;
  visibleControls: ComputedVehicleTouchControlRect[];
  collisionsResolved: number;
  overlappingPairs: Array<[VehicleTouchControlId, VehicleTouchControlId]>;
}

const VEHICLE_CONTROL_METADATA: Record<
  VehicleTouchControlId,
  {
    label: string;
    shortLabel: string;
    zIndex: number;
    minHitboxPx: number;
    priority: number;
  }
> = {
  veh_steer_left: {
    label: 'Steer Left / Wheel',
    shortLabel: 'LEFT',
    zIndex: 28,
    minHitboxPx: 58,
    priority: 10,
  },
  veh_steer_right: {
    label: 'Steer Right',
    shortLabel: 'RIGHT',
    zIndex: 28,
    minHitboxPx: 58,
    priority: 10,
  },
  veh_gas: {
    label: 'Gas / Accelerate Pedal',
    shortLabel: 'GAS',
    zIndex: 28,
    minHitboxPx: 58,
    priority: 10,
  },
  veh_brake_reverse: {
    label: 'Brake / Reverse Pedal',
    shortLabel: 'BRAKE/REV',
    zIndex: 27,
    minHitboxPx: 54,
    priority: 9,
  },
  veh_handbrake: {
    label: 'Handbrake / Drift',
    shortLabel: 'H-BRAKE',
    zIndex: 26,
    minHitboxPx: 46,
    priority: 7,
  },
  veh_fire: {
    label: 'Vehicle Roof Turret Fire',
    shortLabel: 'TURRET',
    zIndex: 27,
    minHitboxPx: 52,
    priority: 8,
  },
  veh_camera: {
    label: 'Cycle Vehicle Camera',
    shortLabel: 'CAM',
    zIndex: 26,
    minHitboxPx: 44,
    priority: 6,
  },
  veh_exit: {
    label: 'Exit Vehicle',
    shortLabel: 'EXIT',
    zIndex: 26,
    minHitboxPx: 48,
    priority: 8,
  },
};

export function resolveActiveVehicleControlMap(input: InputSettings): VehicleTouchControlLayoutMap {
  const fallback = input.touchVehicleLeftHanded
    ? LEFT_HANDED_VEHICLE_CONTROL_MAP
    : DEFAULT_VEHICLE_CONTROL_MAP;
  const custom = input.touchVehicleLayout ?? fallback;
  return {
    veh_steer_left: { ...(custom.veh_steer_left ?? fallback.veh_steer_left) },
    veh_steer_right: { ...(custom.veh_steer_right ?? fallback.veh_steer_right) },
    veh_gas: { ...(custom.veh_gas ?? fallback.veh_gas) },
    veh_brake_reverse: { ...(custom.veh_brake_reverse ?? fallback.veh_brake_reverse) },
    veh_handbrake: { ...(custom.veh_handbrake ?? fallback.veh_handbrake) },
    veh_fire: { ...(custom.veh_fire ?? fallback.veh_fire) },
    veh_camera: { ...(custom.veh_camera ?? fallback.veh_camera) },
    veh_exit: { ...(custom.veh_exit ?? fallback.veh_exit) },
  };
}

function updateVehicleRectFromCenter(
  rect: Pick<
    ComputedVehicleTouchControlRect,
    'width' | 'height' | 'centerX' | 'centerY' | 'left' | 'top' | 'right' | 'bottom'
  >,
  cx: number,
  cy: number,
  bounds: { left: number; top: number; right: number; bottom: number },
  minTopOverride?: number
): void {
  const halfW = rect.width / 2;
  const halfH = rect.height / 2;
  const minX = bounds.left + halfW;
  const maxX = Math.max(minX, bounds.right - halfW);
  const minY = (minTopOverride ?? bounds.top) + halfH;
  const maxY = Math.max(minY, bounds.bottom - halfH);

  const clampedCx = Math.round(clamp(cx, minX, maxX));
  const clampedCy = Math.round(clamp(cy, minY, maxY));

  rect.centerX = clampedCx;
  rect.centerY = clampedCy;
  rect.left = Math.round(clampedCx - halfW);
  rect.top = Math.round(clampedCy - halfH);
  rect.right = rect.left + rect.width;
  rect.bottom = rect.top + rect.height;
}

function doVehicleRectsOverlap(
  a: Pick<ComputedVehicleTouchControlRect, 'left' | 'top' | 'right' | 'bottom'>,
  b: Pick<ComputedVehicleTouchControlRect, 'left' | 'top' | 'right' | 'bottom'>,
  minGapPx = 0
): boolean {
  return !(
    a.right + minGapPx <= b.left ||
    a.left >= b.right + minGapPx ||
    a.bottom + minGapPx <= b.top ||
    a.top >= b.bottom + minGapPx
  );
}

/**
 * Authoritative layout engine for the PUBG Mobile-inspired VANGUARD Vehicle Driving HUD.
 * Supports Button Steering (Dedicated Left/Right arrows) or Virtual Steering Wheel mode,
 * Left-Handed preset (pedals on left, steering on right), per-control normalized positions/scales,
 * and automatic pairwise collision resolution.
 */
export function computeMobileVehicleHudLayout(
  input: InputSettings,
  viewport: HudLayoutViewportInput
): ComputedMobileVehicleHudLayout {
  const vw = Math.max(320, Math.round(viewport.width || 844));
  const vh = Math.max(240, Math.round(viewport.height || 390));

  const safeLeft = Math.max(12, Math.round(viewport.safeLeft ?? 12));
  const safeRight = Math.max(12, Math.round(viewport.safeRight ?? 12));
  const safeTop = Math.max(8, Math.round(viewport.safeTop ?? 8));
  const safeBottom = Math.max(14, Math.round(viewport.safeBottom ?? 14));

  const safeBounds = {
    left: safeLeft,
    top: safeTop,
    right: vw - safeRight,
    bottom: vh - safeBottom,
  };

  const isShortViewport = vh <= 360;
  const heightCompactFactor = clamp(vh / 390, 0.78, 1.08);
  const topHudKeepOutBottomPx = Math.round(safeTop + clamp(vh * 0.14, 44, 58));

  const activeMap = resolveActiveVehicleControlMap(input);
  const steeringMode = input.touchVehicleSteeringMode ?? 'buttons';
  const baseScale = (input.touchVehicleButtonScale ?? 1.0) * heightCompactFactor;

  const buildVehRect = (
    id: VehicleTouchControlId,
    width: number,
    height: number,
    visible: boolean
  ): ComputedVehicleTouchControlRect => {
    const meta = VEHICLE_CONTROL_METADATA[id];
    const node = activeMap[id];
    const scale = clamp(node.scale ?? 1.0, 0.7, 1.45);
    const finalW = Math.max(meta.minHitboxPx, Math.round(width * baseScale * scale));
    const finalH = Math.max(meta.minHitboxPx, Math.round(height * baseScale * scale));

    // In wheel mode, center the wheel between steer_left and steer_right x coordinates
    let rawCx = node.x * vw;
    const rawCy = node.y * vh;
    if (id === 'veh_steer_left' && steeringMode === 'wheel') {
      rawCx = ((activeMap.veh_steer_left.x + activeMap.veh_steer_right.x) * 0.5) * vw;
    }

    const rect: ComputedVehicleTouchControlRect = {
      id,
      label: id === 'veh_steer_left' && steeringMode === 'wheel' ? 'Steering Wheel' : meta.label,
      shortLabel: id === 'veh_steer_left' && steeringMode === 'wheel' ? 'WHEEL' : meta.shortLabel,
      visible,
      zIndex: meta.zIndex,
      minHitboxPx: meta.minHitboxPx,
      priority: meta.priority,
      normalized: { ...node },
      width: finalW,
      height: finalH,
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      centerX: 0,
      centerY: 0,
    };
    updateVehicleRectFromCenter(rect, rawCx, rawCy, safeBounds, topHudKeepOutBottomPx);
    return rect;
  };

  const steerW = steeringMode === 'wheel' ? 128 : 74;
  const steerH = steeringMode === 'wheel' ? 128 : 66;

  const controls: Record<VehicleTouchControlId, ComputedVehicleTouchControlRect> = {
    veh_steer_left: buildVehRect('veh_steer_left', steerW, steerH, true),
    veh_steer_right: buildVehRect('veh_steer_right', 74, 66, steeringMode === 'buttons'),
    veh_gas: buildVehRect('veh_gas', 66, 98, true),
    veh_brake_reverse: buildVehRect('veh_brake_reverse', 66, 64, true),
    veh_handbrake: buildVehRect('veh_handbrake', 54, 52, true),
    veh_fire: buildVehRect('veh_fire', 62, 62, true),
    veh_camera: buildVehRect('veh_camera', 54, 44, true),
    veh_exit: buildVehRect('veh_exit', 64, 44, true),
  };

  const crosshairBox = {
    left: Math.round(vw / 2 - 24),
    right: Math.round(vw / 2 + 24),
    top: Math.round(vh / 2 - 24),
    bottom: Math.round(vh / 2 + 24),
  };

  const visibleList = (Object.values(controls) as ComputedVehicleTouchControlRect[]).filter(
    (c) => c.visible
  );

  for (const ctrl of visibleList) {
    if (doVehicleRectsOverlap(ctrl, crosshairBox, 4)) {
      const pushDownY = crosshairBox.bottom + ctrl.height / 2 + 8;
      updateVehicleRectFromCenter(ctrl, ctrl.centerX, pushDownY, safeBounds, topHudKeepOutBottomPx);
    }
  }

  const minGapPx = isShortViewport ? 6 : 8;
  let collisionsResolved = 0;

  for (let iter = 0; iter < 18; iter++) {
    let anyMovedInPass = false;

    for (let i = 0; i < visibleList.length; i++) {
      for (let j = i + 1; j < visibleList.length; j++) {
        const a = visibleList[i];
        const b = visibleList[j];

        if (!doVehicleRectsOverlap(a, b, minGapPx)) continue;

        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left) + minGapPx;
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) + minGapPx;

        if (overlapX <= 0 || overlapY <= 0) continue;

        let dx = b.centerX - a.centerX;
        let dy = b.centerY - a.centerY;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
          dx = j % 2 === 0 ? -12 : 12;
          dy = 12;
        }

        let pushX = 0;
        let pushY = 0;
        if (overlapX < overlapY) {
          pushX = (dx >= 0 ? 1 : -1) * (overlapX + 1);
        } else {
          pushY = (dy >= 0 ? 1 : -1) * (overlapY + 1);
        }

        const totalPrio = a.priority + b.priority;
        const weightA = a.priority > b.priority ? 0.2 : a.priority < b.priority ? 0.8 : 0.5;
        const weightB = totalPrio > 0 ? 1 - weightA : 0.5;

        updateVehicleRectFromCenter(
          a,
          a.centerX - pushX * weightA,
          a.centerY - pushY * weightA,
          safeBounds,
          topHudKeepOutBottomPx
        );
        updateVehicleRectFromCenter(
          b,
          b.centerX + pushX * weightB,
          b.centerY + pushY * weightB,
          safeBounds,
          topHudKeepOutBottomPx
        );

        collisionsResolved++;
        anyMovedInPass = true;
      }
    }

    if (!anyMovedInPass) break;
  }

  const overlappingPairs: Array<[VehicleTouchControlId, VehicleTouchControlId]> = [];
  for (let i = 0; i < visibleList.length; i++) {
    for (let j = i + 1; j < visibleList.length; j++) {
      if (doVehicleRectsOverlap(visibleList[i], visibleList[j], 0)) {
        overlappingPairs.push([visibleList[i].id, visibleList[j].id]);
      }
    }
  }

  return {
    viewportWidth: vw,
    viewportHeight: vh,
    safeBounds,
    topHudKeepOutBottomPx,
    steeringMode,
    leftHanded: Boolean(input.touchVehicleLeftHanded),
    controls,
    visibleControls: visibleList,
    collisionsResolved,
    overlappingPairs,
  };
}
