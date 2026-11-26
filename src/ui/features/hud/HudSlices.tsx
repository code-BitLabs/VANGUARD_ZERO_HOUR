/**
 * HudSlices - Composition facade and re-export hub for HUD UI slices
 * Modularized into regional slices under src/ui/features/hud/slices/
 */

export {
  pickActiveObjective,
  calcObjectiveDistance,
  type ObjectiveItem,
} from './slices/hudObjectiveUtils';

export {
  HudLowHealthVignette,
  HudWorldObjectiveMarker,
  HudReticleAndCombatOverlays,
} from './slices/HudCombatReticleSlice';

export { HudDamageNumbers } from './slices/HudDamageNumbers';

export {
  HudTopCenterStack,
  HudTopLeftCluster,
  HudTopRightCluster,
} from './slices/HudTopBarsSlice';

export {
  type BottomCenterPromptSelection,
  resolveBottomCenterPromptSlot,
  HudBottomPromptsAndRadio,
  HudDesktopVitalsPanel,
  HudDesktopWeaponAndOrdnancePanel,
} from './slices/HudVitalsAndWeaponsSlice';

export {
  HudTacticalOverviewSlot,
  HudSoloTraumaSlot,
  HudDownedOverlaySlot,
  HudSquadCommandSlot,
  HudTouchControlsSlot,
} from './slices/HudOverlaySlotsSlice';
