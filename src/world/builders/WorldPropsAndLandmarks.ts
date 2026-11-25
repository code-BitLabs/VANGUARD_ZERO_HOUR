import * as THREE from 'three';
import { AssetManager } from '@/src/core/AssetManager';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { MapId } from '@/src/schemas/common.schema';
import { WorldChunkManager } from '@/src/world/WorldChunkManager';


export function buildMissionEnvironmentalStorytelling(
  missionId: number,
  mapId: MapId,
  scene: THREE.Scene,
  assets: AssetManager,
  res: ResourceManager,
  chunkManager: WorldChunkManager,
  animatedProps: Array<{ update: (elapsed: number) => void }>,
  scope: ResourceScope,
  collisionWorld?: CollisionWorld
): void {
  const grp = new THREE.Group();
  grp.name = `mission_${missionId}_landmarks`;

  const terrainYAt = (x: number, z: number): number =>
    collisionWorld ? collisionWorld.getTerrainHeightOnly(x, z) : 0;

  const registerLandmarkCollider = (
    id: string,
    x: number,
    minY: number,
    z: number,
    halfW: number,
    maxY: number,
    halfD: number,
    tag: 'building_pillar' | 'cover_barrier' | 'prop' = 'prop',
    yaw = 0
  ): void => {
    if (!collisionWorld) return;
    const cos = Math.abs(Math.cos(yaw));
    const sin = Math.abs(Math.sin(yaw));
    const aabbHx = halfW * cos + halfD * sin;
    const aabbHz = halfW * sin + halfD * cos;
    collisionWorld.addStaticBox({
      id,
      minX: x - aabbHx,
      minY,
      minZ: z - aabbHz,
      maxX: x + aabbHx,
      maxY,
      maxZ: z + aabbHz,
      yaw: Math.abs(yaw) > 0.001 ? yaw : undefined,
      centerX: Math.abs(yaw) > 0.001 ? x : undefined,
      centerZ: Math.abs(yaw) > 0.001 ? z : undefined,
      halfExtX: Math.abs(yaw) > 0.001 ? halfW : undefined,
      halfExtZ: Math.abs(yaw) > 0.001 ? halfD : undefined,
      layer: tag === 'cover_barrier' ? COLLISION_LAYER.COVER : COLLISION_LAYER.WORLD,
      tag,
    });
  };

  const steelMat = assets.getSharedMaterial('landmark_steel', {
    pattern: 'metal_plate',
    roughness: 0.44,
    metalness: 0.74,
    color: 0x3b4450,
  });
  const concreteMat = assets.getSharedMaterial('landmark_concrete', {
    pattern: 'concrete',
    roughness: 0.88,
    metalness: 0.08,
    color: 0x686e75,
  });
  const hazardMat = assets.getSharedMaterial('landmark_hazard', {
    pattern: 'warning_stripe',
    roughness: 0.6,
    metalness: 0.25,
  });

  const addLandmarkBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    rx = 0,
    ry = 0,
    rz = 0,
    castShadow = true
  ): THREE.Mesh => {
    const geo = new THREE.BoxGeometry(w, h, d);
    res.registerGeometry(geo, scope);
    const m = new THREE.Mesh(geo, mat);
    m.userData.skipBvh = true;
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = castShadow;
    m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    grp.add(m);
    return m;
  };

  if (missionId === 1) {
    // M1 OP. IRON DAWN: Collapsed Elevated Overpass Span framing Northern Horizon + Steel Highway Portal Gantry
    addLandmarkBox(3.4, 9.2, 3.4, -22, 4.6, -78, concreteMat);
    addLandmarkBox(3.4, 9.2, 3.4, 22, 4.6, -78, concreteMat);
    registerLandmarkCollider('m1_overpass_pier_W', -22, 0, -78, 1.7, 9.2, 1.7, 'building_pillar');
    registerLandmarkCollider('m1_overpass_pier_E', 22, 0, -78, 1.7, 9.2, 1.7, 'building_pillar');
    addLandmarkBox(24, 1.6, 8.5, -14, 9.4, -78, concreteMat, 0, 0, -0.14);
    addLandmarkBox(24, 1.6, 8.5, 14, 9.4, -78, concreteMat, 0, 0, 0.12);
    addLandmarkBox(18, 0.55, 0.55, 0, 8.8, -78, steelMat, 0, 0, 0.06);

    // Overhead steel box-truss highway gantry at z = 12 (8.2m clearance above boulevard, grounded on concrete piers)
    addLandmarkBox(1.4, 1.4, 1.4, -10.8, 0.7, 12, concreteMat);
    addLandmarkBox(1.4, 1.4, 1.4, 10.8, 0.7, 12, concreteMat);
    addLandmarkBox(0.55, 8.8, 0.55, -10.8, 5.2, 12, steelMat);
    addLandmarkBox(0.55, 8.8, 0.55, 10.8, 5.2, 12, steelMat);
    registerLandmarkCollider('m1_gantry_pier_W', -10.8, 0, 12, 0.72, 9.2, 0.72, 'building_pillar');
    registerLandmarkCollider('m1_gantry_pier_E', 10.8, 0, 12, 0.72, 9.2, 0.72, 'building_pillar');
    // Upper & lower box-truss chords + vertical stanchions so signage is unmistakably anchored
    addLandmarkBox(22.2, 0.36, 0.48, 0, 9.3, 12, steelMat);
    addLandmarkBox(22.2, 0.36, 0.48, 0, 7.5, 12, steelMat);
    for (const sx of [-7.8, -3.9, 0, 3.9, 7.8]) {
      addLandmarkBox(0.24, 1.8, 0.34, sx, 8.4, 12, steelMat);
    }
    const signFrameMat = assets.getSharedMaterial('m1_gantry_slate', {
      pattern: 'metal_plate',
      color: 0x26313d,
      roughness: 0.62,
      metalness: 0.45,
    });
    // Backed steel directional sign panel flush against truss with riveted mounting brackets
    addLandmarkBox(7.2, 1.55, 0.22, -2.6, 8.4, 12.26, signFrameMat);
    addLandmarkBox(7.4, 0.14, 0.28, -2.6, 9.22, 12.26, steelMat);
    addLandmarkBox(7.4, 0.14, 0.28, -2.6, 7.58, 12.26, steelMat);
    addLandmarkBox(4.8, 1.35, 0.22, 4.6, 8.4, 12.26, hazardMat);
    addLandmarkBox(5.0, 0.14, 0.28, 4.6, 9.12, 12.26, steelMat);
    addLandmarkBox(5.0, 0.14, 0.28, 4.6, 7.68, 12.26, steelMat);

    // M1 Urban Storytelling: Burned Transport Hull & Field Checkpoint Bunker at East Boulevard Shoulder
    const charredHullMat = assets.getSharedMaterial('m1_wreck_charred', {
      color: 0x262b30,
      roughness: 0.88,
      metalness: 0.35,
    });
    addLandmarkBox(2.4, 1.15, 5.2, 15.5, 0.65, 22, charredHullMat, 0.05, -0.32, 0.08);
    addLandmarkBox(2.1, 0.75, 2.2, 15.2, 1.45, 21.4, charredHullMat, 0.05, -0.32, 0.08);
    registerLandmarkCollider('m1_burned_hull', 15.5, 0, 22, 1.25, 1.85, 2.65, 'cover_barrier', -0.32);
    addLandmarkBox(3.8, 0.9, 1.1, -15.5, 0.45, 18, concreteMat, 0, 0.28, 0);
    addLandmarkBox(0.35, 3.2, 0.35, -17.2, 1.6, 17.5, steelMat);
    registerLandmarkCollider('m1_checkpoint_wall', -15.5, 0, 18, 1.9, 1.0, 0.58, 'cover_barrier', 0.28);
  } else if (missionId === 2 || mapId === 'desert_base') {
    // M2 OP. RED DUST: Twin Pressurized LNG Horton-Spheres + Overhead Refinery Pipeline Bridge
    const sphereGeo = new THREE.SphereGeometry(5.8, 18, 14);
    res.registerGeometry(sphereGeo, scope);
    const tankWhiteMat = assets.getSharedMaterial('m2_lng_sphere', {
      color: 0xd6cfc2,
      roughness: 0.42,
      metalness: 0.58,
    });
    for (const sx of [-48, 48]) {
      const sy = terrainYAt(sx, -44);
      const sph = new THREE.Mesh(sphereGeo, tankWhiteMat);
      sph.userData.skipBvh = true;
      sph.position.set(sx, sy + 7.6, -44);
      sph.castShadow = true;
      grp.add(sph);
      registerLandmarkCollider(`m2_lng_sphere_${sx < 0 ? 'W' : 'E'}`, sx, sy - 1.0, -44, 5.4, sy + 13.4, 5.4, 'prop');
      for (const [lx, lz] of [
        [-3.5, -3.5],
        [3.5, -3.5],
        [-3.5, 3.5],
        [3.5, 3.5],
      ]) {
        addLandmarkBox(0.55, 8.4, 0.55, sx + lx, sy + 3.0, -44 + lz, steelMat);
      }
    }
    for (const px of [-18, 18]) {
      const py = terrainYAt(px, -18);
      addLandmarkBox(0.6, 9.2, 0.6, px, py + 3.4, -18, steelMat);
      registerLandmarkCollider(`m2_pipe_tower_${px < 0 ? 'W' : 'E'}`, px, py - 1.0, -18, 0.42, py + 8.0, 0.42, 'building_pillar');
    }
    const pipeGeo = new THREE.CylinderGeometry(0.48, 0.48, 37, 12);
    pipeGeo.rotateZ(Math.PI / 2);
    res.registerGeometry(pipeGeo, scope);
    for (const pzOff of [-0.65, 0.65]) {
      const pipe = new THREE.Mesh(pipeGeo, steelMat);
      pipe.userData.skipBvh = true;
      pipe.position.set(0, 7.6, -18 + pzOff);
      grp.add(pipe);
    }
    // M2 Desert Convoy Wreckage & Sandbag Checkpoints along Highway 14 Shoulder (terrain-anchored!)
    const desertRustMat = assets.getSharedMaterial('m2_convoy_rust', {
      color: 0x5c3a28,
      roughness: 0.86,
      metalness: 0.32,
    });
    const wreckY = terrainYAt(-15.5, 26);
    addLandmarkBox(2.5, 1.3, 5.8, -15.5, wreckY + 0.65, 26, desertRustMat, 0.04, 0.42, -0.09);
    addLandmarkBox(2.3, 0.9, 2.4, -14.8, wreckY + 1.5, 27.2, desertRustMat, 0.04, 0.42, -0.09);
    registerLandmarkCollider('m2_convoy_wreck', -15.5, wreckY - 0.4, 26, 1.3, wreckY + 1.95, 2.95, 'cover_barrier', 0.42);
    const cpY = terrainYAt(15.5, -8);
    addLandmarkBox(4.4, 1.1, 1.2, 15.5, cpY + 0.55, -8, concreteMat, 0, -0.22, 0);
    registerLandmarkCollider('m2_checkpoint_east', 15.5, cpY - 0.4, -8, 2.2, cpY + 1.15, 0.62, 'cover_barrier', -0.22);
  }

  if (missionId === 3) {
    // M3 OP. NIGHTFALL: Geodesic Radome Domes + Rain-Slicked Specular Puddles + Cyan Facade Beacons
    const radomeGeo = new THREE.IcosahedronGeometry(3.8, 1);
    res.registerGeometry(radomeGeo, scope);
    const radomeMat = assets.getSharedMaterial('m3_radome', {
      color: 0xcbd5e1,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.22,
      roughness: 0.35,
      metalness: 0.45,
    });
    for (const [rx, ry, rz] of [
      [-26, 29.5, -42],
      [26, 23.5, -44],
    ] as const) {
      const dome = new THREE.Mesh(radomeGeo, radomeMat);
      dome.userData.skipBvh = true;
      dome.position.set(rx, ry, rz);
      grp.add(dome);
    }

    const puddleMat = assets.getSharedMaterial('m3_rain_puddle', {
      color: 0x0f172a,
      roughness: 0.05,
      metalness: 0.92,
    });
    const puddleGeo = new THREE.CircleGeometry(3.6, 16);
    puddleGeo.rotateX(-Math.PI / 2);
    res.registerGeometry(puddleGeo, scope);
    for (const [px, pz, sx, sz] of [
      [-3.5, 24, 1.4, 2.1],
      [4.2, 6, 1.2, 1.8],
      [-2.8, -12, 1.5, 2.3],
      [3.6, -32, 1.3, 1.9],
    ] as const) {
      const puddle = new THREE.Mesh(puddleGeo, puddleMat);
      puddle.userData.skipBvh = true;
      puddle.position.set(px, 0.032, pz);
      puddle.scale.set(sx, 1, sz);
      grp.add(puddle);
    }

    const neonCyan = assets.getSharedMaterial('m3_neon_cyan', {
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.15,
    });
    addLandmarkBox(0.18, 9.5, 0.45, -19.8, 10.5, 30, neonCyan);
    addLandmarkBox(0.18, 9.5, 0.45, 19.8, 10.5, 28, neonCyan);
  }

  if (missionId === 4 || mapId === 'jungle_zone') {
    // M4 OP. VIPER CANOPY: Suspension Bridge Cable Towers + Mossy River Boulders
    const boulderGeo = new THREE.DodecahedronGeometry(1.35, 1);
    res.registerGeometry(boulderGeo, scope);
    const mossRockMat = assets.getSharedMaterial('m4_moss_boulder', {
      color: 0x3b4d38,
      roughness: 0.92,
      metalness: 0.05,
    });
    for (const [bIdx, [bx, bz, s]] of (
      [
        [-14, 15.5, 1.3],
        [-9, 17.2, 0.9],
        [11, 14.8, 1.4],
        [16, 17.6, 1.0],
        [-40, 16.0, 1.5],
        [40, 15.2, 1.4],
      ] as const
    ).entries()) {
      const rock = new THREE.Mesh(boulderGeo, mossRockMat);
      rock.userData.skipBvh = true;
      rock.position.set(bx, -0.25, bz);
      rock.scale.set(s * 1.3, s * 0.75, s);
      grp.add(rock);
      registerLandmarkCollider(
        `m4_river_boulder_${bIdx}`,
        bx,
        -1.2,
        bz,
        1.15 * s,
        0.55 * s,
        0.95 * s,
        'prop'
      );
    }
    for (const bz of [8.5, 23.5]) {
      addLandmarkBox(0.45, 5.8, 0.45, -4.1, 2.9, bz, steelMat);
      addLandmarkBox(0.45, 5.8, 0.45, 4.1, 2.9, bz, steelMat);
      addLandmarkBox(8.8, 0.42, 0.45, 0, 5.6, bz, steelMat);
      registerLandmarkCollider(`m4_bridge_tower_${bz}_W`, -4.1, -0.5, bz, 0.28, 5.8, 0.28, 'building_pillar');
      registerLandmarkCollider(`m4_bridge_tower_${bz}_E`, 4.1, -0.5, bz, 0.28, 5.8, 0.28, 'building_pillar');
    }
    // M4 Jungle Bridgehead Camo Field Post & Radio Mast on North Bank
    const camoTarpMat = assets.getSharedMaterial('m4_camo_tarp', {
      color: 0x36452e,
      roughness: 0.92,
      metalness: 0.05,
    });
    const postBaseY = terrainYAt(-7.5, 2.85);
    addLandmarkBox(0.22, 2.8, 0.22, -9.5, postBaseY + 1.4, 4.5, steelMat);
    addLandmarkBox(0.22, 2.8, 0.22, -5.5, postBaseY + 1.4, 4.5, steelMat);
    addLandmarkBox(0.22, 2.8, 0.22, -9.5, postBaseY + 1.4, 1.2, steelMat);
    addLandmarkBox(0.22, 2.8, 0.22, -5.5, postBaseY + 1.4, 1.2, steelMat);
    addLandmarkBox(4.6, 0.16, 3.8, -7.5, postBaseY + 2.82, 2.85, camoTarpMat, 0.05, 0, 0);
    addLandmarkBox(0.14, 7.2, 0.14, -9.8, postBaseY + 3.6, 1.0, steelMat);
  }

  if (missionId === 5 || mapId === 'industrial_complex') {
    // M5 OP. ZERO HOUR: Twin 28m Volcanic Blast Furnace Stacks + Glowing Molten Slag Vats
    const furnaceBodyGeo = new THREE.CylinderGeometry(3.6, 4.8, 26, 16);
    const slagVatGeo = new THREE.CylinderGeometry(2.6, 2.2, 1.8, 14);
    const slagSurfaceGeo = new THREE.CircleGeometry(2.45, 14);
    slagSurfaceGeo.rotateX(-Math.PI / 2);
    res.registerGeometry(furnaceBodyGeo, scope);
    res.registerGeometry(slagVatGeo, scope);
    res.registerGeometry(slagSurfaceGeo, scope);

    const moltenMat = assets.getSharedMaterial('m5_molten_slag', {
      color: 0xff5722,
      emissive: 0xea580c,
      emissiveIntensity: 1.45,
      roughness: 0.25,
    });

    for (const fx of [-50, 50]) {
      const stack = new THREE.Mesh(furnaceBodyGeo, steelMat);
      stack.userData.skipBvh = true;
      stack.position.set(fx, 13, -32);
      stack.castShadow = true;
      grp.add(stack);
      registerLandmarkCollider(`m5_blast_furnace_${fx < 0 ? 'W' : 'E'}`, fx, 0, -32, 4.5, 26, 4.5, 'prop');

      const crownGlow = addLandmarkBox(8.2, 1.2, 8.2, fx, 25.2, -32, moltenMat);
      crownGlow.userData.skipBvh = true;
    }

    for (const vx of [-22, 22]) {
      const vat = new THREE.Mesh(slagVatGeo, steelMat);
      vat.userData.skipBvh = true;
      vat.position.set(vx, 0.9, -2);
      grp.add(vat);
      registerLandmarkCollider(`m5_slag_vat_${vx < 0 ? 'W' : 'E'}`, vx, 0, -2, 2.55, 1.85, 2.55, 'prop');

      const lava = new THREE.Mesh(slagSurfaceGeo, moltenMat);
      lava.userData.skipBvh = true;
      lava.position.set(vx, 1.82, -2);
      grp.add(lava);

      // High-visibility hazard stanchions framing each molten slag hazard perimeter
      for (const [bxOff, bzOff] of [
        [-3.4, -3.4],
        [3.4, -3.4],
        [-3.4, 3.4],
        [3.4, 3.4],
      ] as const) {
        addLandmarkBox(0.32, 1.35, 0.32, vx + bxOff, 0.68, -2 + bzOff, hazardMat);
      }
    }

    animatedProps.push({
      update: (elapsed) => {
        moltenMat.emissiveIntensity = 1.25 + 0.35 * Math.sin(elapsed * 3.2);
      },
    });
  }

  // Route each static landmark mesh into WorldChunkManager so landmarks participate in
  // frustum culling and static chunk geometry merging (expanding chunk bounds dynamically).
  const children = grp.children.slice();
  for (let i = 0; i < children.length; i++) {
    const child = children[i];
    child.updateMatrix();
    chunkManager.registerObject(child, child.position.x, child.position.z, scene);
  }
}


export {
  buildMovingGantry,
  buildCompositeBridge,
  buildConcreteBarrier,
  buildExplosiveBarrel,
  buildFuelTank,
  buildWoodenSupplyStack,
  buildVehicleServiceBay,
} from './props/IndustrialPropBuilder';

export {
  buildRadarRelay,
  buildWeaponsCache,
  buildSearchlightTower,
  buildSupplyCrate,
  buildMedArmorStation,
  buildExtractionBeacon,
} from './props/MilitaryPropBuilder';

export {
  buildInstancedJungleTrees,
  buildPerimeterRidges,
} from './props/VegetationAndTerrainBuilder';

export {
  buildEnterableBuildingMesh,
} from './props/EnterableBuildingBuilder';
