import * as THREE from 'three';
import { AssetManager } from '@/src/core/AssetManager';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { SustainmentStationKind } from '@/src/schemas/worldBlueprint.schema';
import { CargoLiftDefinition } from '@/src/world/contracts/CargoLiftTypes';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { MapId } from '@/src/schemas/common.schema';
import { ElevatedNavSurfaceDescriptor, NavPortalInput } from '@/src/navigation/NavContracts';
import { DestructionSystem } from '@/src/world/DestructionSystem';
import { VerticalWorldContext } from '@/src/world/VerticalStructuresBuilder';
import { WorldChunkManager } from '@/src/world/WorldChunkManager';

export interface BuiltWorldData {
  coverNodes: THREE.Vector3[];
  roadWaypoints: THREE.Vector3[];
  supplyCrates: Array<{
    id: string;
    kind?: SustainmentStationKind;
    maxCharges?: number;
    position: THREE.Vector3;
    used: boolean;
    mesh: THREE.Group;
    statusLightMesh?: THREE.Mesh | null;
  }>;
  animatedProps: Array<{ update: (elapsed: number) => void }>;
  extractionBeacon: THREE.Group | null;
  elevatedSurfaces: ElevatedNavSurfaceDescriptor[];
  navPortals: NavPortalInput[];
  cargoLifts: CargoLiftDefinition[];
  groundMesh?: THREE.Mesh;
  roadMesh?: THREE.Mesh | null;
  colliderMeshes?: Map<string, THREE.Mesh>;
}

export type WorldBuildOutput = BuiltWorldData;

export interface MapPopulationContext {
  readonly mapId: MapId;
  readonly missionId: number;
  readonly scene: THREE.Scene;
  readonly assetManager: AssetManager;
  readonly resourceManager: ResourceManager;
  readonly collisionWorld: CollisionWorld;
  readonly chunkManager: WorldChunkManager;
  readonly destructionSystem: DestructionSystem;
  readonly scope: ResourceScope;
  readonly verticalCtx: VerticalWorldContext;
  readonly heightFn: (x: number, z: number) => number;
  readonly animatedProps: BuiltWorldData['animatedProps'];
  readonly navPortals: NavPortalInput[];
  placeEnterableBuilding: (
    id: string,
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    style: 'city' | 'bunker' | 'warehouse',
    damagedTop?: boolean,
    accessibleRoof?: boolean
  ) => number;
  placeSupplyCrateAt: (
    id: string,
    kx: number,
    ky: number,
    kz: number,
    kind?: SustainmentStationKind,
    maxCharges?: number
  ) => void;
}

export type MapPopulator = (ctx: MapPopulationContext) => void;

export interface WorldShellState {
  ctx: MapPopulationContext;
  coverNodes: THREE.Vector3[];
  roadWaypoints: THREE.Vector3[];
  supplyCrates: BuiltWorldData['supplyCrates'];
  animatedProps: BuiltWorldData['animatedProps'];
  elevatedSurfaces: ElevatedNavSurfaceDescriptor[];
  navPortals: NavPortalInput[];
  cargoLifts: CargoLiftDefinition[];
  groundMesh: THREE.Mesh;
  roadMesh: THREE.Mesh | null;
  colliderMeshes: Map<string, THREE.Mesh>;
}
