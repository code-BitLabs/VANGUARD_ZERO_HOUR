/**
 * VerticalStructuresBuilder - Re-exports and composition facade for vertical level architecture
 * Decomposed into modular structure builders under src/world/builders/structures/
 */

export type { VerticalWorldContext } from '@/src/world/contracts/VerticalWorldContracts';

export {
  INFANTRY_PORTAL_MASK,
  LIGHT_INFANTRY_MASK,
  type StaticPartSpec,
  buildMergedStaticMesh,
  addVisualBox,
  addRampVisualFlight,
} from './builders/structures/StructureMeshUtils';

export {
  type ClimbableLadderOptions,
  buildSwitchbackStaircase,
  buildClimbableLadder,
} from './builders/structures/StaircaseAndRampBuilder';

export {
  type RooftopAccessOptions,
  buildBuildingRooftopAccess,
  buildWalkableWatchtower,
} from './builders/structures/BuildingShellBuilder';

export {
  type MultiStopLiftBuildStop,
  type MultiStopCargoLiftOptions,
  buildMultiStopCargoLift,
  buildElevatedSkybridge,
} from './builders/structures/GantryAndCatwalkBuilder';
