/**
 * Pure layout/ergonomics maths for the mobile touch HUD.
 *
 * Every value here is derived from props, layout rects and settings only — no React, DOM or
 * InputManager state — so the same numbers the component renders can be unit-tested directly.
 * Thresholds are named because they encode the ergonomics contract (44px minimum target, the
 * FND-14 stick anchor corridor, the left-42% movement fallback, opacity clamp).
 */

/** Smallest accepted touch target, regardless of layout scaling. */
export const MIN_TOUCH_TARGET_PX = 44;
/** Stick hit radius as a fraction of the smaller pad dimension. */
export const STICK_HIT_RADIUS_RATIO = 0.44;
/** FND-14: touched within this multiple of the stick radius, the base stays anchored. */
export const STICK_ANCHOR_RADIUS_MULTIPLIER = 1.45;
/** Knob diameter as a fraction of the pad diameter. */
export const STICK_KNOB_SIZE_RATIO = 0.4;
/** TouchEvent fallback only claims the left share of the viewport as movement. */
export const LEFT_MOVE_ZONE_FRACTION = 0.42;
/** Wheel hit radius divisor and its fallback when the disc box is unmeasured. */
export const WHEEL_FALLBACK_WIDTH_PX = 120;
export const WHEEL_MIN_HIT_RADIUS_PX = 48;
/** Control opacity is clamped so buttons stay visible but never fully opaque. */
export const MIN_CONTROL_OPACITY = 0.35;
export const MAX_CONTROL_OPACITY = 0.95;
/** Bottom offset floor for the contextual prompt band, above the weapon bar. */
export const CONTEXT_PROMPT_MIN_BOTTOM_PX = 66;
export const CONTEXT_PROMPT_GAP_PX = 8;

export interface ElementBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CenterFallback {
  centerX: number;
  centerY: number;
}

export interface CenterPoint {
  x: number;
  y: number;
}

/** Knob diameter for a given pad size. */
export function resolveKnobSize(padSize: number): number {
  return Math.round(padSize * STICK_KNOB_SIZE_RATIO);
}

/**
 * Centre of a live element box, falling back per axis to the layout centre when the browser
 * reports an unmeasured box (detached or zero-size element).
 */
export function resolveBoxCenter(box: ElementBox, fallback: CenterFallback): CenterPoint {
  return {
    x: box.width > 0 ? box.left + box.width / 2 : fallback.centerX,
    y: box.height > 0 ? box.top + box.height / 2 : fallback.centerY,
  };
}

/** Stick hit radius from a measured box, falling back to the layout pad size per dimension. */
export function resolveStickHitRadius(
  width: number,
  height: number,
  fallbackPadSize: number
): number {
  return Math.max(
    MIN_TOUCH_TARGET_PX,
    Math.min(width || fallbackPadSize, height || fallbackPadSize) * STICK_HIT_RADIUS_RATIO
  );
}

/** Stick hit radius derived from the layout pad size alone (floating zone and touch fallback). */
export function resolveLayoutStickRadius(padSize: number): number {
  return Math.max(MIN_TOUCH_TARGET_PX, padSize * STICK_HIT_RADIUS_RATIO);
}

/**
 * FND-14: a touch inside the visible joystick ring keeps the base at its resting centre so a tap
 * on any direction of the ring produces movement immediately, without a second drag.
 */
export function keepsStickBaseAnchored(dx: number, dy: number, radius: number): boolean {
  return Math.hypot(dx, dy) <= radius * STICK_ANCHOR_RADIUS_MULTIPLIER;
}

/** Steering-wheel hit radius from the measured disc width. */
export function resolveWheelHitRadius(width: number): number {
  return Math.max(WHEEL_MIN_HIT_RADIUS_PX, (width || WHEEL_FALLBACK_WIDTH_PX) / 2);
}

/** Whether a fallback touch belongs to the left movement zone rather than camera look. */
export function isLeftMoveZoneTouch(clientX: number, viewportWidth: number): boolean {
  return clientX <= viewportWidth * LEFT_MOVE_ZONE_FRACTION;
}

/**
 * Ambient opacity of the whole control layer. Vehicle mode may carry its own (usually dimmer)
 * setting, but never below the shared floor.
 */
export function resolveControlOpacity(
  inVehicle: boolean,
  vehicleOpacity: number | undefined,
  touchOpacity: number
): number {
  const requested = inVehicle ? (vehicleOpacity ?? touchOpacity) : touchOpacity;
  return Math.max(MIN_CONTROL_OPACITY, Math.min(MAX_CONTROL_OPACITY, requested));
}

/** Virtual actions held by a fire button press; ads_on_fire squeezes ADS in on foot only. */
export function resolveFireActions(
  touchFireBehavior: 'dedicated' | 'ads_on_fire',
  inVehicle: boolean
): ['ads', 'fire'] | ['fire'] {
  return touchFireBehavior === 'ads_on_fire' && !inVehicle ? ['ads', 'fire'] : ['fire'];
}

export interface FiringDisplayInput {
  /** Any pointer currently holding the virtual fire action. */
  heldFire: boolean;
  /** An explicit left-side fire button finger is down. */
  leftFiringSide: boolean;
  /** An explicit right-side fire button finger is down. */
  rightFiringSide: boolean;
  leftFireVisible: boolean;
  rightFireVisible: boolean;
}

export interface FiringDisplay {
  isLeftFiring: boolean;
  isRightFiring: boolean;
}

/**
 * Which fire button is shown pressed. A held fire with only one visible button lights that button
 * even when the finger landed on the other profile's fire side.
 */
export function resolveFiringDisplay(input: FiringDisplayInput): FiringDisplay {
  return {
    isLeftFiring: input.leftFiringSide || (input.heldFire && !input.rightFireVisible),
    isRightFiring: input.rightFiringSide || (input.heldFire && !input.leftFireVisible),
  };
}

/** Bottom offset of the contextual prompt band, held clear of the weapon bar. */
export function resolveContextPromptBottomPx(
  viewportHeight: number,
  weaponBarTop: number
): number {
  return Math.max(
    CONTEXT_PROMPT_MIN_BOTTOM_PX,
    viewportHeight - weaponBarTop + CONTEXT_PROMPT_GAP_PX
  );
}
