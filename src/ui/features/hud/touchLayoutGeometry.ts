export interface LayoutRectGeometry {
  width: number;
  height: number;
  centerX: number;
  centerY: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LayoutRectBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface LayoutSafeBounds extends LayoutRectBounds {}

function clampToRange(value: number, min: number, max: number): number {
  if (max < min) return Math.round(min);
  return Math.round(Math.min(max, Math.max(min, value)));
}

/**
 * Positions a control rect from a desired centre, clamped inside `bounds`.
 *
 * Shared by the ground-combat and vehicle touch HUD layout engines, which previously carried
 * byte-identical private copies (differing only in the nominal rect type). Keeping one
 * implementation means a clamping fix cannot land in one HUD and miss the other.
 */
export function updateRectFromCenter(
  rect: LayoutRectGeometry,
  cx: number,
  cy: number,
  bounds: LayoutRectBounds,
  minTopOverride?: number
): void {
  const halfW = rect.width / 2;
  const halfH = rect.height / 2;
  const minX = bounds.left + halfW;
  const maxX = Math.max(minX, bounds.right - halfW);
  const minY = (minTopOverride ?? bounds.top) + halfH;
  const maxY = Math.max(minY, bounds.bottom - halfH);

  const clampedCx = clampToRange(cx, minX, maxX);
  const clampedCy = clampToRange(cy, minY, maxY);

  rect.centerX = clampedCx;
  rect.centerY = clampedCy;
  rect.left = Math.round(clampedCx - halfW);
  rect.top = Math.round(clampedCy - halfH);
  rect.right = rect.left + rect.width;
  rect.bottom = rect.top + rect.height;
}

export function doRectsOverlap(
  a: LayoutRectBounds,
  b: LayoutRectBounds,
  minGapPx = 0
): boolean {
  return !(
    a.right + minGapPx <= b.left ||
    a.left >= b.right + minGapPx ||
    a.bottom + minGapPx <= b.top ||
    a.top >= b.bottom + minGapPx
  );
}
