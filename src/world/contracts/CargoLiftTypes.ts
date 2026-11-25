import type { Object3D } from 'three';
import type { SpatialAABB } from '@/src/physics/SpatialHash';

export interface CargoLiftFloorStop {
  floorIndex: number;
  floorId: string;
  label: string;
  elevationY: number;
  surfaceId: number;
  boardingWaitPos: { x: number; y: number; z: number };
  exitPos: { x: number; y: number; z: number };
  clearanceHeight: number;
  gateColliderId: string;
  portalIds?: string[];
}

export interface CargoLiftDefinition {
  id: string;
  name: string;
  centerX: number;
  centerZ: number;
  halfWidth: number;
  halfDepth: number;
  deckThickness: number;
  speedMetersPerSec: number;
  maxOccupants?: number;
  maxAiOccupants?: number;
  stops: CargoLiftFloorStop[];
  initialFloorIndex?: number;
  platformCollider: SpatialAABB;
  gateColliders: Map<number, SpatialAABB>;
  platformGroup?: Object3D;
  gateMeshes?: Map<number, Object3D>;
  portalIds?: string[];
  shaftCeilingY?: number;
}
