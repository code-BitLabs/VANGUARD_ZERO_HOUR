import type { NavGridState } from '@/src/workers/navigation/NavGridGeometry';
import type { NavPortalInput } from '@/src/navigation/NavContracts';

export interface ElevatedNavSurfaceInput {
  surfaceId: number;
  name: string;
  width: number;
  height: number;
  cellSize: number;
  originX: number;
  originZ: number;
  elevationY: number;
  minY: number;
  maxY: number;
  blocked: Uint8Array;
}

export interface NavSurfaceState extends NavGridState {
  surfaceId: number;
  name: string;
  elevationY: number;
  minY: number;
  maxY: number;
}

export interface NavigationMemoryStats {
  groundGridBytes: number;
  elevatedSurfacesBytes: number;
  elevatedSurfaceCount: number;
  portalGraphBytes: number;
  portalCount: number;
  directedEdgeCount: number;
  scratchBytes: number;
  totalBytes: number;
}

export type { NavPortalInput };
