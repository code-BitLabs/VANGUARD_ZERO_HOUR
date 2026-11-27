import * as THREE from 'three';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import type { VerticalWorldContext } from '@/src/world/contracts/VerticalWorldContracts';
import { globalStructureReconciliation } from '@/src/world/StructureReconciliationRegistry';
import {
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

// The walkable watchtower shell lives in its own cohesive module; it is re-exported here so
// existing call sites keep importing it from the building-shell facade.
export { buildWalkableWatchtower } from './WatchtowerShellBuilder';
