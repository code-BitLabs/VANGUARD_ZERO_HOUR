import * as THREE from 'three';
import type { CargoLiftDefinition, CargoLiftFloorStop } from '@/src/world/contracts/CargoLiftTypes';
import { COLLISION_LAYER, SpatialAABB } from '@/src/physics/SpatialHash';
import type { VerticalWorldContext } from '@/src/world/contracts/VerticalWorldContracts';
import { globalStructureReconciliation } from '@/src/world/StructureReconciliationRegistry';
import { addVisualBox, INFANTRY_PORTAL_MASK } from './StructureMeshUtils';

export interface MultiStopLiftBuildStop {
  floorId: string;
  label: string;
  elevationY: number;
  surfaceId: number;
  roofCenterX?: number;
  roofCenterZ?: number;
  /** Optional explicit gate exit sign on `entryAxis` (1 or -1) for this floor */
  gateSign?: 1 | -1;
}

export interface MultiStopCargoLiftOptions {
  liftId: string;
  liftName: string;
  shaftCenterX: number;
  shaftCenterZ: number;
  entryAxis: 'x' | 'z';
  entrySign: 1 | -1; // Direction FROM shaft center TOWARD building rooftop/floor
  stops: MultiStopLiftBuildStop[];
  speedMetersPerSec?: number;
}

/**
 * Constructs a physical multi-stop Cargo Lift shaft (`2-stop` or `3-stop`), moving platform collider,
 * per-floor safety gate colliders, floor bridge walkways into the connected ElevatedNavSurfaces,
 * and pairwise NavPortals connecting all floor stops.
 */
export function buildMultiStopCargoLift(
  ctx: VerticalWorldContext,
  opts: MultiStopCargoLiftOptions
): CargoLiftDefinition {
  const { assetManager, resourceManager, collisionWorld, scene, scope } = ctx;
  const halfW = 1.95;
  const halfD = 1.95;
  const deckT = 0.32;
  // Stage 9 PHYS-06: Anchor ground stop (`surfaceId === 0`) to real terrain elevation at shaft center
  const shaftTerrainY = collisionWorld.getTerrainHeightOnly(opts.shaftCenterX, opts.shaftCenterZ);
  const resolvedStops = opts.stops.map((s) =>
    s.surfaceId === 0 ? { ...s, elevationY: shaftTerrainY } : s
  );
  const topY = resolvedStops[resolvedStops.length - 1].elevationY;
  const minStopY = resolvedStops[0].elevationY;

  const frameMat = assetManager.getSharedMaterial('lift_frame_steel', {
    pattern: 'metal_plate',
    color: 0x334155,
    roughness: 0.45,
    metalness: 0.72,
  });
  const platMat = assetManager.getSharedMaterial('lift_platform_hazard', {
    pattern: 'warning_stripe',
    repeat: [2, 2],
    roughness: 0.55,
    metalness: 0.38,
    color: 0xf59e0b,
  });
  const gateMat = assetManager.getSharedMaterial('lift_gate_amber', {
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.55,
    roughness: 0.35,
  });
  const beaconMat = assetManager.getSharedMaterial('lift_beacon_cyan', {
    color: 0x06b6d4,
    emissive: 0x06b6d4,
    emissiveIntensity: 0.9,
  });

  const staticGroup = new THREE.Group();
  staticGroup.name = `${opts.liftId}_shaft`;

  // 4 Structural corner columns running up the entire shaft (extended 1.2m into terrain for sloped ground)
  const colBottomY = minStopY - 1.2;
  const shaftH = topY + 3.4 - colBottomY;
  for (const [cx, cz] of [
    [-halfW - 0.14, -halfD - 0.14],
    [halfW + 0.14, -halfD - 0.14],
    [-halfW - 0.14, halfD + 0.14],
    [halfW + 0.14, halfD + 0.14],
  ]) {
    addVisualBox(
      staticGroup,
      0.24,
      shaftH,
      0.24,
      opts.shaftCenterX + cx,
      colBottomY + shaftH * 0.5,
      opts.shaftCenterZ + cz,
      frameMat,
      resourceManager,
      scope,
      `${opts.liftId}_col`
    );
  }

  // Overhead shaft crown beam (defines shaftCeilingY safety envelope)
  const shaftCeilingY = topY + 3.4;
  addVisualBox(
    staticGroup,
    halfW * 2 + 0.6,
    0.35,
    halfD * 2 + 0.6,
    opts.shaftCenterX,
    shaftCeilingY + 0.18,
    opts.shaftCenterZ,
    frameMat,
    resourceManager,
    scope,
    `${opts.liftId}_crown`
  );

  // Outer side guardrails of lift shaft on the two perpendicular sides so occupants stay inside
  const gateColliders = new Map<number, SpatialAABB>();
  const gateMeshes = new Map<number, THREE.Object3D>();
  const floorStops: CargoLiftFloorStop[] = [];
  const portalIds: string[] = [];

  for (let i = 0; i < resolvedStops.length; i++) {
    const s = resolvedStops[i];
    const axisSign = s.gateSign ?? (s.surfaceId === 0 ? -opts.entrySign : opts.entrySign);
    const toSurfaceDirX = opts.entryAxis === 'x' ? axisSign : 0;
    const toSurfaceDirZ = opts.entryAxis === 'z' ? axisSign : 0;

    const gateX = opts.shaftCenterX + toSurfaceDirX * (halfW + 0.12);
    const gateZ = opts.shaftCenterZ + toSurfaceDirZ * (halfD + 0.12);
    const gateW = opts.entryAxis === 'x' ? 0.18 : halfW * 1.9;
    const gateD = opts.entryAxis === 'z' ? 0.18 : halfD * 1.9;

    const gateMesh = addVisualBox(
      staticGroup,
      gateW,
      1.15,
      gateD,
      gateX,
      s.elevationY + 0.58,
      gateZ,
      gateMat,
      resourceManager,
      scope,
      `${opts.liftId}_lift_gate_${i}`
    );
    gateMesh.userData.dynamicPlatform = true;
    gateMesh.visible = i !== 0;
    gateMeshes.set(i, gateMesh);

    const gateColliderId = `${opts.liftId}_gate_${i}`;
    const gateBox: SpatialAABB = {
      id: gateColliderId,
      minX: gateX - gateW * 0.5,
      minY: s.elevationY,
      minZ: gateZ - gateD * 0.5,
      maxX: gateX + gateW * 0.5,
      maxY: s.elevationY + 1.65,
      maxZ: gateZ + gateD * 0.5,
      layer: i === 0 ? COLLISION_LAYER.TRIGGER : COLLISION_LAYER.WORLD,
      tag: 'cargo_lift_gate',
      entityId: opts.liftId,
    };
    collisionWorld.addStaticBox(gateBox);
    gateColliders.set(i, gateBox);

    // Walkway landing bridge on elevated stops so there is zero gap between lift platform and connected surface
    if (s.surfaceId !== 0) {
      const bridgeX = opts.shaftCenterX + toSurfaceDirX * (halfW + 1.15);
      const bridgeZ = opts.shaftCenterZ + toSurfaceDirZ * (halfD + 1.15);
      const bw = opts.entryAxis === 'x' ? 2.6 : halfW * 2;
      const bd = opts.entryAxis === 'z' ? 2.6 : halfD * 2;
      addVisualBox(
        staticGroup,
        bw,
        0.34,
        bd,
        bridgeX,
        s.elevationY - 0.17,
        bridgeZ,
        frameMat,
        resourceManager,
        scope,
        `${opts.liftId}_bridge_${i}`
      );
      collisionWorld.addStaticBox({
        id: `${opts.liftId}_bridge_${i}`,
        minX: bridgeX - bw * 0.5,
        minY: s.elevationY - 0.34,
        minZ: bridgeZ - bd * 0.5,
        maxX: bridgeX + bw * 0.5,
        maxY: s.elevationY,
        maxZ: bridgeZ + bd * 0.5,
        layer: COLLISION_LAYER.WORLD,
        tag: 'elevated_deck',
        entityId: opts.liftId,
      });
    }

    // Call beacon pillar beside floor gate
    const callWaitX = opts.shaftCenterX + toSurfaceDirX * (halfW + 1.55);
    const callWaitZ = opts.shaftCenterZ + toSurfaceDirZ * (halfD + 1.55);
    const beaconSideX = opts.entryAxis === 'x' ? 0 : halfW + 0.35;
    const beaconSideZ = opts.entryAxis === 'z' ? 0 : halfD + 0.35;
    const beacon = addVisualBox(
      staticGroup,
      0.26,
      1.35,
      0.26,
      callWaitX + beaconSideX * 0.65,
      s.elevationY + 0.68,
      callWaitZ + beaconSideZ * 0.65,
      beaconMat,
      resourceManager,
      scope,
      `${opts.liftId}_beacon_${i}`
    );
    beacon.userData.skipBvh = true;

    const exitX = opts.shaftCenterX + toSurfaceDirX * (halfW + 1.9);
    const exitZ = opts.shaftCenterZ + toSurfaceDirZ * (halfD + 1.9);

    floorStops.push({
      floorIndex: i,
      floorId: s.floorId,
      label: s.label,
      elevationY: s.elevationY,
      surfaceId: s.surfaceId,
      boardingWaitPos: { x: callWaitX, y: s.elevationY, z: callWaitZ },
      exitPos: { x: exitX, y: s.elevationY, z: exitZ },
      clearanceHeight: 2.5,
      gateColliderId,
      portalIds: [],
    });
  }

  scene.add(staticGroup);
  resourceManager.register('object3d', scope, () => scene.remove(staticGroup));

  // Moving Lift Platform Group (y === currentY)
  const platformGroup = new THREE.Group();
  platformGroup.name = `${opts.liftId}_lift_platform_group`;
  platformGroup.position.set(opts.shaftCenterX, minStopY, opts.shaftCenterZ);

  const platMesh = addVisualBox(
    platformGroup,
    halfW * 2,
    deckT,
    halfD * 2,
    0,
    -deckT * 0.5,
    0,
    platMat,
    resourceManager,
    scope,
    `${opts.liftId}_lift_platform`
  );
  platMesh.userData.dynamicPlatform = true;

  // Low side cage bars on platform
  for (const sSign of [-1, 1]) {
    const cx = opts.entryAxis === 'x' ? 0 : sSign * (halfW - 0.08);
    const cz = opts.entryAxis === 'z' ? 0 : sSign * (halfD - 0.08);
    const cw = opts.entryAxis === 'x' ? halfW * 1.9 : 0.14;
    const cd = opts.entryAxis === 'z' ? halfD * 1.9 : 0.14;
    const bar = addVisualBox(
      platformGroup,
      cw,
      1.05,
      cd,
      cx,
      0.525,
      cz,
      frameMat,
      resourceManager,
      scope,
      `${opts.liftId}_lift_platform_rail`
    );
    bar.userData.dynamicPlatform = true;
  }

  scene.add(platformGroup);
  resourceManager.register('object3d', scope, () => scene.remove(platformGroup));

  const platformCollider: SpatialAABB = {
    id: `${opts.liftId}_platform`,
    minX: opts.shaftCenterX - halfW,
    minY: minStopY - deckT,
    minZ: opts.shaftCenterZ - halfD,
    maxX: opts.shaftCenterX + halfW,
    maxY: minStopY,
    maxZ: opts.shaftCenterZ + halfD,
    layer: COLLISION_LAYER.WORLD,
    tag: 'cargo_lift_platform',
    entityId: opts.liftId,
  };
  collisionWorld.addStaticBox(platformCollider);

  // Register pairwise NavPortals between every floor stop i < j
  const speed = opts.speedMetersPerSec ?? 4.8;
  for (let i = 0; i < floorStops.length; i++) {
    for (let j = i + 1; j < floorStops.length; j++) {
      const a = floorStops[i];
      const b = floorStops[j];
      const portalKey = `portal_${opts.liftId}_${i}_${j}`;
      portalIds.push(portalKey);
      a.portalIds?.push(portalKey);
      b.portalIds?.push(portalKey);
      const travelTime = Math.abs(b.elevationY - a.elevationY) / speed + 1.2;
      ctx.navPortals.push({
        portalId: ctx.nextPortalId(),
        portalKey,
        kind: 'cargo_lift',
        liftId: opts.liftId,
        fromSurfaceId: a.surfaceId,
        toSurfaceId: b.surfaceId,
        fromX: a.boardingWaitPos.x,
        fromY: a.elevationY,
        fromZ: a.boardingWaitPos.z,
        toX: b.exitPos.x,
        toY: b.elevationY,
        toZ: b.exitPos.z,
        fromFloorIndex: a.floorIndex,
        toFloorIndex: b.floorIndex,
        width: 3.4,
        clearanceHeight: 2.5,
        slopeDeg: 0,
        baseCost: travelTime * 2.5,
        dynamicWaitCost: 0.8,
        allowedProfilesMask: INFANTRY_PORTAL_MASK,
        maxConcurrentOccupants: 3,
        activeOccupants: 0,
        enabled: true,
        bidirectional: true,
      });
    }
  }

  const def: CargoLiftDefinition = {
    id: opts.liftId,
    name: opts.liftName,
    centerX: opts.shaftCenterX,
    centerZ: opts.shaftCenterZ,
    halfWidth: halfW,
    halfDepth: halfD,
    deckThickness: deckT,
    speedMetersPerSec: speed,
    maxOccupants: 3,
    maxAiOccupants: 2,
    stops: floorStops,
    initialFloorIndex: 0,
    platformCollider,
    gateColliders,
    platformGroup,
    gateMeshes,
    portalIds,
    shaftCeilingY,
  };
  ctx.cargoLifts.push(def);

  globalStructureReconciliation.registerStructure({
    missionId: ctx.missionId ?? 1,
    structureId: opts.liftId,
    kind: 'multi_stop_cargo_lift',
    visualKitId: 'kit_cargo_lift_gantry',
    centerX: opts.shaftCenterX,
    centerZ: opts.shaftCenterZ,
    baseY: minStopY,
    authoritativeWalkableSopY: topY,
    width: halfW * 2,
    depth: halfD * 2,
    parapetHeight: 1.15,
    surfaceIds: opts.stops.map((s) => s.surfaceId).filter((sid) => sid > 0),
    portalKeys: portalIds,
    colliderIds: [
      `${opts.liftId}_platform`,
      ...opts.stops.map((_, idx) => `${opts.liftId}_gate_${idx}`),
    ],
  });

  return def;
}

/**
 * Builds an elevated structural steel skybridge spanning between two elevated surfaces
 * with 1.15m side parapets/guardrails, cover nodes, and bidirectional bridge NavPortals.
 */
export function buildElevatedSkybridge(
  ctx: VerticalWorldContext,
  id: string,
  fromSurfaceId: number,
  toSurfaceId: number,
  startX: number,
  endX: number,
  centerZ: number,
  elevationY: number,
  width = 3.8
): number {
  const { assetManager, resourceManager, collisionWorld, chunkManager, scene, scope, coverNodes } = ctx;
  const surfaceId = ctx.nextSurfaceId();
  const minX = Math.min(startX, endX);
  const maxX = Math.max(startX, endX);
  const spanW = maxX - minX;
  const cx = (minX + maxX) * 0.5;
  const halfW = width * 0.5;

  const steelMat = assetManager.getSharedMaterial('skybridge_steel', {
    pattern: 'metal_plate',
    repeat: [6, 1],
    roughness: 0.45,
    metalness: 0.72,
    color: 0x3b424d,
  });
  const railMat = assetManager.getSharedMaterial('stair_rail_amber', {
    color: 0xd97706,
    roughness: 0.45,
    metalness: 0.4,
  });

  const grp = new THREE.Group();
  grp.name = `${id}_skybridge`;

  addVisualBox(
    grp,
    spanW,
    0.45,
    width,
    cx,
    elevationY - 0.225,
    centerZ,
    steelMat,
    resourceManager,
    scope,
    `${id}_deck`
  );
  collisionWorld.addStaticBox({
    id: `${id}_deck`,
    minX,
    minY: elevationY - 0.45,
    minZ: centerZ - halfW,
    maxX,
    maxY: elevationY,
    maxZ: centerZ + halfW,
    layer: COLLISION_LAYER.WORLD,
    tag: 'catwalk',
    entityId: id,
  });

  // Side guardrails / tactical cover parapets along +Z and -Z edges of skybridge
  for (const zSign of [-1, 1]) {
    const rz = centerZ + zSign * (halfW - 0.16);
    addVisualBox(
      grp,
      spanW - 0.6,
      1.15,
      0.3,
      cx,
      elevationY + 0.575,
      rz,
      railMat,
      resourceManager,
      scope,
      `${id}_rail_${zSign}`
    );
    collisionWorld.addStaticBox({
      id: `${id}_rail_${zSign}`,
      minX: minX + 0.3,
      minY: elevationY,
      minZ: rz - 0.15,
      maxX: maxX - 0.3,
      maxY: elevationY + 1.15,
      maxZ: rz + 0.15,
      layer: COLLISION_LAYER.WORLD | COLLISION_LAYER.COVER,
      tag: 'parapet',
      entityId: id,
    });
  }

  chunkManager.registerObject(grp, cx, centerZ, scene);
  coverNodes.push(
    new THREE.Vector3(cx - 5, elevationY, centerZ),
    new THREE.Vector3(cx + 5, elevationY, centerZ)
  );

  ctx.elevatedSurfaces.push({
    surfaceId,
    name: `${id}_surface`,
    minX: minX - 1.2,
    maxX: maxX + 1.2,
    minZ: centerZ - halfW,
    maxZ: centerZ + halfW,
    elevationY,
    cellSize: 1.25,
  });

  // Connect West end <-> fromSurfaceId and East end <-> toSurfaceId
  ctx.navPortals.push({
    portalId: ctx.nextPortalId(),
    portalKey: `portal_${id}_west`,
    kind: 'ramp',
    fromSurfaceId,
    toSurfaceId: surfaceId,
    fromX: minX - 0.8,
    fromY: elevationY,
    fromZ: centerZ,
    toX: minX + 0.8,
    toY: elevationY,
    toZ: centerZ,
    fromFloorIndex: 1,
    toFloorIndex: 1,
    width: width - 0.5,
    clearanceHeight: 2.6,
    slopeDeg: 0,
    baseCost: 1.6,
    dynamicWaitCost: 0,
    allowedProfilesMask: INFANTRY_PORTAL_MASK,
    maxConcurrentOccupants: 8,
    activeOccupants: 0,
    enabled: true,
    bidirectional: true,
  });

  ctx.navPortals.push({
    portalId: ctx.nextPortalId(),
    portalKey: `portal_${id}_east`,
    kind: 'ramp',
    fromSurfaceId: surfaceId,
    toSurfaceId,
    fromX: maxX - 0.8,
    fromY: elevationY,
    fromZ: centerZ,
    toX: maxX + 0.8,
    toY: elevationY,
    toZ: centerZ,
    fromFloorIndex: 1,
    toFloorIndex: 1,
    width: width - 0.5,
    clearanceHeight: 2.6,
    slopeDeg: 0,
    baseCost: 1.6,
    dynamicWaitCost: 0,
    allowedProfilesMask: INFANTRY_PORTAL_MASK,
    maxConcurrentOccupants: 8,
    activeOccupants: 0,
    enabled: true,
    bidirectional: true,
  });

  globalStructureReconciliation.registerStructure({
    missionId: ctx.missionId ?? 1,
    structureId: id,
    kind: 'elevated_skybridge',
    visualKitId: 'kit_foundry_warehouse_hall',
    centerX: cx,
    centerZ,
    baseY: 0,
    authoritativeWalkableSopY: elevationY,
    width: spanW,
    depth: width,
    parapetHeight: 1.15,
    surfaceIds: [surfaceId],
    portalKeys: [`portal_${id}_west`, `portal_${id}_east`],
    colliderIds: [`${id}_deck`, `${id}_rail_-1`, `${id}_rail_1`],
  });

  return surfaceId;
}

