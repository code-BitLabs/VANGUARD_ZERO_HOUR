import * as THREE from 'three';
import type { AssetManager } from '@/src/core/AssetManager';
import type { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import type { CargoLiftDefinition } from '@/src/world/contracts/CargoLiftTypes';
import type { CollisionWorld } from '@/src/physics/CollisionWorld';
import type { ElevatedNavSurfaceDescriptor, NavPortalInput } from '@/src/navigation/NavContracts';
import type { WorldChunkManager } from '../WorldChunkManager';

export interface VerticalWorldContext {
  missionId?: number;
  scene: THREE.Scene;
  assetManager: AssetManager;
  resourceManager: ResourceManager;
  collisionWorld: CollisionWorld;
  chunkManager: WorldChunkManager;
  scope: ResourceScope;
  coverNodes: THREE.Vector3[];
  elevatedSurfaces: ElevatedNavSurfaceDescriptor[];
  navPortals: NavPortalInput[];
  cargoLifts: CargoLiftDefinition[];
  nextSurfaceId: () => number;
  nextPortalId: () => number;
  colliderMeshes?: Map<string, THREE.Mesh>;
}
