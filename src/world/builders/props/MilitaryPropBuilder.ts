import * as THREE from 'three';
import type { AssetManager } from '@/src/core/AssetManager';
import type { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';

export function buildRadarRelay(assets: AssetManager, res: ResourceManager, scope: ResourceScope): THREE.Group {
  const g = new THREE.Group();
  g.userData.noMerge = true;
  g.userData.isAnimated = true;
  const baseMat = assets.getSharedMaterial('radar_base', {
    pattern: 'metal_plate',
    color: 0x475569,
    roughness: 0.45,
    metalness: 0.72,
  });
  const dishMat = assets.getSharedMaterial('radar_dish', {
    color: 0x06b6d4,
    emissive: 0x0891b2,
    emissiveIntensity: 0.55,
    roughness: 0.3,
    metalness: 0.75,
  });
  const pedGeo = new THREE.CylinderGeometry(0.9, 1.3, 2.4, 8);
  res.registerGeometry(pedGeo, scope);
  const ped = new THREE.Mesh(pedGeo, baseMat);
  ped.position.y = 1.2;
  ped.castShadow = true;
  g.add(ped);

  const dishPivot = new THREE.Group();
  dishPivot.name = 'radar_dish';
  dishPivot.position.y = 2.8;
  const dishGeo = new THREE.CylinderGeometry(1.7, 0.4, 0.8, 12);
  dishGeo.rotateX(Math.PI / 3);
  res.registerGeometry(dishGeo, scope);
  const dish = new THREE.Mesh(dishGeo, dishMat);
  dishPivot.add(dish);
  g.add(dishPivot);
  return g;
}

export function buildWeaponsCache(assets: AssetManager, res: ResourceManager, scope: ResourceScope): THREE.Group {
  const g = new THREE.Group();
  const wood = assets.getSharedMaterial('cache_wood', {
    pattern: 'crate_wood',
    roughness: 0.82,
    color: 0x8b6b43,
  });
  const amber = assets.getSharedMaterial('cache_amber', {
    color: 0xf59e0b,
    emissive: 0xb45309,
    emissiveIntensity: 0.5,
  });
  const boxGeo = new THREE.BoxGeometry(3.2, 1.6, 2.4);
  res.registerGeometry(boxGeo, scope);
  const box = new THREE.Mesh(boxGeo, wood);
  box.position.y = 0.8;
  box.castShadow = true;
  g.add(box);

  const beaconGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  res.registerGeometry(beaconGeo, scope);
  const beacon = new THREE.Mesh(beaconGeo, amber);
  beacon.position.y = 1.9;
  g.add(beacon);
  return g;
}

export function buildSearchlightTower(
  assets: AssetManager,
  res: ResourceManager,
  scope: ResourceScope
): THREE.Group {
  const g = new THREE.Group();
  g.userData.noMerge = true;
  g.userData.isAnimated = true;
  const steelMat = assets.getSharedMaterial('searchlight_steel', {
    pattern: 'metal_plate',
    color: 0x334155,
    roughness: 0.48,
    metalness: 0.76,
  });
  const hazardMat = assets.getSharedMaterial('searchlight_hazard', {
    pattern: 'warning_stripe',
    roughness: 0.62,
    metalness: 0.25,
  });
  const lensMat = assets.getSharedMaterial('searchlight_lens', {
    color: 0xe0f2fe,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.6,
    roughness: 0.15,
    metalness: 0.2,
  });

  // Grounded concrete footing + 4-leg steel lattice mast (9.5m tall)
  const baseGeo = new THREE.BoxGeometry(2.4, 0.7, 2.4);
  const legGeo = new THREE.BoxGeometry(0.24, 9.2, 0.24);
  const crossGeo = new THREE.BoxGeometry(1.75, 0.18, 0.18);
  const platGeo = new THREE.BoxGeometry(2.2, 0.22, 2.2);
  res.registerGeometry(baseGeo, scope);
  res.registerGeometry(legGeo, scope);
  res.registerGeometry(crossGeo, scope);
  res.registerGeometry(platGeo, scope);

  const base = new THREE.Mesh(baseGeo, hazardMat);
  base.position.y = 0.35;
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);

  for (const [lx, lz] of [
    [-0.8, -0.8],
    [0.8, -0.8],
    [-0.8, 0.8],
    [0.8, 0.8],
  ] as const) {
    const leg = new THREE.Mesh(legGeo, steelMat);
    leg.position.set(lx, 4.9, lz);
    leg.castShadow = true;
    g.add(leg);
  }
  for (const cy of [2.6, 5.4, 8.0]) {
    const c1 = new THREE.Mesh(crossGeo, steelMat);
    c1.position.set(0, cy, 0.8);
    const c2 = new THREE.Mesh(crossGeo, steelMat);
    c2.position.set(0, cy, -0.8);
    g.add(c1, c2);
  }
  const plat = new THREE.Mesh(platGeo, steelMat);
  plat.position.y = 9.4;
  g.add(plat);

  // Rotating Searchlight Head & Volumetric Beam Cone
  const head = new THREE.Group();
  head.name = 'searchlight_head';
  head.position.set(0, 9.9, 0);

  const housingGeo = new THREE.CylinderGeometry(0.58, 0.52, 1.15, 12);
  housingGeo.rotateX(Math.PI / 2);
  const lensGeo = new THREE.CircleGeometry(0.54, 12);
  res.registerGeometry(housingGeo, scope);
  res.registerGeometry(lensGeo, scope);

  const housing = new THREE.Mesh(housingGeo, steelMat);
  housing.rotation.x = 0.32;
  head.add(housing);

  const lens = new THREE.Mesh(lensGeo, lensMat);
  lens.position.set(0, -0.18, 0.59);
  lens.rotation.x = 0.32;
  head.add(lens);

  // Volumetric cone extending forward (+Z) and downward toward plaza floor
  const beamGeo = new THREE.ConeGeometry(5.6, 30, 16, 1, true);
  beamGeo.translate(0, -15, 0);
  beamGeo.rotateX(-Math.PI / 2 + 0.34);
  res.registerGeometry(beamGeo, scope);
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xbae6fd,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  res.registerMaterial(beamMat, scope);
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.name = 'searchlight_beam';
  beam.userData.skipBvh = true;
  head.add(beam);

  g.add(head);
  return g;
}

export function buildSupplyCrate(assets: AssetManager, res: ResourceManager, scope: ResourceScope): THREE.Group {
  const g = new THREE.Group();
  const olive = assets.getSharedMaterial('supply_olive', {
    color: 0x3f4e37,
    roughness: 0.65,
    metalness: 0.25,
  });
  const glow = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  res.registerMaterial(glow, scope);
  const bodyGeo = new THREE.BoxGeometry(1.5, 0.9, 1.0);
  res.registerGeometry(bodyGeo, scope);
  const body = new THREE.Mesh(bodyGeo, olive);
  body.position.y = 0.45;
  body.castShadow = true;
  g.add(body);

  const stripGeo = new THREE.BoxGeometry(1.54, 0.14, 1.04);
  res.registerGeometry(stripGeo, scope);
  const strip = new THREE.Mesh(stripGeo, glow);
  strip.position.y = 0.72;
  g.add(strip);
  g.userData.statusLightMesh = strip;
  return g;
}

export function buildMedArmorStation(
  assets: AssetManager,
  res: ResourceManager,
  scope: ResourceScope
): THREE.Group {
  const g = new THREE.Group();
  const cabinetMat = assets.getSharedMaterial('med_station_cabinet', {
    color: 0xdbe4ee,
    roughness: 0.45,
    metalness: 0.28,
  });
  const trimMat = assets.getSharedMaterial('med_station_trim', {
    color: 0x1e293b,
    roughness: 0.55,
    metalness: 0.45,
  });
  const crossMat = assets.getSharedMaterial('med_station_cross', {
    color: 0xdc2626,
    emissive: 0x991b1b,
    emissiveIntensity: 0.35,
    roughness: 0.35,
  });
  const lightMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  res.registerMaterial(lightMat, scope);

  const baseGeo = new THREE.BoxGeometry(1.35, 1.38, 0.82);
  res.registerGeometry(baseGeo, scope);
  const base = new THREE.Mesh(baseGeo, cabinetMat);
  base.position.y = 0.69;
  base.castShadow = true;
  g.add(base);

  const capGeo = new THREE.BoxGeometry(1.42, 0.14, 0.88);
  res.registerGeometry(capGeo, scope);
  const cap = new THREE.Mesh(capGeo, trimMat);
  cap.position.y = 1.42;
  g.add(cap);

  const crossHGeo = new THREE.BoxGeometry(0.42, 0.12, 0.04);
  const crossVGeo = new THREE.BoxGeometry(0.12, 0.42, 0.04);
  res.registerGeometry(crossHGeo, scope);
  res.registerGeometry(crossVGeo, scope);
  for (const zSign of [-1, 1]) {
    const ch = new THREE.Mesh(crossHGeo, crossMat);
    ch.position.set(0, 0.84, zSign * 0.42);
    const cv = new THREE.Mesh(crossVGeo, crossMat);
    cv.position.set(0, 0.84, zSign * 0.42);
    g.add(ch, cv);
  }

  const lightGeo = new THREE.BoxGeometry(1.24, 0.1, 0.86);
  res.registerGeometry(lightGeo, scope);
  const lightBar = new THREE.Mesh(lightGeo, lightMat);
  lightBar.position.y = 1.24;
  g.add(lightBar);
  g.userData.statusLightMesh = lightBar;
  return g;
}

export function buildExtractionBeacon(res: ResourceManager, scope: ResourceScope): THREE.Group {
  const g = new THREE.Group();
  const ringGeo = new THREE.TorusGeometry(4.5, 0.22, 8, 28);
  ringGeo.rotateX(Math.PI / 2);
  res.registerGeometry(ringGeo, scope);
  const mat = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.85 });
  res.registerMaterial(mat, scope);
  const ring = new THREE.Mesh(ringGeo, mat);
  ring.position.y = 0.3;
  g.add(ring);

  const colGeo = new THREE.CylinderGeometry(0.4, 1.6, 36, 12, 1, true);
  res.registerGeometry(colGeo, scope);
  const colMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  res.registerMaterial(colMat, scope);
  const col = new THREE.Mesh(colGeo, colMat);
  col.position.y = 18;
  g.add(col);
  return g;
}
