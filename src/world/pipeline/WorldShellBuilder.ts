import * as THREE from 'three';
import { AssetManager } from '@/src/core/AssetManager';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { stripCsmMaterialPatches } from '@/src/core/materials/materialUtils';
import { SustainmentStationKind } from '@/src/schemas/worldBlueprint.schema';
import { CargoLiftDefinition } from '@/src/world/contracts/CargoLiftTypes';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { MapId } from '@/src/schemas/common.schema';
import { ElevatedNavSurfaceDescriptor, NavPortalInput } from '@/src/navigation/NavContracts';
import { DestructionSystem } from '@/src/world/DestructionSystem';
import { globalStructureReconciliation } from '@/src/world/StructureReconciliationRegistry';
import { VerticalWorldContext } from '@/src/world/VerticalStructuresBuilder';
import { getMissionVisualProfile } from '@/src/world/VisualBible';
import { WorldChunkManager } from '@/src/world/WorldChunkManager';
import {
  buildCompositeBridge,
  buildEnterableBuildingMesh,
  buildSupplyCrate,
  buildMedArmorStation,
  buildVehicleServiceBay,
} from '@/src/world/builders/WorldPropsAndLandmarks';
import type {
  BuiltWorldData,
  MapPopulationContext,
  WorldShellState,
} from '@/src/world/contracts/WorldBuildOutput';
import { findPrimaryMesh } from './WorldMeshUtils';

export function createWorldShell(
  mapId: MapId,
  missionId: number,
  scene: THREE.Scene,
  assetManager: AssetManager,
  resourceManager: ResourceManager,
  collisionWorld: CollisionWorld,
  chunkManager: WorldChunkManager,
  destructionSystem: DestructionSystem
): WorldShellState {
  const scope: ResourceScope = `mission:${missionId}`;
  const coverNodes: THREE.Vector3[] = [];
  const roadWaypoints: THREE.Vector3[] =
    mapId === 'desert_base'
      ? [
          new THREE.Vector3(4, 0, 38),
          new THREE.Vector3(4, 0, 4),
          new THREE.Vector3(4, 0, -28),
          new THREE.Vector3(-4, 0, -28),
          new THREE.Vector3(-4, 0, 4),
          new THREE.Vector3(-4, 0, 38),
        ]
      : [
          new THREE.Vector3(0, 0, 58),
          new THREE.Vector3(6, 0, 22),
          new THREE.Vector3(-4, 0, -14),
          new THREE.Vector3(4, 0, -52),
        ];
  const supplyCrates: BuiltWorldData['supplyCrates'] = [];
  const animatedProps: BuiltWorldData['animatedProps'] = [];
  const elevatedSurfaces: ElevatedNavSurfaceDescriptor[] = [];
  const navPortals: NavPortalInput[] = [];
  const cargoLifts: CargoLiftDefinition[] = [];
  const colliderMeshes = new Map<string, THREE.Mesh>();
  let surfaceCounter = 1;
  let portalCounter = 0;

  globalStructureReconciliation.clearMission(missionId);
  const visualProfile = getMissionVisualProfile(missionId);

  const verticalCtx: VerticalWorldContext = {
    missionId,
    scene,
    assetManager,
    resourceManager,
    collisionWorld,
    chunkManager,
    scope,
    coverNodes,
    elevatedSurfaces,
    navPortals,
    cargoLifts,
    nextSurfaceId: () => surfaceCounter++,
    nextPortalId: () => portalCounter++,
    colliderMeshes,
  };

  const heightFn = (x: number, z: number): number => {
    const roadDist = Math.abs(x);
    if (mapId === 'desert_base') {
      if (roadDist <= 12) return 0;
      const t = Math.min(1, (roadDist - 12) / 10);
      const smooth = t * t * (3 - 2 * t);
      return (
        (Math.sin(x * 0.04) * Math.cos(z * 0.04) * 1.4 +
          Math.max(0, (Math.hypot(x, z) - 90) * 0.14)) *
        smooth
      );
    }
    if (mapId === 'jungle_zone') {
      if (z > 10 && z < 22 && Math.abs(x) > 8 && Math.abs(x + 28) > 6 && Math.abs(x - 28) > 6) {
        return -0.7;
      }
      return Math.sin(x * 0.05 + z * 0.04) * 0.45 + Math.max(0, (Math.hypot(x, z) - 96) * 0.15);
    }
    return Math.max(0, (Math.hypot(x, z) - 102) * 0.18);
  };
  collisionWorld.setTerrainHeightFn(heightFn);

  const groundGeo = new THREE.PlaneGeometry(320, 320, 128, 128);
  groundGeo.rotateX(-Math.PI / 2);
  const posAttr = groundGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    posAttr.setY(i, heightFn(vx, vz));
  }
  groundGeo.computeVertexNormals();

  const normAttr = groundGeo.attributes.normal;
  const colorArr = new Float32Array(posAttr.count * 3);
  const cBase = new THREE.Color(visualProfile.terrainSplatLayers.baseLayerColor);
  const cSlope = new THREE.Color(visualProfile.terrainSplatLayers.slopeRockColor);
  const cMoist = new THREE.Color(visualProfile.terrainSplatLayers.moisturePathColor);
  const cDebris = new THREE.Color(visualProfile.terrainSplatLayers.debrisHighlightColor);
  const cWork = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const ny = normAttr.getY(i);
    const slopeFactor = Math.min(1, Math.max(0, (1 - ny) * 3.8));
    const moistureFactor =
      mapId === 'jungle_zone'
        ? Math.max(0, 1 - Math.abs(vz - 16) / 14)
        : Math.max(0, 1 - Math.abs(Math.abs(vx) - 10) / 8) * 0.65;
    const microNoise =
      0.5 + 0.5 * Math.sin(vx * 0.17 + vz * 0.23) * Math.cos(vx * 0.11 - vz * 0.19);
    const crestFactor = Math.min(1, Math.max(0, vy / 6.0)) * microNoise;

    cWork.copy(cBase);
    cWork.lerp(cMoist, moistureFactor * 0.55);
    cWork.lerp(cSlope, slopeFactor * 0.75);
    cWork.lerp(cDebris, crestFactor * 0.42);
    cWork.multiplyScalar(1.18);
    colorArr[i * 3] = Math.min(1, cWork.r);
    colorArr[i * 3 + 1] = Math.min(1, cWork.g);
    colorArr[i * 3 + 2] = Math.min(1, cWork.b);
  }
  groundGeo.setAttribute('color', new THREE.BufferAttribute(colorArr, 3));
  resourceManager.registerGeometry(groundGeo, scope, `geo_ground_${missionId}`);

  const groundPattern =
    mapId === 'desert_base'
      ? 'sand'
      : mapId === 'jungle_zone'
        ? 'jungle_ground'
        : mapId === 'industrial_complex'
          ? 'concrete'
          : 'asphalt';
  const baseGroundMat = assetManager.getSharedMaterial(`ground_${groundPattern}`, {
    pattern: groundPattern,
    repeat: [28, 28],
    roughness: missionId === 3 ? 0.42 : 0.88,
    metalness: missionId === 3 ? 0.22 : 0.05,
    color: 0xffffff,
  });
  const groundMat = baseGroundMat.clone();
  stripCsmMaterialPatches(groundMat);
  groundMat.vertexColors = true;
  groundMat.needsUpdate = true;
  resourceManager.registerMaterial(groundMat, scope);

  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.receiveShadow = true;
  groundMesh.matrixAutoUpdate = false;
  groundMesh.updateMatrix();
  scene.add(groundMesh);
  colliderMeshes.set('__terrain__', groundMesh);
  resourceManager.register('object3d', scope, () => scene.remove(groundMesh));

  let roadMesh: THREE.Mesh | null = null;
  if (mapId !== 'jungle_zone') {
    const roadGeo = new THREE.PlaneGeometry(18, 220);
    roadGeo.rotateX(-Math.PI / 2);
    resourceManager.registerGeometry(roadGeo, scope);
    const roadMat = assetManager.getSharedMaterial('road_asphalt', {
      pattern: 'asphalt',
      repeat: [2, 18],
      roughness: 0.85,
      metalness: 0.08,
      color: 0x555b62,
    });
    roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.position.y = 0.025;
    roadMesh.receiveShadow = true;
    roadMesh.matrixAutoUpdate = false;
    roadMesh.updateMatrix();
    scene.add(roadMesh);
    colliderMeshes.set('__road__', roadMesh);
    const createdRoad = roadMesh;
    resourceManager.register('object3d', scope, () => scene.remove(createdRoad));
  } else {
    const riverGeo = new THREE.PlaneGeometry(260, 14);
    riverGeo.rotateX(-Math.PI / 2);
    resourceManager.registerGeometry(riverGeo, scope);
    const riverMat = assetManager.getSharedMaterial('river_water', {
      color: 0x1d4e56,
      roughness: 0.18,
      metalness: 0.45,
      transparent: true,
      opacity: 0.86,
    });
    const river = new THREE.Mesh(riverGeo, riverMat);
    river.position.set(0, -0.15, 16);
    river.matrixAutoUpdate = false;
    river.updateMatrix();
    scene.add(river);
    resourceManager.register('object3d', scope, () => scene.remove(river));

    for (const bx of [-28, 0, 28]) {
      const bridge = buildCompositeBridge(assetManager, resourceManager, scope);
      bridge.position.set(bx, 0, 16);
      chunkManager.registerObject(bridge, bx, 16, scene);
      const bridgeMesh = findPrimaryMesh(bridge);
      if (bridgeMesh) {
        colliderMeshes.set(`bridge_deck_${bx}`, bridgeMesh);
        colliderMeshes.set(`bridge_rail_${bx}_L`, bridgeMesh);
        colliderMeshes.set(`bridge_rail_${bx}_R`, bridgeMesh);
      }
      collisionWorld.addStaticBox({
        id: `bridge_deck_${bx}`,
        minX: bx - 4.3,
        minY: -0.5,
        minZ: 8,
        maxX: bx + 4.3,
        maxY: 0.28,
        maxZ: 24,
        layer: COLLISION_LAYER.WORLD,
        tag: 'bridge',
      });
      for (const side of [-1, 1]) {
        const rx = bx + side * 4.1;
        collisionWorld.addStaticBox({
          id: `bridge_rail_${bx}_${side > 0 ? 'R' : 'L'}`,
          minX: rx - 0.22,
          minY: 0.25,
          minZ: 8,
          maxX: rx + 0.22,
          maxY: 1.35,
          maxZ: 24,
          layer: COLLISION_LAYER.COVER,
          tag: 'cover_barrier',
        });
      }
    }
  }

  const placeEnterableBuilding = (
    id: string,
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    style: 'city' | 'bunker' | 'warehouse',
    damagedTop = false,
    accessibleRoof = false
  ): number => {
    const y = heightFn(x, z);
    const groundH = Math.min(h, 4.0);
    const wallT = 0.5;
    const doorW = Math.min(2.6, w * 0.34);
    const doorH = Math.min(2.6, groundH - 0.45);
    const winW = Math.min(3.4, d * 0.36);
    const sillH = 1.12;
    const winTopY = Math.min(2.45, groundH - 0.4);

    const grp = buildEnterableBuildingMesh(
      w,
      h,
      d,
      groundH,
      wallT,
      doorW,
      doorH,
      winW,
      sillH,
      winTopY,
      style,
      damagedTop,
      accessibleRoof,
      assetManager,
      resourceManager,
      scope
    );
    grp.position.set(x, y, z);
    chunkManager.registerObject(grp, x, z, scene);
    let primaryBldgMesh: THREE.Mesh | null = null;
    grp.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        if (!primaryBldgMesh && !(child instanceof THREE.InstancedMesh)) {
          primaryBldgMesh = child;
        }
      }
    });
    if (primaryBldgMesh) {
      colliderMeshes.set(id, primaryBldgMesh);
      colliderMeshes.set(`${id}_ceiling_upper`, primaryBldgMesh);
      colliderMeshes.set(`${id}_interior_partition`, primaryBldgMesh);
      for (const f of ['front', 'back']) {
        colliderMeshes.set(`${id}_${f}_wall_L`, primaryBldgMesh);
        colliderMeshes.set(`${id}_${f}_wall_R`, primaryBldgMesh);
        colliderMeshes.set(`${id}_${f}_door_lintel`, primaryBldgMesh);
      }
      for (const s of ['left', 'right']) {
        colliderMeshes.set(`${id}_${s}_wall_B`, primaryBldgMesh);
        colliderMeshes.set(`${id}_${s}_wall_F`, primaryBldgMesh);
        colliderMeshes.set(`${id}_${s}_window_sill`, primaryBldgMesh);
        colliderMeshes.set(`${id}_${s}_window_lintel`, primaryBldgMesh);
      }
    }

    const halfW = w * 0.5;
    const halfD = d * 0.5;
    const halfDoor = doorW * 0.5;
    const halfWin = winW * 0.5;

    for (const [faceLabel, zSign] of [
      ['front', 1],
      ['back', -1],
    ] as const) {
      const wallMinZ = zSign > 0 ? z + halfD - wallT : z - halfD;
      const wallMaxZ = zSign > 0 ? z + halfD : z - halfD + wallT;

      collisionWorld.addStaticBox({
        id: `${id}_${faceLabel}_wall_L`,
        minX: x - halfW,
        minY: y,
        minZ: wallMinZ,
        maxX: x - halfDoor,
        maxY: y + groundH,
        maxZ: wallMaxZ,
        layer: COLLISION_LAYER.WORLD,
        tag: 'building_wall',
        entityId: id,
      });
      collisionWorld.addStaticBox({
        id: `${id}_${faceLabel}_wall_R`,
        minX: x + halfDoor,
        minY: y,
        minZ: wallMinZ,
        maxX: x + halfW,
        maxY: y + groundH,
        maxZ: wallMaxZ,
        layer: COLLISION_LAYER.WORLD,
        tag: 'building_wall',
        entityId: id,
      });
      collisionWorld.addStaticBox({
        id: `${id}_${faceLabel}_door_lintel`,
        minX: x - halfDoor,
        minY: y + doorH,
        minZ: wallMinZ,
        maxX: x + halfDoor,
        maxY: y + groundH,
        maxZ: wallMaxZ,
        layer: COLLISION_LAYER.WORLD,
        tag: 'building_door_lintel',
        entityId: id,
      });
    }

    for (const [sideLabel, xSign] of [
      ['left', -1],
      ['right', 1],
    ] as const) {
      const wallMinX = xSign > 0 ? x + halfW - wallT : x - halfW;
      const wallMaxX = xSign > 0 ? x + halfW : x - halfW + wallT;

      collisionWorld.addStaticBox({
        id: `${id}_${sideLabel}_wall_B`,
        minX: wallMinX,
        minY: y,
        minZ: z - halfD + wallT,
        maxX: wallMaxX,
        maxY: y + groundH,
        maxZ: z - halfWin,
        layer: COLLISION_LAYER.WORLD,
        tag: 'building_wall',
        entityId: id,
      });
      collisionWorld.addStaticBox({
        id: `${id}_${sideLabel}_wall_F`,
        minX: wallMinX,
        minY: y,
        minZ: z + halfWin,
        maxX: wallMaxX,
        maxY: y + groundH,
        maxZ: z + halfD - wallT,
        layer: COLLISION_LAYER.WORLD,
        tag: 'building_wall',
        entityId: id,
      });
      collisionWorld.addStaticBox({
        id: `${id}_${sideLabel}_window_sill`,
        minX: wallMinX,
        minY: y,
        minZ: z - halfWin,
        maxX: wallMaxX,
        maxY: y + sillH,
        maxZ: z + halfWin,
        layer: COLLISION_LAYER.WORLD | COLLISION_LAYER.WINDOW_SILL,
        tag: 'building_window_sill',
        entityId: id,
      });
      collisionWorld.addStaticBox({
        id: `${id}_${sideLabel}_window_lintel`,
        minX: wallMinX,
        minY: y + winTopY,
        minZ: z - halfWin,
        maxX: wallMaxX,
        maxY: y + groundH,
        maxZ: z + halfWin,
        layer: COLLISION_LAYER.WORLD,
        tag: 'building_window_lintel',
        entityId: id,
      });
    }

    if (w >= 14 && d >= 12) {
      collisionWorld.addStaticBox({
        id: `${id}_interior_partition`,
        minX: x - w * 0.22,
        minY: y,
        minZ: z - 0.24,
        maxX: x + w * 0.08,
        maxY: y + groundH - 0.1,
        maxZ: z + 0.24,
        layer: COLLISION_LAYER.WORLD,
        tag: 'building_interior_wall',
        entityId: id,
      });
      coverNodes.push(
        new THREE.Vector3(x - w * 0.15, y, z + 1.6),
        new THREE.Vector3(x + w * 0.2, y, z - 1.6)
      );
    } else {
      coverNodes.push(new THREE.Vector3(x, y, z));
    }

    const ceilingMinY = y + groundH - 0.15;
    const roofMaxY = accessibleRoof ? y + h : Math.max(ceilingMinY + 0.5, y + h);
    collisionWorld.addStaticBox({
      id: `${id}_ceiling_upper`,
      minX: x - halfW,
      minY: ceilingMinY,
      minZ: z - halfD,
      maxX: x + halfW,
      maxY: roofMaxY,
      maxZ: z + halfD,
      layer: COLLISION_LAYER.WORLD,
      tag: accessibleRoof ? 'elevated_deck' : 'building_ceiling',
      entityId: id,
    });

    globalStructureReconciliation.registerStructure({
      missionId,
      structureId: id,
      kind: 'enterable_building',
      visualKitId:
        style === 'bunker'
          ? 'kit_desert_fortified_bunker'
          : style === 'warehouse'
            ? 'kit_foundry_warehouse_hall'
            : h >= 14
              ? 'kit_urban_highrise_aa_tower'
              : 'kit_urban_concrete_midrise',
      centerX: x,
      centerZ: z,
      baseY: y,
      authoritativeWalkableSopY: accessibleRoof ? y + h : y,
      width: w,
      depth: d,
      parapetHeight: 1.15,
      surfaceIds: [],
      portalKeys: [],
      colliderIds: [
        `${id}_front_wall_L`,
        `${id}_front_wall_R`,
        `${id}_back_wall_L`,
        `${id}_back_wall_R`,
        `${id}_ceiling_upper`,
      ],
    });

    return y;
  };

  const placeSupplyCrateAt = (
    id: string,
    kx: number,
    ky: number,
    kz: number,
    kind: SustainmentStationKind = 'ammo_crate',
    maxCharges = 2
  ) => {
    const mesh =
      kind === 'med_armor_station'
        ? buildMedArmorStation(assetManager, resourceManager, scope)
        : kind === 'vehicle_service_bay'
          ? buildVehicleServiceBay(assetManager, resourceManager, scope)
          : buildSupplyCrate(assetManager, resourceManager, scope);
    mesh.userData.noMerge = true;
    mesh.position.set(kx, ky, kz);
    chunkManager.registerObject(mesh, kx, kz, scene);
    if (kind !== 'vehicle_service_bay') {
      const crateMesh = findPrimaryMesh(mesh);
      if (crateMesh) colliderMeshes.set(id, crateMesh);
      collisionWorld.addStaticBox({
        id,
        minX: kx - 0.78,
        minY: ky,
        minZ: kz - 0.54,
        maxX: kx + 0.78,
        maxY: ky + (kind === 'med_armor_station' ? 1.48 : 0.92),
        maxZ: kz + 0.54,
        layer: COLLISION_LAYER.COVER,
        tag: 'supply_crate',
      });
    }
    supplyCrates.push({
      id,
      kind,
      maxCharges,
      position: new THREE.Vector3(kx, ky, kz),
      used: false,
      mesh,
      statusLightMesh: (mesh.userData.statusLightMesh as THREE.Mesh | undefined) ?? null,
    });
  };

  const ctx: MapPopulationContext = {
    mapId,
    missionId,
    scene,
    assetManager,
    resourceManager,
    collisionWorld,
    chunkManager,
    destructionSystem,
    scope,
    verticalCtx,
    heightFn,
    animatedProps,
    navPortals,
    placeEnterableBuilding,
    placeSupplyCrateAt,
  };

  return {
    ctx,
    coverNodes,
    roadWaypoints,
    supplyCrates,
    animatedProps,
    elevatedSurfaces,
    navPortals,
    cargoLifts,
    groundMesh,
    roadMesh,
    colliderMeshes,
  };
}
