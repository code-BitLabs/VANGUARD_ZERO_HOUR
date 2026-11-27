import * as THREE from 'three';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import type { VerticalWorldContext } from '@/src/world/contracts/VerticalWorldContracts';
import { globalStructureReconciliation } from '@/src/world/StructureReconciliationRegistry';
import { addVisualBox, buildMergedStaticMesh, StaticPartSpec } from './StructureMeshUtils';
import { buildClimbableLadder, buildSwitchbackStaircase } from './StaircaseAndRampBuilder';

/**
 * Immutable placement frame shared by the watchtower component builders.
 * Coordinates and derived elevations are computed once so every component agrees on the
 * same geometry; components never carry mutable state between them.
 */
interface WatchtowerFrame {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly baseY: number;
  readonly deckY: number;
  readonly halfDeck: number;
  readonly sideSign: 1 | -1;
  readonly parapetHeight: number;
  readonly surfaceId: number;
}

/**
 * Upgrades or places a walkable 9.0m Watchtower with 2-flight 2.4m switchback ramp,
 * 5.2x5.2m upper deck, 1.15m perimeter firing parapets, roof canopy, ElevatedNavSurface,
 * and bidirectional NavPortal.
 *
 * The body reads as the tower's anatomy in build order. Each component builder emits its own
 * static parts, colliders and collider-mesh wiring in place: collider emission order is
 * interleaved with part emission and must not be separated (collider indexing depends on it).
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
  const { assetManager, resourceManager, chunkManager, scene, scope } = ctx;
  const surfaceId = ctx.nextSurfaceId();
  const frame: WatchtowerFrame = {
    id,
    x,
    z,
    baseY,
    deckY: baseY + 9.0,
    halfDeck: 2.6,
    sideSign: rampSide === '+x' ? 1 : -1,
    parapetHeight: 1.15,
    surfaceId,
  };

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

  // Structural steel — legs, deck slab, canopy roof and bracing merge into one static mesh.
  const towerSteelParts: StaticPartSpec[] = [];
  const towerColliderIds: string[] = [];
  buildSupportLegs(ctx, frame, towerSteelParts, towerColliderIds);
  buildDeckAndCanopy(ctx, frame, towerSteelParts, towerColliderIds);
  buildCanopyBracing(frame, towerSteelParts);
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
  attachMergedParts(grp, mergedTowerSteel, towerColliderIds, ctx.colliderMeshes);

  // 1.15m perimeter parapets on 3 closed sides + open side facing ramp entry.
  const towerParapetParts: StaticPartSpec[] = [];
  const towerParapetIds: string[] = [];
  buildRailingRing(ctx, frame, towerParapetParts, towerParapetIds);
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
  attachMergedParts(grp, mergedTowerParapets, towerParapetIds, ctx.colliderMeshes);

  buildFloodlightPods(ctx, grp, frame);

  chunkManager.registerObject(grp, x, z, scene);

  publishDeckNavigation(ctx, frame);

  buildStairFlight(ctx, frame, runDirZ);
  buildAccessLadder(ctx, frame);
  registerWatchtowerStructure(ctx, frame);

  return surfaceId;
}

/** Adds a merged static mesh to the tower group and maps its collider ids back to that mesh. */
function attachMergedParts(
  grp: THREE.Group,
  merged: THREE.Mesh | null,
  colliderIds: readonly string[],
  colliderMeshes: Map<string, THREE.Mesh> | undefined
): void {
  if (!merged) return;
  grp.add(merged);
  if (!colliderMeshes) return;
  for (const cid of colliderIds) colliderMeshes.set(cid, merged);
}

/** Elevated cover nodes on the deck plus the bounded nav surface the deck advertises. */
function publishDeckNavigation(ctx: VerticalWorldContext, frame: WatchtowerFrame): void {
  ctx.coverNodes.push(
    new THREE.Vector3(frame.x - frame.sideSign * 1.1, frame.deckY, frame.z - 1.2),
    new THREE.Vector3(frame.x - frame.sideSign * 1.1, frame.deckY, frame.z + 1.2)
  );
  ctx.elevatedSurfaces.push({
    surfaceId: frame.surfaceId,
    name: `${frame.id}_deck`,
    minX: frame.x - frame.halfDeck,
    maxX: frame.x + frame.halfDeck,
    minZ: frame.z - frame.halfDeck,
    maxZ: frame.z + frame.halfDeck,
    elevationY: frame.deckY,
    cellSize: 1.0,
  });
}

/** 4 corner legs at ±2.0m — extend deep into sloped terrain so none float (Stage 9 PHYS-05). */
function buildSupportLegs(
  ctx: VerticalWorldContext,
  frame: WatchtowerFrame,
  parts: StaticPartSpec[],
  colliderIds: string[]
): void {
  for (const [lx, lz, tagIdx] of [
    [-2.0, -2.0, 'NW'],
    [2.0, -2.0, 'NE'],
    [-2.0, 2.0, 'SW'],
    [2.0, 2.0, 'SE'],
  ] as const) {
    const legTerrainY = ctx.collisionWorld.getTerrainHeightOnly(frame.x + lx, frame.z + lz);
    const legBottomY = Math.min(frame.baseY, legTerrainY) - 1.2;
    const legH = Math.max(9.2, frame.deckY - legBottomY);
    parts.push({
      geo: new THREE.CylinderGeometry(0.22, 0.28, legH, 8),
      x: frame.x + lx,
      y: legBottomY + legH * 0.5,
      z: frame.z + lz,
    });
    const legColId = `${frame.id}_leg_${tagIdx}`;
    colliderIds.push(legColId);
    ctx.collisionWorld.addStaticBox({
      id: legColId,
      minX: frame.x + lx - 0.3,
      minY: legBottomY,
      minZ: frame.z + lz - 0.3,
      maxX: frame.x + lx + 0.3,
      maxY: frame.deckY,
      maxZ: frame.z + lz + 0.3,
      layer: COLLISION_LAYER.WORLD,
      tag: 'building_pillar',
      entityId: frame.id,
    });
  }
}

/** 5.2 x 5.2m elevated platform deck at `deckY` plus the canopy roof above it. */
function buildDeckAndCanopy(
  ctx: VerticalWorldContext,
  frame: WatchtowerFrame,
  parts: StaticPartSpec[],
  colliderIds: string[]
): void {
  parts.push({
    geo: new THREE.BoxGeometry(5.2, 0.45, 5.2),
    x: frame.x,
    y: frame.deckY - 0.225,
    z: frame.z,
  });
  colliderIds.push(`${frame.id}_deck`);
  ctx.collisionWorld.addStaticBox({
    id: `${frame.id}_deck`,
    minX: frame.x - frame.halfDeck,
    minY: frame.deckY - 0.45,
    minZ: frame.z - frame.halfDeck,
    maxX: frame.x + frame.halfDeck,
    maxY: frame.deckY,
    maxZ: frame.z + frame.halfDeck,
    layer: COLLISION_LAYER.WORLD,
    tag: 'elevated_deck',
    entityId: frame.id,
  });

  // Canopy roof held at `deckY + 2.4 .. deckY + 3.2` — ample 2.4m standing headroom.
  parts.push({
    geo: new THREE.BoxGeometry(5.6, 0.35, 5.6),
    x: frame.x,
    y: frame.deckY + 2.65,
    z: frame.z,
  });
  colliderIds.push(`${frame.id}_canopy_roof`);
  ctx.collisionWorld.addStaticBox({
    id: `${frame.id}_canopy_roof`,
    minX: frame.x - 2.8,
    minY: frame.deckY + 2.48,
    minZ: frame.z - 2.8,
    maxX: frame.x + 2.8,
    maxY: frame.deckY + 2.85,
    maxZ: frame.z + 2.8,
    layer: COLLISION_LAYER.WORLD,
    tag: 'building_roof',
    entityId: frame.id,
  });
}

/** Thin canopy corner posts plus the two diagonal braces per deck face. */
function buildCanopyBracing(frame: WatchtowerFrame, parts: StaticPartSpec[]): void {
  for (const [cx, cz] of [
    [-2.2, -2.2],
    [2.2, -2.2],
    [-2.2, 2.2],
    [2.2, 2.2],
  ] as const) {
    parts.push({
      geo: new THREE.CylinderGeometry(0.08, 0.08, 2.55, 6),
      x: frame.x + cx,
      y: frame.deckY + 1.25,
      z: frame.z + cz,
    });
  }
  for (const braceY of [frame.baseY + 3.0, frame.baseY + 6.4]) {
    for (const zSign of [-1, 1]) {
      parts.push({
        geo: new THREE.BoxGeometry(3.9, 0.14, 0.14),
        x: frame.x,
        y: braceY,
        z: frame.z + zSign * 2.0,
        rz: zSign * 0.34,
      });
    }
  }
}

/** 1.15m perimeter parapets on three closed sides, open toward the ramp, ladder gap opposite. */
function buildRailingRing(
  ctx: VerticalWorldContext,
  frame: WatchtowerFrame,
  parts: StaticPartSpec[],
  colliderIds: string[]
): void {
  const pH = frame.parapetHeight;
  // North (-Z) and South (+Z) full parapets
  for (const zSign of [-1, 1]) {
    const pz = frame.z + zSign * (frame.halfDeck - 0.16);
    const colId = `${frame.id}_parapet_z_${zSign}`;
    parts.push({
      geo: new THREE.BoxGeometry(5.0, pH, 0.32),
      x: frame.x,
      y: frame.deckY + pH * 0.5,
      z: pz,
    });
    colliderIds.push(colId);
    ctx.collisionWorld.addStaticBox({
      id: colId,
      minX: frame.x - 2.5,
      minY: frame.deckY,
      minZ: pz - 0.16,
      maxX: frame.x + 2.5,
      maxY: frame.deckY + pH,
      maxZ: pz + 0.16,
      layer: COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER,
      tag: 'parapet',
      entityId: frame.id,
    });
  }
  // Opposite X side parapet split around a clean 1.5m central opening for the tactical ladder
  const oppPx = frame.x - frame.sideSign * (frame.halfDeck - 0.16);
  for (const [segIdx, sMin, sMax] of [
    [0, frame.z - 2.3, frame.z - 0.75],
    [1, frame.z + 0.75, frame.z + 2.3],
  ] as const) {
    const segD = sMax - sMin;
    const pz = (sMin + sMax) * 0.5;
    const colId = `${frame.id}_parapet_opp_${segIdx}`;
    parts.push({
      geo: new THREE.BoxGeometry(0.32, pH, segD),
      x: oppPx,
      y: frame.deckY + pH * 0.5,
      z: pz,
    });
    colliderIds.push(colId);
    ctx.collisionWorld.addStaticBox({
      id: colId,
      minX: oppPx - 0.16,
      minY: frame.deckY,
      minZ: sMin,
      maxX: oppPx + 0.16,
      maxY: frame.deckY + pH,
      maxZ: sMax,
      layer: COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER,
      tag: 'parapet',
      entityId: frame.id,
    });
  }
}

/** Dual roof floodlight pods on the canopy edge (non-shadow casting emissive trim). */
function buildFloodlightPods(
  ctx: VerticalWorldContext,
  grp: THREE.Group,
  frame: WatchtowerFrame
): void {
  const lampMat = ctx.assetManager.getSharedMaterial('watchtower_lamp_emissive', {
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
      frame.x - frame.sideSign * 2.65,
      frame.deckY + 2.42,
      frame.z + zSign * 1.4,
      lampMat,
      ctx.resourceManager,
      ctx.scope,
      `${frame.id}_floodlight_${zSign}`,
      false
    );
    flood.userData.skipBvh = true;
    flood.matrixAutoUpdate = false;
    flood.updateMatrix();
  }
}

/** Switchback 2-flight stair-ramp: ground (0) -> +4.5m landing -> deck, ~28° pitch. */
function buildStairFlight(
  ctx: VerticalWorldContext,
  frame: WatchtowerFrame,
  runDirZ: 1 | -1
): void {
  // Stage 9 PHYS-05: entryZ === z so Flight 2 terminates squarely into the open deck side
  // with zero parapet overlap.
  const flightOneX = frame.x + frame.sideSign * (frame.halfDeck + 4.25);
  buildSwitchbackStaircase(
    ctx,
    `${frame.id}_stair`,
    0,
    frame.surfaceId,
    flightOneX,
    frame.baseY,
    frame.z,
    frame.x + frame.sideSign * 1.3,
    frame.deckY,
    frame.z,
    0,
    runDirZ,
    8.4,
    2.4
  );
}

/** Stage 9 PHYS-09: secondary tactical vertical climbable ladder on the opposite flank. */
function buildAccessLadder(ctx: VerticalWorldContext, frame: WatchtowerFrame): void {
  buildClimbableLadder(ctx, {
    id: `${frame.id}_ladder`,
    x: frame.x - frame.sideSign * (frame.halfDeck + 0.14),
    z: frame.z,
    bottomY: frame.baseY,
    topY: frame.deckY,
    normalX: -frame.sideSign,
    normalZ: 0,
    fromSurfaceId: 0,
    toSurfaceId: frame.surfaceId,
    anchorBottomToTerrain: true,
  });
}

/** Publishes the watchtower to the Stage 5A/5B geometry reconciliation registry. */
function registerWatchtowerStructure(ctx: VerticalWorldContext, frame: WatchtowerFrame): void {
  globalStructureReconciliation.registerStructure({
    missionId: ctx.missionId ?? 1,
    structureId: frame.id,
    kind: 'walkable_watchtower_9m',
    visualKitId: 'kit_walkable_watchtower_9m',
    centerX: frame.x,
    centerZ: frame.z,
    baseY: frame.baseY,
    authoritativeWalkableSopY: frame.deckY,
    midLandingY: frame.baseY + 4.5,
    width: 5.2,
    depth: 5.2,
    parapetHeight: frame.parapetHeight,
    surfaceIds: [frame.surfaceId],
    portalKeys: [`portal_${frame.id}_stair`],
    colliderIds: [
      `${frame.id}_deck`,
      `${frame.id}_canopy_roof`,
      `${frame.id}_stair_mid_landing`,
      `${frame.id}_stair_top_bridge`,
    ],
  });
}
