import * as THREE from 'three';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { createDestructibleCollider } from '@/src/world/DestructionSystem';
import { globalStructureReconciliation } from '@/src/world/StructureReconciliationRegistry';
import { mergeStaticChunkGeometry } from '@/src/world/StaticChunkGeometryMerger';
import {
  buildConcreteBarrier,
  buildExplosiveBarrel,
  buildExtractionBeacon,
  buildMissionEnvironmentalStorytelling,
  buildPerimeterRidges,
  buildWoodenSupplyStack,
} from '@/src/world/builders/WorldPropsAndLandmarks';
import type { BuiltWorldData, WorldShellState } from '@/src/world/contracts/WorldBuildOutput';
import { findPrimaryMesh } from './WorldMeshUtils';

export function populateCommonWorldAndFinalize(shell: WorldShellState): BuiltWorldData {
  const {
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
  } = shell;
  const {
    mapId,
    missionId,
    scene,
    assetManager,
    resourceManager,
    collisionWorld,
    chunkManager,
    destructionSystem,
    scope,
    heightFn,
    placeSupplyCrateAt,
  } = ctx;

  const coverPositions: Array<[number, number, number]> = [
    [-8, 36, 0],
    [9, 28, 0.2],
    [-11, 10, -0.15],
    [10, 4, 0.1],
    [-10, -14, 0.15],
    [11, -20, -0.2],
    [-8, -38, 0],
    [9, -42, 0.25],
    ...(mapId === 'desert_base'
      ? ([
          [-9.5, -16, 0.15],
          [9.5, 18, -0.15],
        ] as Array<[number, number, number]>)
      : ([
          [0, -16, 0],
          [0, 18, 0],
        ] as Array<[number, number, number]>)),
  ];

  if (mapId === 'warzone_city') {
    coverPositions.push(missionId === 3 ? [0, 38.2, 0] : [0, 54.2, 0]);
  } else if (mapId === 'desert_base') {
    coverPositions.push([-6, 64.2, 0]);
  } else if (mapId === 'jungle_zone') {
    coverPositions.push([0, 58.2, 0]);
  } else if (mapId === 'industrial_complex') {
    coverPositions.push([0, 60.2, 0]);
  }

  coverPositions.forEach(([cx, cz, rot], i) => {
    const cy = heightFn(cx, cz);
    const barrier = buildConcreteBarrier(assetManager, resourceManager, scope);
    barrier.position.set(cx, cy, cz);
    barrier.rotation.y = rot;
    chunkManager.registerObject(barrier, cx, cz, scene);
    const barrierMesh = findPrimaryMesh(barrier);
    if (barrierMesh) colliderMeshes.set(`cover_${i}`, barrierMesh);
    const cos = Math.abs(Math.cos(rot));
    const sin = Math.abs(Math.sin(rot));
    const hx = 2.1;
    const hz = 0.7;
    const aabbHx = hx * cos + hz * sin;
    const aabbHz = hx * sin + hz * cos;
    collisionWorld.addStaticBox({
      id: `cover_${i}`,
      minX: cx - aabbHx,
      minY: cy,
      minZ: cz - aabbHz,
      maxX: cx + aabbHx,
      maxY: cy + 1.45,
      maxZ: cz + aabbHz,
      yaw: rot,
      centerX: cx,
      centerZ: cz,
      halfExtX: hx,
      halfExtZ: hz,
      layer: COLLISION_LAYER.COVER,
      tag: 'cover_barrier',
    });
    coverNodes.push(new THREE.Vector3(cx, cy, cz + (cz > 0 ? -1.8 : 1.8)));
  });

  const destructibleCoverCoords: Array<[number, number]> = [
    [-4, 26],
    [5, -8],
    [-5, -24],
  ];
  destructibleCoverCoords.forEach(([dcx, dcz], i) => {
    const dcy = heightFn(dcx, dcz);
    const barricade = buildConcreteBarrier(assetManager, resourceManager, scope);
    barricade.position.set(dcx, dcy, dcz);
    chunkManager.registerObject(barricade, dcx, dcz, scene);
    const dMesh = findPrimaryMesh(barricade);
    if (dMesh) colliderMeshes.set(`destructible_cover_${i}`, dMesh);
    destructionSystem.register({
      id: `destructible_cover_${i}`,
      kind: 'destructible_barrier',
      isObjectiveTarget: false,
      position: new THREE.Vector3(dcx, dcy, dcz),
      health: 120,
      maxHealth: 120,
      state: 'INTACT',
      blastRadius: 3.5,
      blastDamage: 35,
      meshGroup: barricade,
      collider: createDestructibleCollider(`destructible_cover_${i}`, dcx, dcy, dcz, 2.1, 1.45, 0.85),
    });
    coverNodes.push(new THREE.Vector3(dcx, dcy, dcz + (dcz > 0 ? -1.8 : 1.8)));
  });

  const woodenCrateCoords: Array<[number, number]> = [
    [-13, 20],
    [13, -2],
    [-12, -32],
  ];
  woodenCrateCoords.forEach(([wcx, wcz], i) => {
    const wcy = heightFn(wcx, wcz);
    const stack = buildWoodenSupplyStack(assetManager, resourceManager, scope);
    stack.position.set(wcx, wcy, wcz);
    chunkManager.registerObject(stack, wcx, wcz, scene);
    const wMesh = findPrimaryMesh(stack);
    if (wMesh) colliderMeshes.set(`wooden_crate_${i}`, wMesh);
    destructionSystem.register({
      id: `wooden_crate_${i}`,
      kind: 'wooden_crate',
      isObjectiveTarget: false,
      position: new THREE.Vector3(wcx, wcy, wcz),
      health: 65,
      maxHealth: 65,
      state: 'INTACT',
      blastRadius: 0,
      blastDamage: 0,
      meshGroup: stack,
      collider: createDestructibleCollider(`wooden_crate_${i}`, wcx, wcy, wcz, 1.25, 1.85, 0.75),
    });
  });

  const barrelCoords: Array<[number, number]> = [
    [-5, 22],
    [7, 14],
    [-14, -4],
    [13, -14],
    [-7, -28],
    [8, -32],
    [15, 32],
    [-16, -48],
  ];
  barrelCoords.forEach(([bx, bz], i) => {
    const by = heightFn(bx, bz);
    const barrel = buildExplosiveBarrel(assetManager, resourceManager, scope);
    barrel.position.set(bx, by, bz);
    chunkManager.registerObject(barrel, bx, bz, scene);
    const bMesh = findPrimaryMesh(barrel);
    if (bMesh) colliderMeshes.set(`barrel_${i}`, bMesh);
    destructionSystem.register({
      id: `barrel_${i}`,
      kind: 'barrel',
      isObjectiveTarget: false,
      position: new THREE.Vector3(bx, by, bz),
      health: 45,
      maxHealth: 45,
      state: 'INTACT',
      blastRadius: 7.5,
      blastDamage: 145,
      meshGroup: barrel,
      collider: createDestructibleCollider(`barrel_${i}`, bx, by, bz, 0.65, 1.5, 0.65),
    });
  });

  const ammoCrateCoords: Array<[number, number, number]> =
    missionId === 2
      ? [
          [-8, 52, 2],
          [14, 6, 2],
          [-14, -32, 2],
        ]
      : missionId === 3
        ? [
            [-6, 36, 3],
            [12, 2, 3],
            [-12, -26, 2],
          ]
        : missionId === 4
          ? [
              [-6, 48, 2],
              [10, -4, 2],
              [-14, -30, 2],
            ]
          : missionId === 5
            ? [
                [-8, 50, 2],
                [14, 12, 2],
                [-12, -28, 3],
              ]
            : [
                [-6, 46, 2],
                [12, 2, 2],
                [-12, -30, 2],
              ];
  ammoCrateCoords.forEach(([kx, kz, charges], i) => {
    const ky = heightFn(kx, kz);
    placeSupplyCrateAt(`supply_${i}`, kx, ky, kz, 'ammo_crate', charges);
  });

  const medArmorCoords: Array<[number, number]> =
    missionId === 2
      ? [
          [11, 40],
          [-12, -16],
        ]
      : missionId === 3
        ? [
            [10, 26],
            [-14, -14],
          ]
        : missionId === 4
          ? [
              [8, 34],
              [-10, -18],
            ]
          : missionId === 5
            ? [
                [10, 32],
                [-14, -12],
                [12, -46],
              ]
            : [
                [10, 34],
                [-12, -12],
              ];
  medArmorCoords.forEach(([mx, mz], i) => {
    const my = heightFn(mx, mz);
    placeSupplyCrateAt(`med_station_${i}`, mx, my, mz, 'med_armor_station', 2);
  });

  const vehicleBayCoords: Array<[number, number]> =
    missionId === 2
      ? [
          [-9, 32],
          [9, -18],
        ]
      : missionId === 5
        ? [
            [-10, 34],
            [9, -34],
          ]
        : missionId === 1 || missionId === 3
          ? [[-9, 24]]
          : [[-9, 36]];
  vehicleBayCoords.forEach(([vx, vz], i) => {
    const vy = heightFn(vx, vz);
    placeSupplyCrateAt(`vehicle_bay_${i}`, vx, vy, vz, 'vehicle_service_bay', 2);
  });

  buildPerimeterRidges(scene, mapId, assetManager, resourceManager, scope);

  buildMissionEnvironmentalStorytelling(
    missionId,
    mapId,
    scene,
    assetManager,
    resourceManager,
    chunkManager,
    animatedProps,
    scope,
    collisionWorld
  );

  let extractionBeacon: THREE.Group | null = null;
  if (missionId === 5) {
    extractionBeacon = buildExtractionBeacon(resourceManager, scope);
    extractionBeacon.position.set(0, 0, -72);
    scene.add(extractionBeacon);
    resourceManager.register('object3d', scope, () => {
      if (extractionBeacon) scene.remove(extractionBeacon);
    });
  }

  mergeStaticChunkGeometry(chunkManager, resourceManager, scope, collisionWorld, colliderMeshes);

  globalStructureReconciliation.verifyMissionReconciliation(
    missionId,
    elevatedSurfaces,
    navPortals,
    cargoLifts,
    collisionWorld
  );

  return {
    coverNodes,
    roadWaypoints,
    supplyCrates,
    animatedProps,
    extractionBeacon,
    elevatedSurfaces,
    navPortals,
    cargoLifts,
    groundMesh,
    roadMesh,
    colliderMeshes,
  };
}
