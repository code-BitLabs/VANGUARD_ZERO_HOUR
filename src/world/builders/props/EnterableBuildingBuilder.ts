import * as THREE from 'three';
import type { AssetManager } from '@/src/core/AssetManager';
import type { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';

export function buildEnterableBuildingMesh(
  w: number,
  h: number,
  d: number,
  groundH: number,
  wallT: number,
  doorW: number,
  doorH: number,
  winW: number,
  sillH: number,
  winTopY: number,
  style: 'city' | 'bunker' | 'warehouse',
  damagedTop: boolean,
  accessibleRoof: boolean,
  assets: AssetManager,
  res: ResourceManager,
  scope: ResourceScope
): THREE.Group {
  const g = new THREE.Group();
  g.name = `enterable_building_${style}`;

  const wallMat =
    style === 'bunker'
      ? assets.getSharedMaterial('bunker_sand_concrete', {
          pattern: 'concrete',
          repeat: [2, 1],
          roughness: 0.92,
          color: 0x8c7b65,
        })
      : style === 'warehouse'
        ? assets.getSharedMaterial('ind_metal', {
            pattern: 'metal_plate',
            repeat: [3, 2],
            roughness: 0.45,
            metalness: 0.72,
            color: 0x4b5560,
          })
        : assets.getSharedMaterial('bldg_concrete', {
            pattern: 'concrete',
            repeat: [3, 4],
            roughness: 0.88,
            metalness: 0.08,
            color: 0x6c727a,
          });

  const trimMat =
    style === 'warehouse'
      ? assets.getSharedMaterial('ind_stripe', {
          pattern: 'warning_stripe',
          repeat: [4, 1],
          roughness: 0.65,
          metalness: 0.25,
        })
      : assets.getSharedMaterial('bldg_steel', {
          pattern: 'metal_plate',
          repeat: [2, 2],
          roughness: 0.45,
          metalness: 0.72,
          color: 0x333b44,
        });

  const structuralMat = assets.getSharedMaterial('bldg_weathered_structural', {
    pattern: 'weathered_structural',
    repeat: [2, 3],
    roughness: 0.62,
    metalness: 0.48,
    color: style === 'bunker' ? 0x6d6356 : 0x47515c,
  });

  const glassMat = assets.getSharedMaterial('bldg_glass', {
    color: 0x1e293b,
    roughness: 0.15,
    metalness: 0.85,
  });

  const localGeoCache = new Map<string, THREE.BoxGeometry>();
  const getBoxGeo = (bw: number, bh: number, bd: number): THREE.BoxGeometry => {
    const key = `${bw.toFixed(3)}_${bh.toFixed(3)}_${bd.toFixed(3)}`;
    let geo = localGeoCache.get(key);
    if (!geo) {
      geo = new THREE.BoxGeometry(bw, bh, bd);
      res.registerGeometry(geo, scope);
      localGeoCache.set(key, geo);
    }
    return geo;
  };

  const NO_SHADOW_TRIM = new Set([
    'interior_floor',
    'foundation_plinth',
    'door_frame_jamb',
    'door_header_beam',
    'door_canopy_hood',
    'interior_baseboard',
    'window_sill_ledge',
    'window_mullion',
    'window_header',
    'story_cornice_band',
    'facade_hvac_unit',
    'roof_cornice',
    'upper_window_band',
    'upper_window_mullion',
  ]);

  const addBox = (
    bx: number,
    by: number,
    bz: number,
    bw: number,
    bh: number,
    bd: number,
    mat: THREE.Material,
    name?: string,
    skipBvh = false
  ) => {
    const geo = getBoxGeo(bw, bh, bd);
    const mesh = new THREE.Mesh(geo, mat);
    if (name) mesh.name = name;
    if (skipBvh) mesh.userData.skipBvh = true;
    mesh.position.set(bx, by, bz);
    mesh.castShadow = !name || !NO_SHADOW_TRIM.has(name);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    g.add(mesh);
    return mesh;
  };

  const halfW = w * 0.5;
  const halfD = d * 0.5;
  const halfDoor = doorW * 0.5;
  const halfWin = winW * 0.5;

  addBox(0, 0.04, 0, w - 0.1, 0.08, d - 0.1, trimMat, 'interior_floor');
  // Stage 9 PHYS-05: Concrete foundation plinth extending 1.8m below floor so sloped terrain never exposes gaps under walls
  addBox(0, -0.9, 0, w + 0.08, 1.8, d + 0.08, structuralMat, 'foundation_plinth', true);

  const frontBackSegW = Math.max(0.4, halfW - halfDoor);
  const lintelH = Math.max(0.25, groundH - doorH);
  const baseboardH = 0.16;
  const baseboardT = 0.05;
  for (const zSign of [-1, 1]) {
    const wz = zSign * (halfD - wallT * 0.5);
    addBox(-halfDoor - frontBackSegW * 0.5, groundH * 0.5, wz, frontBackSegW, groundH, wallT, wallMat);
    addBox(halfDoor + frontBackSegW * 0.5, groundH * 0.5, wz, frontBackSegW, groundH, wallT, wallMat);
    addBox(0, doorH + lintelH * 0.5, wz, doorW, lintelH, wallT, wallMat);
    addBox(-halfDoor - 0.07, doorH * 0.5, wz, 0.14, doorH, wallT + 0.1, structuralMat, 'door_frame_jamb');
    addBox(halfDoor + 0.07, doorH * 0.5, wz, 0.14, doorH, wallT + 0.1, structuralMat, 'door_frame_jamb');
    addBox(0, doorH + 0.11, wz, doorW + 0.36, 0.22, wallT + 0.14, structuralMat, 'door_header_beam');
    addBox(0, doorH + 0.32, wz + zSign * 0.38, doorW + 0.8, 0.14, 0.65, structuralMat, 'door_canopy_hood', true);

    const innerZ = zSign * (halfD - wallT - baseboardT * 0.5);
    const segBaseW = Math.max(0.25, frontBackSegW - wallT);
    addBox(
      -halfDoor - segBaseW * 0.5 - 0.1,
      baseboardH * 0.5 + 0.08,
      innerZ,
      segBaseW,
      baseboardH,
      baseboardT,
      structuralMat,
      'interior_baseboard'
    );
    addBox(
      halfDoor + segBaseW * 0.5 + 0.1,
      baseboardH * 0.5 + 0.08,
      innerZ,
      segBaseW,
      baseboardH,
      baseboardT,
      structuralMat,
      'interior_baseboard'
    );
  }

  const sideSegD = Math.max(0.4, halfD - wallT - halfWin);
  const winLintelH = Math.max(0.25, groundH - winTopY);
  const winOpenH = Math.max(0.4, winTopY - sillH);
  for (const xSign of [-1, 1]) {
    const wx = xSign * (halfW - wallT * 0.5);
    addBox(wx, groundH * 0.5, -halfWin - sideSegD * 0.5, wallT, groundH, sideSegD, wallMat);
    addBox(wx, groundH * 0.5, halfWin + sideSegD * 0.5, wallT, groundH, sideSegD, wallMat);
    addBox(wx, sillH * 0.5, 0, wallT, sillH, winW, wallMat);
    addBox(wx, sillH - 0.05, 0, wallT + 0.16, 0.12, winW + 0.24, trimMat, 'window_sill_ledge');
    addBox(wx, winTopY + winLintelH * 0.5, 0, wallT, winLintelH, winW, wallMat);
    addBox(wx, sillH + winOpenH * 0.5, -halfWin - 0.06, wallT + 0.08, winOpenH, 0.12, structuralMat, 'window_mullion');
    addBox(wx, sillH + winOpenH * 0.5, halfWin + 0.06, wallT + 0.08, winOpenH, 0.12, structuralMat, 'window_mullion');
    addBox(wx, winTopY + 0.07, 0, wallT + 0.12, 0.16, winW + 0.32, structuralMat, 'window_header');

    const innerX = xSign * (halfW - wallT - baseboardT * 0.5);
    addBox(
      innerX,
      baseboardH * 0.5 + 0.08,
      0,
      baseboardT,
      baseboardH,
      Math.max(1.0, d - wallT * 2 - 0.1),
      structuralMat,
      'interior_baseboard'
    );
  }

  const pilasterSize = style === 'bunker' ? 0.52 : 0.38;
  for (const xSign of [-1, 1]) {
    for (const zSign of [-1, 1]) {
      addBox(
        xSign * (halfW - pilasterSize * 0.35),
        h * 0.5,
        zSign * (halfD - pilasterSize * 0.35),
        pilasterSize,
        h,
        pilasterSize,
        structuralMat,
        'corner_pilaster'
      );
    }
  }

  addBox(0, groundH + 0.06, 0, w + 0.28, 0.22, d + 0.28, structuralMat, 'story_cornice_band');

  if (style === 'city' && h >= 6) {
    for (const zSign of [-1, 1]) {
      addBox(-w * 0.28, groundH + 1.35, zSign * (halfD + 0.24), 1.1, 0.78, 0.48, structuralMat, 'facade_hvac_unit', true);
      addBox(w * 0.28, groundH + 1.35, zSign * (halfD + 0.24), 1.1, 0.78, 0.48, structuralMat, 'facade_hvac_unit', true);
    }
  } else if (style === 'warehouse') {
    for (const zOff of [-d * 0.28, d * 0.28]) {
      for (const xSign of [-1, 1]) {
        addBox(xSign * (halfW + 0.12), h * 0.5, zOff, 0.26, h, 0.32, structuralMat, 'warehouse_h_column', true);
      }
    }
  }

  if (w >= 14 && d >= 12) {
    const partW = w * 0.3;
    addBox(-w * 0.07, (groundH - 0.1) * 0.5, 0, partW, groundH - 0.1, 0.46, wallMat);
    addBox(-w * 0.07 + partW * 0.5, (groundH - 0.1) * 0.5, 0, 0.22, groundH - 0.1, 0.54, structuralMat, 'structural_column');
  }

  const upperH = Math.max(0.6, h - groundH);
  addBox(0, groundH + upperH * 0.5, 0, w, upperH, d, wallMat);

  if (!accessibleRoof) {
    const roof = addBox(0, h + 0.35, 0, w + 0.5, 0.7, d + 0.5, trimMat, 'roof_parapet');
    const cornice = addBox(0, h + 0.72, 0, w + 0.76, 0.18, d + 0.76, structuralMat, 'roof_cornice');
    addBox(w * 0.18, h + 1.45, -d * 0.15, w * 0.32, 1.5, d * 0.32, structuralMat, 'roof_penthouse', true);
    if (damagedTop) {
      roof.rotation.z = 0.05;
      roof.updateMatrix();
      cornice.rotation.z = 0.05;
      cornice.updateMatrix();
    }
  } else {
    addBox(0, h - 0.04, 0, w - 0.04, 0.08, d - 0.04, trimMat, 'walkable_roof_deck');
  }

  if (h >= 10) {
    const winBandW = w * 0.76;
    for (let yRow = groundH + 2.4; yRow <= h - 2.2; yRow += 3.8) {
      addBox(0, yRow, 0, winBandW, 1.35, d + 0.12, glassMat, 'upper_window_band');
      for (const mx of [-winBandW * 0.28, 0, winBandW * 0.28]) {
        addBox(mx, yRow, 0, 0.16, 1.42, d + 0.18, structuralMat, 'upper_window_mullion');
      }
    }
  }

  return g;
}
