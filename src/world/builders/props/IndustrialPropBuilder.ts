import * as THREE from 'three';
import type { AssetManager } from '@/src/core/AssetManager';
import type { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';

export function buildMovingGantry(assets: AssetManager, res: ResourceManager, scope: ResourceScope): THREE.Group {
  const g = new THREE.Group();
  g.userData.noMerge = true;
  g.userData.isAnimated = true;
  const yellow = assets.getSharedMaterial('gantry_amber', {
    color: 0xd97706,
    roughness: 0.42,
    metalness: 0.62,
  });
  const steel = assets.getSharedMaterial('gantry_steel', {
    color: 0x334155,
    roughness: 0.48,
    metalness: 0.75,
  });
  const beamGeo = new THREE.BoxGeometry(42, 1.2, 1.6);
  res.registerGeometry(beamGeo, scope);
  const beam = new THREE.Mesh(beamGeo, yellow);
  g.add(beam);

  const trolley = new THREE.Group();
  trolley.name = 'gantry_trolley';
  const boxGeo = new THREE.BoxGeometry(3.2, 1.8, 2.4);
  const cableGeo = new THREE.CylinderGeometry(0.08, 0.08, 3.2, 8);
  const ladleGeo = new THREE.CylinderGeometry(1.1, 0.85, 1.6, 12);
  res.registerGeometry(boxGeo, scope);
  res.registerGeometry(cableGeo, scope);
  res.registerGeometry(ladleGeo, scope);
  const box = new THREE.Mesh(boxGeo, yellow);
  box.position.y = -1.2;
  const cable = new THREE.Mesh(cableGeo, steel);
  cable.position.y = -3.4;
  const ladle = new THREE.Mesh(ladleGeo, steel);
  ladle.position.y = -5.2;
  trolley.add(box, cable, ladle);
  g.add(trolley);
  return g;
}

export function buildCompositeBridge(assets: AssetManager, res: ResourceManager, scope: ResourceScope): THREE.Group {
  const g = new THREE.Group();
  const wood = assets.getSharedMaterial('bridge_wood', {
    pattern: 'crate_wood',
    repeat: [2, 6],
    roughness: 0.85,
  });
  const steel = assets.getSharedMaterial('bridge_steel', {
    color: 0x374151,
    roughness: 0.5,
    metalness: 0.7,
  });
  const deckGeo = new THREE.BoxGeometry(8.6, 0.45, 16);
  res.registerGeometry(deckGeo, scope);
  const deck = new THREE.Mesh(deckGeo, wood);
  deck.position.y = 0.15;
  deck.receiveShadow = true;
  g.add(deck);

  const railGeo = new THREE.BoxGeometry(0.25, 1.1, 16);
  res.registerGeometry(railGeo, scope);
  for (const rx of [-4.1, 4.1]) {
    const rail = new THREE.Mesh(railGeo, steel);
    rail.position.set(rx, 0.75, 0);
    g.add(rail);
  }
  return g;
}

export function buildConcreteBarrier(assets: AssetManager, res: ResourceManager, scope: ResourceScope): THREE.Group {
  const g = new THREE.Group();
  const mat = assets.getSharedMaterial('barrier_concrete', {
    pattern: 'concrete',
    roughness: 0.9,
    color: 0x7c8288,
  });
  const stripe = assets.getSharedMaterial('barrier_stripe', {
    pattern: 'warning_stripe',
    roughness: 0.7,
  });
  const baseGeo = new THREE.BoxGeometry(4.2, 0.5, 1.4);
  res.registerGeometry(baseGeo, scope);
  const base = new THREE.Mesh(baseGeo, mat);
  base.position.y = 0.25;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  const topGeo = new THREE.BoxGeometry(4.0, 0.9, 0.75);
  res.registerGeometry(topGeo, scope);
  const top = new THREE.Mesh(topGeo, mat);
  top.position.y = 0.95;
  top.castShadow = true;
  g.add(top);

  const trimGeo = new THREE.BoxGeometry(3.8, 0.22, 0.8);
  res.registerGeometry(trimGeo, scope);
  const trim = new THREE.Mesh(trimGeo, stripe);
  trim.position.y = 1.2;
  g.add(trim);
  return g;
}

export function buildExplosiveBarrel(assets: AssetManager, res: ResourceManager, scope: ResourceScope): THREE.Group {
  const g = new THREE.Group();
  const red = assets.getSharedMaterial('barrel_red', {
    color: 0xb91c1c,
    roughness: 0.42,
    metalness: 0.55,
  });
  const band = assets.getSharedMaterial('barrel_band', {
    color: 0xf59e0b,
    roughness: 0.5,
    metalness: 0.3,
  });
  const cylGeo = new THREE.CylinderGeometry(0.48, 0.48, 1.35, 14);
  res.registerGeometry(cylGeo, scope);
  const cyl = new THREE.Mesh(cylGeo, red);
  cyl.position.y = 0.675;
  cyl.castShadow = true;
  g.add(cyl);

  const ringGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.22, 14);
  res.registerGeometry(ringGeo, scope);
  const ring = new THREE.Mesh(ringGeo, band);
  ring.position.y = 0.72;
  g.add(ring);
  return g;
}

export function buildFuelTank(assets: AssetManager, res: ResourceManager, scope: ResourceScope): THREE.Group {
  const g = new THREE.Group();
  const tankMat = assets.getSharedMaterial('fuel_tank_steel', {
    color: 0xc2410c,
    roughness: 0.38,
    metalness: 0.62,
  });
  const trimMat = assets.getSharedMaterial('fuel_tank_trim', {
    pattern: 'warning_stripe',
    roughness: 0.6,
  });
  const bodyGeo = new THREE.CylinderGeometry(2.1, 2.1, 4.2, 16);
  res.registerGeometry(bodyGeo, scope);
  const body = new THREE.Mesh(bodyGeo, tankMat);
  body.position.y = 2.1;
  body.castShadow = true;
  g.add(body);

  const domeGeo = new THREE.SphereGeometry(2.1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  res.registerGeometry(domeGeo, scope);
  const dome = new THREE.Mesh(domeGeo, tankMat);
  dome.position.y = 4.2;
  g.add(dome);

  const ringGeo = new THREE.CylinderGeometry(2.16, 2.16, 0.55, 16);
  res.registerGeometry(ringGeo, scope);
  const ring = new THREE.Mesh(ringGeo, trimMat);
  ring.position.y = 1.2;
  g.add(ring);
  return g;
}

export function buildWoodenSupplyStack(
  assets: AssetManager,
  res: ResourceManager,
  scope: ResourceScope
): THREE.Group {
  const g = new THREE.Group();
  const wood = assets.getSharedMaterial('destruct_crate_wood', {
    pattern: 'crate_wood',
    roughness: 0.86,
    metalness: 0.06,
    color: 0x8b6b43,
  });
  const strap = assets.getSharedMaterial('destruct_crate_strap', {
    color: 0x2f3742,
    roughness: 0.5,
    metalness: 0.65,
  });
  const c1Geo = new THREE.BoxGeometry(1.15, 0.95, 1.15);
  const c2Geo = new THREE.BoxGeometry(1.05, 0.85, 1.05);
  const strapGeo = new THREE.BoxGeometry(1.19, 0.1, 1.19);
  res.registerGeometry(c1Geo, scope);
  res.registerGeometry(c2Geo, scope);
  res.registerGeometry(strapGeo, scope);

  const left = new THREE.Mesh(c1Geo, wood);
  left.position.set(-0.58, 0.475, 0);
  left.castShadow = true;
  left.receiveShadow = true;
  const right = new THREE.Mesh(c1Geo, wood);
  right.position.set(0.58, 0.475, 0.08);
  right.rotation.y = 0.08;
  right.castShadow = true;
  right.receiveShadow = true;
  const top = new THREE.Mesh(c2Geo, wood);
  top.position.set(-0.08, 1.375, -0.04);
  top.rotation.y = -0.14;
  top.castShadow = true;
  const band = new THREE.Mesh(strapGeo, strap);
  band.position.set(-0.58, 0.52, 0);

  g.add(left, right, top, band);
  return g;
}

export function buildVehicleServiceBay(
  assets: AssetManager,
  res: ResourceManager,
  scope: ResourceScope
): THREE.Group {
  const g = new THREE.Group();
  const steelMat = assets.getSharedMaterial('service_bay_steel', {
    pattern: 'metal_plate',
    color: 0x334155,
    roughness: 0.52,
    metalness: 0.72,
  });
  const hazardMat = assets.getSharedMaterial('service_bay_hazard', {
    pattern: 'warning_stripe',
    roughness: 0.6,
    metalness: 0.25,
  });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
  res.registerMaterial(beaconMat, scope);

  // Drive-on steel pad (flush with road so vehicles drive freely onto it)
  const padGeo = new THREE.BoxGeometry(5.6, 0.08, 7.2);
  res.registerGeometry(padGeo, scope);
  const pad = new THREE.Mesh(padGeo, steelMat);
  pad.position.y = 0.04;
  pad.receiveShadow = true;
  pad.userData.skipBvh = true;
  g.add(pad);

  // Side repair bollards & overhead tool gantry (clearance 4.2m so APC/truck pass safely)
  const postGeo = new THREE.BoxGeometry(0.32, 4.2, 0.32);
  const railGeo = new THREE.BoxGeometry(5.8, 0.34, 0.42);
  const kerbGeo = new THREE.BoxGeometry(0.28, 0.22, 6.8);
  res.registerGeometry(postGeo, scope);
  res.registerGeometry(railGeo, scope);
  res.registerGeometry(kerbGeo, scope);

  for (const xSign of [-1, 1]) {
    const post = new THREE.Mesh(postGeo, steelMat);
    post.position.set(xSign * 2.75, 2.1, 0);
    post.castShadow = true;
    post.userData.skipBvh = true;
    g.add(post);

    const kerb = new THREE.Mesh(kerbGeo, hazardMat);
    kerb.position.set(xSign * 2.75, 0.11, 0);
    kerb.userData.skipBvh = true;
    g.add(kerb);
  }

  const overhead = new THREE.Mesh(railGeo, steelMat);
  overhead.position.set(0, 4.25, 0);
  overhead.userData.skipBvh = true;
  g.add(overhead);

  const beaconGeo = new THREE.BoxGeometry(3.4, 0.16, 0.48);
  res.registerGeometry(beaconGeo, scope);
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  beacon.position.set(0, 4.02, 0);
  beacon.userData.skipBvh = true;
  g.add(beacon);
  g.userData.statusLightMesh = beacon;
  return g;
}

