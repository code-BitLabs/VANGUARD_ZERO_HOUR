import { useMemo } from 'react';
import type { InputSettings } from '@/src/schemas/settings.schema';
import {
  computeMobileHudLayout,
  computeMobileSquadStripRect,
  computeMobileVehicleHudLayout,
} from '@/src/ui/features/hud/mobileHudLayoutEngine';
import type {
  ComputedMobileHudLayout,
  MobileSquadStripRect,
  ComputedMobileVehicleHudLayout,
} from '@/src/ui/features/hud/mobileHudLayoutEngine';

export interface TouchControlLayoutDeps {
  inputSettings: InputSettings;
  viewportWidth: number;
  viewportHeight: number;
  safeTop: number;
  safeBottom: number;
  safeLeft: number;
  safeRight: number;
  inVehicle: boolean;
  grenadeCount: number;
  c4DeployedCount: number;
}

export interface TouchControlLayouts {
  /** Infantry layout: control rects, movement zone and squad strip corridor. */
  layout: ComputedMobileHudLayout;
  /** Vehicle layout: wheel, pedals and camera surface. */
  vehicleLayout: ComputedMobileVehicleHudLayout;
  squadStripRect: MobileSquadStripRect;
}

/**
 * Collision-free HUD geometry, recomputed only when the viewport, touch settings or the HUD slots
 * that reserve space actually change. Depends on primitive viewport values so an unchanged frame
 * never re-runs the layout engine.
 */
export function useTouchControlLayout(deps: TouchControlLayoutDeps): TouchControlLayouts {
  const {
    inputSettings,
    viewportWidth,
    viewportHeight,
    safeTop,
    safeBottom,
    safeLeft,
    safeRight,
    inVehicle,
    grenadeCount,
    c4DeployedCount,
  } = deps;

  const layout = useMemo(
    () =>
      computeMobileHudLayout(
        inputSettings,
        {
          width: viewportWidth,
          height: viewportHeight,
          safeTop,
          safeBottom,
          safeLeft,
          safeRight,
        },
        { inVehicle, grenadeCount, c4DeployedCount }
      ),
    [
      inputSettings,
      viewportWidth,
      viewportHeight,
      safeTop,
      safeBottom,
      safeLeft,
      safeRight,
      inVehicle,
      grenadeCount,
      c4DeployedCount,
    ]
  );

  const vehicleLayout = useMemo(
    () =>
      computeMobileVehicleHudLayout(inputSettings, {
        width: viewportWidth,
        height: viewportHeight,
        safeTop,
        safeBottom,
        safeLeft,
        safeRight,
      }),
    [
      inputSettings,
      viewportWidth,
      viewportHeight,
      safeTop,
      safeBottom,
      safeLeft,
      safeRight,
    ]
  );

  const squadStripRect = useMemo(() => computeMobileSquadStripRect(layout), [layout]);

  return { layout, vehicleLayout, squadStripRect };
}
