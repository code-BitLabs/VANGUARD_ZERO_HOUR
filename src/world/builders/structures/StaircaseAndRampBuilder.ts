import * as THREE from 'three';
import { createOrientedSlopeRegion } from '@/src/physics/CollisionWorld';
import { createLadderVolume, LadderVolume } from '@/src/physics/LadderVolume';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import type { VerticalWorldContext } from '@/src/world/contracts/VerticalWorldContracts';
import {
  addRampVisualFlight,
  addVisualBox,
  buildMergedStaticMesh,
  INFANTRY_PORTAL_MASK,
  LIGHT_INFANTRY_MASK,
  StaticPartSpec,
} from './StructureMeshUtils';

/**
 * Adds a switchback staircase (2 flights + mid-landing) rising from `(baseX, baseY, baseZ)`
 * along `(dirX, dirZ)` up to `(topX, topY, topZ)`, registering `OrientedSlopeRegion`s, landing collider,
 * and bidirectional `NavPortalInput`.
 */
export function buildSwitchbackStaircase(
  ctx: VerticalWorldContext,
  id: string,
  fromSurfaceId: number,
  toSurfaceId: number,
  entryX: number,
  baseY: number,
  entryZ: number,
  exitX: number,
  topY: number,
  exitZ: number,
  runDirX: number,
  runDirZ: number,
  runLength: number,
  stairWidth = 2.4
): void {
  const { assetManager, resourceManager, collisionWorld, chunkManager, scene, scope } = ctx;
  const deckMat = assetManager.getSharedMaterial('stair_tread_steel', {
    pattern: 'metal_plate',
    repeat: [2, 4],
    roughness: 0.52,
    metalness: 0.68,
    color: 0x3b4450,
  });
  const railMat = assetManager.getSharedMaterial('stair_rail_amber', {
    color: 0xd97706,
    roughness: 0.45,
    metalness: 0.4,
  });

  const grp = new THREE.Group();
  grp.name = `${id}_stairs`;

  const latX = -runDirZ;
  const latZ = runDirX;
  const sep = stairWidth + 0.35;

  const f1StartX = entryX;
  const f1StartZ = entryZ;
  const f1StartY =
    fromSurfaceId === 0 ? collisionWorld.getTerrainHeightOnly(f1StartX, f1StartZ) : baseY;
  const midY = f1StartY + (topY - f1StartY) * 0.5;
  const f1EndX = entryX + runDirX * runLength;
  const f1EndZ = entryZ + runDirZ * runLength;

  const toExitDotLat = (exitX - entryX) * latX + (exitZ - entryZ) * latZ;
  const latSign = toExitDotLat >= 0 ? 1 : -1;
  const f2StartX = f1EndX + latX * latSign * sep;
  const f2StartZ = f1EndZ + latZ * latSign * sep;
  const f2EndX = entryX + latX * latSign * sep;
  const f2EndZ = entryZ + latZ * latSign * sep;

  const thickness = 0.42;

  if (fromSurfaceId === 0) {
    const apronW = Math.abs(runDirX) > 0.5 ? 0.9 : stairWidth + 0.1;
    const apronD = Math.abs(runDirZ) > 0.5 ? 0.9 : stairWidth + 0.1;
    const apron = addVisualBox(
      grp,
      apronW,
      0.9,
      apronD,
      f1StartX,
      f1StartY - 0.45,
      f1StartZ,
      deckMat,
      resourceManager,
      scope,
      `${id}_entry_apron`,
      false
    );
    apron.userData.skipBvh = true;
    apron.matrixAutoUpdate = false;
    apron.updateMatrix();
  }

  addRampVisualFlight(
    grp,
    f1StartX,
    f1StartY,
    f1StartZ,
    f1EndX,
    midY,
    f1EndZ,
    stairWidth,
    thickness,
    deckMat,
    railMat,
    resourceManager,
    scope,
    `${id}_flight1`,
    ctx.colliderMeshes
  );
  collisionWorld.addSlope(
    createOrientedSlopeRegion({
      id: `${id}_flight1`,
      surfaceId: toSurfaceId,
      startX: f1StartX,
      startZ: f1StartZ,
      endX: f1EndX,
      endZ: f1EndZ,
      width: stairWidth,
      startY: f1StartY,
      endY: midY,
      thickness,
      hasSideRails: true,
    })
  );

  const landCenterX = (f1EndX + f2StartX) * 0.5 + runDirX * 1.15;
  const landCenterZ = (f1EndZ + f2StartZ) * 0.5 + runDirZ * 1.15;
  const landSpanAlongRun = 2.4;
  const landSpanAlongLat = sep + stairWidth;
  const landHalfX =
    Math.abs(runDirX) * (landSpanAlongRun * 0.5) + Math.abs(latX) * (landSpanAlongLat * 0.5);
  const landHalfZ =
    Math.abs(runDirZ) * (landSpanAlongRun * 0.5) + Math.abs(latZ) * (landSpanAlongLat * 0.5);

  addVisualBox(
    grp,
    landHalfX * 2,
    0.42,
    landHalfZ * 2,
    landCenterX,
    midY - 0.21,
    landCenterZ,
    deckMat,
    resourceManager,
    scope,
    `${id}_mid_landing`
  );
  collisionWorld.addStaticBox({
    id: `${id}_mid_landing`,
    minX: landCenterX - landHalfX,
    minY: midY - 0.42,
    minZ: landCenterZ - landHalfZ,
    maxX: landCenterX + landHalfX,
    maxY: midY,
    maxZ: landCenterZ + landHalfZ,
    layer: COLLISION_LAYER.WORLD,
    tag: 'stair_landing',
    entityId: id,
  });

  const railH = 1.15;
  const railT = 0.22;
  const addLandingRail = (
    railId: string,
    cx: number,
    baseRailY: number,
    cz: number,
    w: number,
    d: number
  ) => {
    addVisualBox(
      grp,
      w,
      railH,
      d,
      cx,
      baseRailY + railH * 0.5,
      cz,
      railMat,
      resourceManager,
      scope,
      railId,
      false
    );
    collisionWorld.addStaticBox({
      id: railId,
      minX: cx - w * 0.5,
      minY: baseRailY,
      minZ: cz - d * 0.5,
      maxX: cx + w * 0.5,
      maxY: baseRailY + railH,
      maxZ: cz + d * 0.5,
      layer: COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER,
      tag: 'parapet',
      entityId: id,
    });
  };

  if (Math.abs(runDirZ) > 0.5) {
    const midBackZ = runDirZ > 0 ? landCenterZ + landHalfZ - railT * 0.5 : landCenterZ - landHalfZ + railT * 0.5;
    addLandingRail(`${id}_mid_rail_back`, landCenterX, midY, midBackZ, landHalfX * 2, railT);
    addLandingRail(`${id}_mid_rail_lat_neg`, landCenterX - landHalfX + railT * 0.5, midY, landCenterZ, railT, landHalfZ * 2);
    addLandingRail(`${id}_mid_rail_lat_pos`, landCenterX + landHalfX - railT * 0.5, midY, landCenterZ, railT, landHalfZ * 2);
  } else {
    const midBackX = runDirX > 0 ? landCenterX + landHalfX - railT * 0.5 : landCenterX - landHalfX + railT * 0.5;
    addLandingRail(`${id}_mid_rail_back`, midBackX, midY, landCenterZ, railT, landHalfZ * 2);
    addLandingRail(`${id}_mid_rail_lat_neg`, landCenterX, midY, landCenterZ - landHalfZ + railT * 0.5, landHalfX * 2, railT);
    addLandingRail(`${id}_mid_rail_lat_pos`, landCenterX, midY, landCenterZ + landHalfZ - railT * 0.5, landHalfX * 2, railT);
  }

  const pilCenterX = landCenterX + runDirX * (landSpanAlongRun * 0.42);
  const pilCenterZ = landCenterZ + runDirZ * (landSpanAlongRun * 0.42);
  const pilTerrainY = collisionWorld.getTerrainHeightOnly(pilCenterX, pilCenterZ);
  const pilBottomY = Math.min(baseY, pilTerrainY) - 0.8;
  const pilTopY = midY - 0.42;
  const pilH = Math.max(0.5, pilTopY - pilBottomY);
  addVisualBox(
    grp,
    0.44,
    pilH,
    0.44,
    pilCenterX,
    pilBottomY + pilH * 0.5,
    pilCenterZ,
    deckMat,
    resourceManager,
    scope,
    `${id}_pil`
  );
  collisionWorld.addStaticBox({
    id: `${id}_pil`,
    minX: pilCenterX - 0.24,
    minY: pilBottomY,
    minZ: pilCenterZ - 0.24,
    maxX: pilCenterX + 0.24,
    maxY: pilTopY,
    maxZ: pilCenterZ + 0.24,
    layer: COLLISION_LAYER.WORLD,
    tag: 'building_pillar',
    entityId: id,
  });

  addRampVisualFlight(
    grp,
    f2StartX,
    midY,
    f2StartZ,
    f2EndX,
    topY,
    f2EndZ,
    stairWidth,
    thickness,
    deckMat,
    railMat,
    resourceManager,
    scope,
    `${id}_flight2`,
    ctx.colliderMeshes
  );
  collisionWorld.addSlope(
    createOrientedSlopeRegion({
      id: `${id}_flight2`,
      surfaceId: toSurfaceId,
      startX: f2StartX,
      startZ: f2StartZ,
      endX: f2EndX,
      endZ: f2EndZ,
      width: stairWidth,
      startY: midY,
      endY: topY,
      thickness,
      hasSideRails: true,
    })
  );

  const topRunSpan = 2.25;
  const topRunCenterX = f2EndX - runDirX * (topRunSpan * 0.5 - 0.05);
  const topRunCenterZ = f2EndZ - runDirZ * (topRunSpan * 0.5 - 0.05);
  const latF2 = f2EndX * latX + f2EndZ * latZ;
  const latExit = exitX * latX + exitZ * latZ;
  const latMin = Math.min(latF2 - stairWidth * 0.5, latExit - 0.7);
  const latMax = Math.max(latF2 + stairWidth * 0.5, latExit + 0.7);
  const latCenter = (latMin + latMax) * 0.5;
  const latSpan = latMax - latMin;
  const topConnCenterX =
    Math.abs(runDirX) > 0.5 ? topRunCenterX : latCenter * Math.sign(latX || 1);
  const topConnCenterZ =
    Math.abs(runDirZ) > 0.5 ? topRunCenterZ : latCenter * Math.sign(latZ || 1);
  const topConnW = Math.abs(runDirX) * topRunSpan + Math.abs(latX) * latSpan;
  const topConnD = Math.abs(runDirZ) * topRunSpan + Math.abs(latZ) * latSpan;
  addVisualBox(
    grp,
    topConnW,
    0.42,
    topConnD,
    topConnCenterX,
    topY - 0.21,
    topConnCenterZ,
    deckMat,
    resourceManager,
    scope,
    `${id}_top_bridge`
  );
  const topMinX = topConnCenterX - topConnW * 0.5;
  const topMaxX = topConnCenterX + topConnW * 0.5;
  const topMinZ = topConnCenterZ - topConnD * 0.5;
  const topMaxZ = topConnCenterZ + topConnD * 0.5;
  collisionWorld.addStaticBox({
    id: `${id}_top_bridge`,
    minX: topMinX,
    minY: topY - 0.42,
    minZ: topMinZ,
    maxX: topMaxX,
    maxY: topY,
    maxZ: topMaxZ,
    layer: COLLISION_LAYER.WORLD,
    tag: 'stair_landing',
    entityId: id,
  });

  const outerLatX = -latX * latSign;
  const outerLatZ = -latZ * latSign;
  if (Math.abs(runDirZ) > 0.5) {
    const topBackZ = runDirZ > 0 ? topMinZ + railT * 0.5 : topMaxZ - railT * 0.5;
    addLandingRail(`${id}_top_rail_back`, topConnCenterX, topY, topBackZ, topConnW, railT);
    const outerFlankX = outerLatX > 0 ? topMaxX - railT * 0.5 : topMinX + railT * 0.5;
    addLandingRail(`${id}_top_rail_outer`, outerFlankX, topY, topConnCenterZ, railT, topConnD);
  } else {
    const topBackX = runDirX > 0 ? topMinX + railT * 0.5 : topMaxX - railT * 0.5;
    addLandingRail(`${id}_top_rail_back`, topBackX, topY, topConnCenterZ, railT, topConnD);
    const outerFlankZ = outerLatZ > 0 ? topMaxZ - railT * 0.5 : topMinZ + railT * 0.5;
    addLandingRail(`${id}_top_rail_outer`, topConnCenterX, topY, outerFlankZ, topConnW, railT);
  }

  chunkManager.registerObject(grp, (entryX + exitX) * 0.5, (entryZ + exitZ) * 0.5, scene);

  const risePerFlight = Math.max(Math.abs(midY - f1StartY), Math.abs(topY - midY));
  const slopeDeg = (Math.atan2(risePerFlight, Math.max(0.5, runLength)) * 180) / Math.PI;
  const pathDist = runLength * 2 + sep + 2.5;

  ctx.navPortals.push({
    portalId: ctx.nextPortalId(),
    portalKey: `portal_${id}`,
    kind: 'stair',
    fromSurfaceId,
    toSurfaceId,
    fromX: entryX - runDirX * 1.1,
    fromY: f1StartY,
    fromZ: entryZ - runDirZ * 1.1,
    toX: exitX,
    toY: topY,
    toZ: exitZ,
    fromFloorIndex: 0,
    toFloorIndex: 1,
    width: stairWidth,
    clearanceHeight: 2.3,
    slopeDeg,
    baseCost: pathDist,
    dynamicWaitCost: 0,
    allowedProfilesMask:
      stairWidth >= 2.2 ? INFANTRY_PORTAL_MASK : LIGHT_INFANTRY_MASK,
    maxConcurrentOccupants: 6,
    activeOccupants: 0,
    enabled: true,
    bidirectional: true,
  });
}

export interface ClimbableLadderOptions {
  id: string;
  x: number;
  z: number;
  bottomY?: number;
  topY: number;
  /** Outward unit normal pointing from wall into the climb lane */
  normalX: number;
  normalZ: number;
  width?: number;
  fromSurfaceId?: number;
  toSurfaceId?: number;
  anchorBottomToTerrain?: boolean;
}

/**
 * Stage 9 PHYS-09: Shared vertical climbable ladder builder used across all 5 campaign maps.
 * Generates grounded composite steel side rails, tactical amber rungs, safety grab-hoops at the roof lip,
 * wall stand-off brackets, and registers an authoritative `LadderVolume` inside `CollisionWorld`.
 */
export function buildClimbableLadder(
  ctx: VerticalWorldContext,
  opts: ClimbableLadderOptions
): LadderVolume {
  const { assetManager, resourceManager, collisionWorld, chunkManager, scene, scope } = ctx;
  const nLen = Math.hypot(opts.normalX, opts.normalZ) || 1;
  const nx = opts.normalX / nLen;
  const nz = opts.normalZ / nLen;
  const tx = -nz;
  const tz = nx;
  const width = opts.width ?? 0.92;
  const halfW = width * 0.5;

  const anchorGround = opts.anchorBottomToTerrain ?? (opts.fromSurfaceId ?? 0) === 0;
  const sampleX = opts.x + nx * 0.45;
  const sampleZ = opts.z + nz * 0.45;
  const bottomY = anchorGround
    ? collisionWorld.getTerrainHeightOnly(sampleX, sampleZ)
    : (opts.bottomY ?? 0);
  const topY = opts.topY;
  const height = Math.max(1.2, topY - bottomY);

  const railMat = assetManager.getSharedMaterial('ladder_steel_rail', {
    pattern: 'metal_plate',
    color: 0x334155,
    roughness: 0.45,
    metalness: 0.78,
  });
  const rungMat = assetManager.getSharedMaterial('stair_rail_amber', {
    color: 0xd97706,
    roughness: 0.45,
    metalness: 0.4,
  });

  const grp = new THREE.Group();
  grp.name = `${opts.id}_ladder_group`;

  // Merge vertical steel side rails & wall anchor brackets into 1 mesh, and amber rungs into 1 mesh
  // Two vertical steel side rails extending +1.05m above topY as rooftop safety grab posts
  // and -0.45m below bottomY into terrain for rock-solid grounding on slopes
  const railBottomY = bottomY - 0.45;
  const railTopY = topY + 1.05;
  const railH = railTopY - railBottomY;
  const railAndBracketParts: StaticPartSpec[] = [];
  for (const side of [-1, 1]) {
    railAndBracketParts.push({
      geo: new THREE.BoxGeometry(0.08, railH, 0.08),
      x: opts.x + tx * side * halfW,
      y: railBottomY + railH * 0.5,
      z: opts.z + tz * side * halfW,
    });
  }

  const yaw = Math.atan2(nx, nz);
  for (let by = bottomY + 1.0; by <= topY - 0.3; by += 2.2) {
    for (const side of [-1, 1]) {
      railAndBracketParts.push({
        geo: new THREE.BoxGeometry(0.08, 0.08, 0.28),
        x: opts.x + tx * side * halfW - nx * 0.14,
        y: by,
        z: opts.z + tz * side * halfW - nz * 0.14,
        ry: yaw,
      });
    }
  }
  const mergedRails = buildMergedStaticMesh(
    railAndBracketParts,
    railMat,
    resourceManager,
    scope,
    `${opts.id}_rails_merged`,
    false,
    true,
    true
  );
  if (mergedRails) grp.add(mergedRails);

  // Horizontal climb rungs spaced every 0.34m along the vertical span
  const rungSpacing = 0.34;
  const rungCount = Math.max(3, Math.floor((height - 0.2) / rungSpacing));
  const rungParts: StaticPartSpec[] = [];
  for (let i = 0; i < rungCount; i++) {
    const ry = bottomY + 0.3 + i * rungSpacing;
    if (ry > topY - 0.06) break;
    const rungGeo = new THREE.CylinderGeometry(0.028, 0.028, width, 6);
    rungGeo.rotateZ(Math.PI * 0.5);
    rungParts.push({
      geo: rungGeo,
      x: opts.x,
      y: ry,
      z: opts.z,
      ry: yaw,
    });
  }
  const mergedRungs = buildMergedStaticMesh(
    rungParts,
    rungMat,
    resourceManager,
    scope,
    `${opts.id}_rungs_merged`,
    false,
    true,
    true
  );
  if (mergedRungs) grp.add(mergedRungs);

  chunkManager.registerObject(grp, opts.x, opts.z, scene);

  const volume = createLadderVolume({
    id: opts.id,
    x: opts.x,
    z: opts.z,
    bottomY,
    topY,
    normalX: nx,
    normalZ: nz,
    width,
    topExitX: opts.x - nx * 1.15,
    topExitZ: opts.z - nz * 1.15,
    bottomExitX: opts.x + nx * 0.95,
    bottomExitZ: opts.z + nz * 0.95,
    fromSurfaceId: opts.fromSurfaceId ?? 0,
    toSurfaceId: opts.toSurfaceId ?? 0,
  });
  collisionWorld.addLadder(volume);
  return volume;
}

