import * as THREE from 'three';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import type { VerticalWorldContext } from '@/src/world/contracts/VerticalWorldContracts';
import { globalStructureReconciliation } from '@/src/world/StructureReconciliationRegistry';
import {
  addVisualBox,
  buildMergedStaticMesh,
  StaticPartSpec,
} from './StructureMeshUtils';
import {
  buildSwitchbackStaircase,
  buildClimbableLadder,
} from './StaircaseAndRampBuilder';

export interface RooftopAccessOptions {
  buildingId: string;
  x: number;
  baseY: number;
  z: number;
  width: number;
  depth: number;
  roofY: number;
  accessSide: '+x' | '-x';
  accessType: 'switchback_stair' | 'lift_only';
  parapetHeight?: number;
  liftBridgeZ?: number;
  /** Optional secondary exterior tactical climbable ladder (auto-cuts parapet opening) */
  ladderAccess?: {
    side: '+z' | '-z' | '+x' | '-x';
    offsetAlongWall?: number;
  };
}

/**
 * Adds a walkable rooftop deck collider (`roofY`), `1.15m` perimeter parapets with firing embrasure gaps
 * and stair/lift entry opening, rooftop cover nodes, `ElevatedNavSurfaceDescriptor`,
 * and exterior switchback staircase connecting ground `0` -> rooftop `surfaceId` (when not `lift_only`).
 */
export function buildBuildingRooftopAccess(
  ctx: VerticalWorldContext,
  opts: RooftopAccessOptions
): number {
  const { assetManager, resourceManager, collisionWorld, chunkManager, scene, scope, coverNodes } = ctx;
  const surfaceId = ctx.nextSurfaceId();
  const halfW = opts.width * 0.5;
  const halfD = opts.depth * 0.5;
  const parapetH = opts.parapetHeight ?? 1.15;
  const parapetT = 0.42;

  const parapetMat = assetManager.getSharedMaterial('roof_parapet_concrete', {
    pattern: 'concrete',
    repeat: [2, 1],
    roughness: 0.85,
    color: 0x626973,
  });

  const grp = new THREE.Group();
  grp.name = `${opts.buildingId}_rooftop_parapets`;

  // Compute stair exit Z BEFORE building parapets so the parapet opening
  // is ALWAYS centered directly on the physical top landing with zero blockage.
  const sideSign = opts.accessSide === '+x' ? 1 : -1;
  const stairRunLen = Math.min(8.2, Math.max(6.2, (opts.roofY - opts.baseY) * 1.1));
  const clampedStairEntryZ = Math.max(
    opts.z - halfD + 2.5,
    Math.min(opts.z + halfD - 2.5, opts.z - stairRunLen * 0.5)
  );

  const gapCenterZ =
    opts.accessType === 'switchback_stair'
      ? clampedStairEntryZ
      : (opts.liftBridgeZ ?? opts.z);
  const gateGapHalfZ = 2.05;

  const parapetParts: StaticPartSpec[] = [];
  const parapetColliderIds: string[] = [];

  // +Z & -Z parapets with central firing embrasure gap (2.4m wide — also cleanly accommodates center +z/-z ladders)
  for (const zSign of [-1, 1]) {
    const pz = opts.z + zSign * (halfD - parapetT * 0.5);
    const ladderOnThisWall =
      opts.ladderAccess &&
      ((zSign === 1 && opts.ladderAccess.side === '+z') ||
        (zSign === -1 && opts.ladderAccess.side === '-z'));
    const gapCenterX = ladderOnThisWall ? opts.x + (opts.ladderAccess?.offsetAlongWall ?? 0) : opts.x;
    const gapHalfX = 1.25;
    const minSideX = opts.x - halfW;
    const maxSideX = opts.x + halfW;
    for (const [segIdx, sMin, sMax] of [
      [-1, minSideX, gapCenterX - gapHalfX],
      [1, gapCenterX + gapHalfX, maxSideX],
    ] as const) {
      const segW = sMax - sMin;
      if (segW < 0.8) continue;
      const px = (sMin + sMax) * 0.5;
      const colId = `${opts.buildingId}_parapet_z_${zSign}_${segIdx}`;
      parapetParts.push({
        geo: new THREE.BoxGeometry(segW, parapetH, parapetT),
        x: px,
        y: opts.roofY + parapetH * 0.5,
        z: pz,
      });
      parapetColliderIds.push(colId);
      collisionWorld.addStaticBox({
        id: colId,
        minX: sMin,
        minY: opts.roofY,
        minZ: pz - parapetT * 0.5,
        maxX: sMax,
        maxY: opts.roofY + parapetH,
        maxZ: pz + parapetT * 0.5,
        layer: COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER,
        tag: 'parapet',
        entityId: opts.buildingId,
      });
    }
  }

  // +X & -X parapets: leave stair/ramp/lift entry gap on accessSide centered directly on gapCenterZ
  for (const xSign of [-1, 1]) {
    const px = opts.x + xSign * (halfW - parapetT * 0.5);
    const ladderOnThisWall =
      opts.ladderAccess &&
      ((xSign === 1 && opts.ladderAccess.side === '+x') ||
        (xSign === -1 && opts.ladderAccess.side === '-x'));
    const gapHalf =
      xSign === sideSign ? gateGapHalfZ : ladderOnThisWall ? 1.2 : 1.0;
    const localGapZ =
      xSign === sideSign
        ? gapCenterZ
        : ladderOnThisWall
          ? opts.z + (opts.ladderAccess?.offsetAlongWall ?? 0)
          : opts.z;
    const minSideZ = opts.z - halfD + parapetT;
    const maxSideZ = opts.z + halfD - parapetT;
    const leftSegMin = minSideZ;
    const leftSegMax = localGapZ - gapHalf;
    const rightSegMin = localGapZ + gapHalf;
    const rightSegMax = maxSideZ;

    for (const [segIdx, sMin, sMax] of [
      [0, leftSegMin, leftSegMax],
      [1, rightSegMin, rightSegMax],
    ] as const) {
      const segD = sMax - sMin;
      if (segD < 0.8) continue;
      const pz = (sMin + sMax) * 0.5;
      const colId = `${opts.buildingId}_parapet_x_${xSign}_${segIdx}`;
      parapetParts.push({
        geo: new THREE.BoxGeometry(parapetT, parapetH, segD),
        x: px,
        y: opts.roofY + parapetH * 0.5,
        z: pz,
      });
      parapetColliderIds.push(colId);
      collisionWorld.addStaticBox({
        id: colId,
        minX: px - parapetT * 0.5,
        minY: opts.roofY,
        minZ: sMin,
        maxX: px + parapetT * 0.5,
        maxY: opts.roofY + parapetH,
        maxZ: sMax,
        layer: COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER,
        tag: 'parapet',
        entityId: opts.buildingId,
      });
    }
  }

  const mergedParapets = buildMergedStaticMesh(
    parapetParts,
    parapetMat,
    resourceManager,
    scope,
    `${opts.buildingId}_parapets_merged`,
    true,
    true,
    false
  );
  if (mergedParapets) {
    grp.add(mergedParapets);
    if (ctx.colliderMeshes) {
      for (const colId of parapetColliderIds) {
        ctx.colliderMeshes.set(colId, mergedParapets);
      }
    }
  }

  chunkManager.registerObject(grp, opts.x, opts.z, scene);

  // Register rooftop cover nodes tucked inside each parapet
  coverNodes.push(
    new THREE.Vector3(opts.x - halfW + 2.0, opts.roofY, opts.z - halfD + 2.0),
    new THREE.Vector3(opts.x + halfW - 2.0, opts.roofY, opts.z - halfD + 2.0),
    new THREE.Vector3(opts.x - halfW + 2.0, opts.roofY, opts.z + halfD - 2.0),
    new THREE.Vector3(opts.x + halfW - 2.0, opts.roofY, opts.z + halfD - 2.0)
  );

  // Register bounded ElevatedNavSurface
  ctx.elevatedSurfaces.push({
    surfaceId,
    name: `${opts.buildingId}_rooftop`,
    minX: opts.x - halfW,
    maxX: opts.x + halfW,
    minZ: opts.z - halfD,
    maxZ: opts.z + halfD,
    elevationY: opts.roofY,
    cellSize: 1.25,
  });

  // Exterior staircase or single assault ramp
  const stairEdgeX = opts.x + sideSign * (halfW + 1.5);
  const deckEntryX = opts.x + sideSign * (halfW - 1.3);

  if (opts.accessType === 'switchback_stair') {
    buildSwitchbackStaircase(
      ctx,
      `${opts.buildingId}_stair`,
      0,
      surfaceId,
      stairEdgeX + sideSign * 2.75,
      opts.baseY,
      clampedStairEntryZ,
      deckEntryX,
      opts.roofY,
      clampedStairEntryZ,
      0,
      1,
      stairRunLen,
      2.4
    );
  }

  // Optional secondary vertical climbable ladder aligned with the parapet opening
  if (opts.ladderAccess) {
    const off = opts.ladderAccess.offsetAlongWall ?? 0;
    let lx = opts.x;
    let lz = opts.z;
    let nx = 0;
    let nz = 0;
    if (opts.ladderAccess.side === '+z') {
      lx = opts.x + off;
      lz = opts.z + halfD + 0.14;
      nz = 1;
    } else if (opts.ladderAccess.side === '-z') {
      lx = opts.x + off;
      lz = opts.z - halfD - 0.14;
      nz = -1;
    } else if (opts.ladderAccess.side === '+x') {
      lx = opts.x + halfW + 0.14;
      lz = opts.z + off;
      nx = 1;
    } else {
      lx = opts.x - halfW - 0.14;
      lz = opts.z + off;
      nx = -1;
    }
    buildClimbableLadder(ctx, {
      id: `${opts.buildingId}_ladder`,
      x: lx,
      z: lz,
      bottomY: opts.baseY,
      topY: opts.roofY,
      normalX: nx,
      normalZ: nz,
      fromSurfaceId: 0,
      toSurfaceId: surfaceId,
      anchorBottomToTerrain: true,
    });
  }

  globalStructureReconciliation.registerStructure({
    missionId: ctx.missionId ?? 1,
    structureId: `${opts.buildingId}_rooftop`,
    kind: 'rooftop_access',
    visualKitId: 'kit_urban_concrete_midrise',
    centerX: opts.x,
    centerZ: opts.z,
    baseY: opts.baseY,
    authoritativeWalkableSopY: opts.roofY,
    width: opts.width,
    depth: opts.depth,
    parapetHeight: parapetH,
    surfaceIds: [surfaceId],
    portalKeys: ctx.navPortals
      .filter((np) => np.toSurfaceId === surfaceId || np.fromSurfaceId === surfaceId)
      .map((np) => np.portalKey),
    colliderIds: [`${opts.buildingId}_parapet_z_-1_-1`, `${opts.buildingId}_parapet_z_1_1`],
  });

  return surfaceId;
}

/**
 * Upgrades or places a walkable 9.0m Watchtower with 2-flight 2.4m switchback ramp,
 * 5.2x5.2m upper deck, 1.15m perimeter firing parapets, roof canopy, ElevatedNavSurface,
 * and bidirectional NavPortal.
 */
export function buildWalkableWatchtower(
  ctx: VerticalWorldContext,
  id: string,
  x: number,
  z: number,
  baseY: number,
  rampSide: '+x' | '-x' = '+x',
  runDirZ: 1 | -1 = 1
): number {
  const { assetManager, resourceManager, collisionWorld, chunkManager, scene, scope, coverNodes } = ctx;
  const deckY = baseY + 9.0;
  const surfaceId = ctx.nextSurfaceId();
  const halfDeck = 2.6;

  const steel = assetManager.getSharedMaterial('tower_steel_v2', {
    pattern: 'metal_plate',
    roughness: 0.48,
    metalness: 0.7,
    color: 0x4b5563,
  });
  const railMat = assetManager.getSharedMaterial('stair_rail_amber', {
    color: 0xd97706,
    roughness: 0.45,
    metalness: 0.4,
  });

  const grp = new THREE.Group();
  grp.name = `${id}_walkable_watchtower`;

  const towerSteelParts: StaticPartSpec[] = [];
  const towerColliderIds: string[] = [];

  // 4 Corner support legs at ±2.0m — Stage 9 PHYS-05: extend legs deep into sloped terrain so none float
  for (const [lx, lz, tagIdx] of [
    [-2.0, -2.0, 'NW'],
    [2.0, -2.0, 'NE'],
    [-2.0, 2.0, 'SW'],
    [2.0, 2.0, 'SE'],
  ] as const) {
    const legTerrainY = collisionWorld.getTerrainHeightOnly(x + lx, z + lz);
    const legBottomY = Math.min(baseY, legTerrainY) - 1.2;
    const legH = Math.max(9.2, deckY - legBottomY);
    towerSteelParts.push({
      geo: new THREE.CylinderGeometry(0.22, 0.28, legH, 8),
      x: x + lx,
      y: legBottomY + legH * 0.5,
      z: z + lz,
    });
    const legColId = `${id}_leg_${tagIdx}`;
    towerColliderIds.push(legColId);
    collisionWorld.addStaticBox({
      id: legColId,
      minX: x + lx - 0.3,
      minY: legBottomY,
      minZ: z + lz - 0.3,
      maxX: x + lx + 0.3,
      maxY: deckY,
      maxZ: z + lz + 0.3,
      layer: COLLISION_LAYER.WORLD,
      tag: 'building_pillar',
      entityId: id,
    });
  }

  // Main 5.2 x 5.2m elevated platform deck at y = deckY
  towerSteelParts.push({
    geo: new THREE.BoxGeometry(5.2, 0.45, 5.2),
    x,
    y: deckY - 0.225,
    z,
  });
  towerColliderIds.push(`${id}_deck`);
  collisionWorld.addStaticBox({
    id: `${id}_deck`,
    minX: x - halfDeck,
    minY: deckY - 0.45,
    minZ: z - halfDeck,
    maxX: x + halfDeck,
    maxY: deckY,
    maxZ: z + halfDeck,
    layer: COLLISION_LAYER.WORLD,
    tag: 'elevated_deck',
    entityId: id,
  });

  // Elevated canopy roof supported by thin upper posts (`deckY + 2.4 .. deckY + 3.2`, ample 2.4m standing headroom!)
  towerSteelParts.push({
    geo: new THREE.BoxGeometry(5.6, 0.35, 5.6),
    x,
    y: deckY + 2.65,
    z,
  });
  towerColliderIds.push(`${id}_canopy_roof`);
  collisionWorld.addStaticBox({
    id: `${id}_canopy_roof`,
    minX: x - 2.8,
    minY: deckY + 2.48,
    minZ: z - 2.8,
    maxX: x + 2.8,
    maxY: deckY + 2.85,
    maxZ: z + 2.8,
    layer: COLLISION_LAYER.WORLD,
    tag: 'building_roof',
    entityId: id,
  });

  // Merge steel corner canopy posts & structural braces into the same tower steel mesh
  for (const [cx, cz] of [
    [-2.2, -2.2],
    [2.2, -2.2],
    [-2.2, 2.2],
    [2.2, 2.2],
  ] as const) {
    towerSteelParts.push({
      geo: new THREE.CylinderGeometry(0.08, 0.08, 2.55, 6),
      x: x + cx,
      y: deckY + 1.25,
      z: z + cz,
    });
  }
  for (const braceY of [baseY + 3.0, baseY + 6.4]) {
    for (const zSign of [-1, 1]) {
      towerSteelParts.push({
        geo: new THREE.BoxGeometry(3.9, 0.14, 0.14),
        x,
        y: braceY,
        z: z + zSign * 2.0,
        rz: zSign * 0.34,
      });
    }
  }
  const mergedTowerSteel = buildMergedStaticMesh(
    towerSteelParts,
    steel,
    resourceManager,
    scope,
    `${id}_steel_merged`,
    true,
    true,
    false
  );
  if (mergedTowerSteel) {
    grp.add(mergedTowerSteel);
    if (ctx.colliderMeshes) {
      for (const cid of towerColliderIds) ctx.colliderMeshes.set(cid, mergedTowerSteel);
    }
  }

  // 1.15m perimeter parapets on 3 closed sides + open side facing ramp entry (merged into 1 mesh)
  const pH = 1.15;
  const sideSign = rampSide === '+x' ? 1 : -1;
  const towerParapetParts: StaticPartSpec[] = [];
  const towerParapetIds: string[] = [];
  // North (-Z) and South (+Z) full parapets
  for (const zSign of [-1, 1]) {
    const pz = z + zSign * (halfDeck - 0.16);
    const colId = `${id}_parapet_z_${zSign}`;
    towerParapetParts.push({
      geo: new THREE.BoxGeometry(5.0, pH, 0.32),
      x,
      y: deckY + pH * 0.5,
      z: pz,
    });
    towerParapetIds.push(colId);
    collisionWorld.addStaticBox({
      id: colId,
      minX: x - 2.5,
      minY: deckY,
      minZ: pz - 0.16,
      maxX: x + 2.5,
      maxY: deckY + pH,
      maxZ: pz + 0.16,
      layer: COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER,
      tag: 'parapet',
      entityId: id,
    });
  }
  // Opposite X side parapet split around a clean 1.5m central opening for the tactical vertical ladder
  const oppPx = x - sideSign * (halfDeck - 0.16);
  for (const [segIdx, sMin, sMax] of [
    [0, z - 2.3, z - 0.75],
    [1, z + 0.75, z + 2.3],
  ] as const) {
    const segD = sMax - sMin;
    const pz = (sMin + sMax) * 0.5;
    const colId = `${id}_parapet_opp_${segIdx}`;
    towerParapetParts.push({
      geo: new THREE.BoxGeometry(0.32, pH, segD),
      x: oppPx,
      y: deckY + pH * 0.5,
      z: pz,
    });
    towerParapetIds.push(colId);
    collisionWorld.addStaticBox({
      id: colId,
      minX: oppPx - 0.16,
      minY: deckY,
      minZ: sMin,
      maxX: oppPx + 0.16,
      maxY: deckY + pH,
      maxZ: sMax,
      layer: COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER,
      tag: 'parapet',
      entityId: id,
    });
  }
  const mergedTowerParapets = buildMergedStaticMesh(
    towerParapetParts,
    railMat,
    resourceManager,
    scope,
    `${id}_parapets_merged`,
    true,
    true,
    false
  );
  if (mergedTowerParapets) {
    grp.add(mergedTowerParapets);
    if (ctx.colliderMeshes) {
      for (const cid of towerParapetIds) ctx.colliderMeshes.set(cid, mergedTowerParapets);
    }
  }

  // Dual roof floodlight pods on canopy edge (non-shadow casting emissive trim)
  const lampMat = assetManager.getSharedMaterial('watchtower_lamp_emissive', {
    color: 0xfef08a,
    emissive: 0xfacc15,
    emissiveIntensity: 0.85,
  });
  for (const zSign of [-1, 1]) {
    const flood = addVisualBox(
      grp,
      0.48,
      0.24,
      0.32,
      x - sideSign * 2.65,
      deckY + 2.42,
      z + zSign * 1.4,
      lampMat,
      resourceManager,
      scope,
      `${id}_floodlight_${zSign}`,
      false
    );
    flood.userData.skipBvh = true;
    flood.matrixAutoUpdate = false;
    flood.updateMatrix();
  }

  chunkManager.registerObject(grp, x, z, scene);

  // Elevated cover nodes on deck
  coverNodes.push(
    new THREE.Vector3(x - sideSign * 1.1, deckY, z - 1.2),
    new THREE.Vector3(x - sideSign * 1.1, deckY, z + 1.2)
  );

  // Bounded nav surface for watchtower deck
  ctx.elevatedSurfaces.push({
    surfaceId,
    name: `${id}_deck`,
    minX: x - halfDeck,
    maxX: x + halfDeck,
    minZ: z - halfDeck,
    maxZ: z + halfDeck,
    elevationY: deckY,
    cellSize: 1.0,
  });

  // Switchback 2-flight stair-ramp (0 -> +4.5m landing -> +9.0m deck, ~28° pitch)
  // Stage 9 PHYS-05: Align entryZ === z so Flight 2 terminates squarely into the open deck side with zero parapet overlap!
  const f1X = x + sideSign * (halfDeck + 4.25);
  buildSwitchbackStaircase(
    ctx,
    `${id}_stair`,
    0,
    surfaceId,
    f1X,
    baseY,
    z,
    x + sideSign * 1.3,
    deckY,
    z,
    0,
    runDirZ,
    8.4,
    2.4
  );

  // Stage 9 PHYS-09: Secondary tactical vertical climbable ladder on the opposite watchtower flank
  buildClimbableLadder(ctx, {
    id: `${id}_ladder`,
    x: x - sideSign * (halfDeck + 0.14),
    z,
    bottomY: baseY,
    topY: deckY,
    normalX: -sideSign,
    normalZ: 0,
    fromSurfaceId: 0,
    toSurfaceId: surfaceId,
    anchorBottomToTerrain: true,
  });

  globalStructureReconciliation.registerStructure({
    missionId: ctx.missionId ?? 1,
    structureId: id,
    kind: 'walkable_watchtower_9m',
    visualKitId: 'kit_walkable_watchtower_9m',
    centerX: x,
    centerZ: z,
    baseY,
    authoritativeWalkableSopY: deckY,
    midLandingY: baseY + 4.5,
    width: 5.2,
    depth: 5.2,
    parapetHeight: pH,
    surfaceIds: [surfaceId],
    portalKeys: [`portal_${id}_stair`],
    colliderIds: [`${id}_deck`, `${id}_canopy_roof`, `${id}_stair_mid_landing`, `${id}_stair_top_bridge`],
  });

  return surfaceId;
}
