import type { PortalKind } from './AgentTraversalProfile';

export interface ElevatedNavSurfaceDescriptor {
  surfaceId: number;
  name: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  elevationY: number;
  cellSize?: number;
  /** Optional explicit perimeter check: cells outside walkable slab are blocked */
  walkableBounds?: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }>;
}

export interface NavPortalInput {
  portalId: number;
  portalKey: string;
  kind: PortalKind;
  liftId?: string;
  fromSurfaceId: number;
  toSurfaceId: number;
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
  fromFloorIndex: number;
  toFloorIndex: number;
  width: number;
  clearanceHeight: number;
  slopeDeg: number;
  baseCost: number;
  dynamicWaitCost: number;
  allowedProfilesMask: number;
  maxConcurrentOccupants: number;
  activeOccupants: number;
  enabled: boolean;
  bidirectional: boolean;
  oneWay?: boolean;
}

export interface TraversalIntegrityFlag {
  id: string;
  severity: 'ERROR' | 'WARN';
  code: 'FLOATING_ENTRY' | 'BLOCKED_PARAPET_EXIT' | 'FLOATING_LIFT_BASE' | 'MISSING_PILLAR_COLLIDER';
  x: number;
  y: number;
  z: number;
  message: string;
}
