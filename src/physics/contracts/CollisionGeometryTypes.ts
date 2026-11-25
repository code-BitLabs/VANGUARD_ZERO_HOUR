import type { SpatialAABB } from '@/src/physics/SpatialHash';

export interface RaycastHitResult {
  hit: boolean;
  distance: number;
  pointX: number;
  pointY: number;
  pointZ: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  collider: SpatialAABB | null;
}

export interface CircleBoxContact2D {
  overlaps: boolean;
  penetration: number;
  normalX: number;
  normalZ: number;
  contactX: number;
  contactZ: number;
}
