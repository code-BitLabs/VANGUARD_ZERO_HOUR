import * as THREE from 'three';
import type { AssetManager } from '@/src/core/AssetManager';
import type { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import type { CollisionWorld } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import type { MapId } from '@/src/schemas/common.schema';

export function buildInstancedJungleTrees(
  scene: THREE.Scene,
  heightFn: (x: number, z: number) => number,
  res: ResourceManager,
  collisionWorld: CollisionWorld,
  scope: ResourceScope
): void {
  const count = 60;
  const trunkGeo = new THREE.CylinderGeometry(0.32, 0.56, 7.8, 8);
  const crownGeo = new THREE.DodecahedronGeometry(3.6, 1);
  const subCrownGeo = new THREE.ConeGeometry(3.2, 4.4, 8);
  const fernGeo = new THREE.ConeGeometry(1.4, 1.2, 6);
  res.registerGeometry(trunkGeo, scope);
  res.registerGeometry(crownGeo, scope);
  res.registerGeometry(subCrownGeo, scope);
  res.registerGeometry(fernGeo, scope);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.95 });
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x2d4c24, roughness: 0.82 });
  const palmCrownMat = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.78 });
  res.registerMaterial(trunkMat, scope);
  res.registerMaterial(crownMat, scope);
  res.registerMaterial(palmCrownMat, scope);

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, count);
  const subCrowns = new THREE.InstancedMesh(subCrownGeo, palmCrownMat, count);
  const ferns = new THREE.InstancedMesh(fernGeo, palmCrownMat, count);
  trunks.castShadow = true;
  crowns.castShadow = true;
  subCrowns.castShadow = true;

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  let placed = 0;

  for (let i = 0; i < 120 && placed < count; i++) {
    const angle = i * 2.39996;
    const rad = 18 + (i % 14) * 6.5;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    if (Math.abs(x) < 10 || (z > 6 && z < 26)) continue;

    const y = heightFn(x, z);
    const s = 0.85 + (i % 5) * 0.1;

    dummy.position.set(x, y + 3.75 * s, z);
    dummy.scale.setScalar(s);
    dummy.rotation.set(i % 3 === 0 ? 0.06 : -0.04, angle, 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(placed, dummy.matrix);

    dummy.position.set(x, y + 8.1 * s, z);
    dummy.scale.set(s * 1.15, s * 0.85, s * 1.15);
    dummy.updateMatrix();
    crowns.setMatrixAt(placed, dummy.matrix);

    dummy.position.set(x + 0.35, y + 6.4 * s, z - 0.25);
    dummy.scale.set(s * 1.05, s * 0.9, s * 1.05);
    dummy.updateMatrix();
    subCrowns.setMatrixAt(placed, dummy.matrix);

    dummy.position.set(x, y + 0.55, z);
    dummy.scale.set(1.2, 0.85, 1.2);
    dummy.updateMatrix();
    ferns.setMatrixAt(placed, dummy.matrix);

    tint.setHSL(0.28 + (i % 4) * 0.02, 0.46, 0.24 + (i % 3) * 0.04);
    crowns.setColorAt(placed, tint);

    collisionWorld.addStaticBox({
      id: `tree_${placed}`,
      minX: x - 0.65,
      minY: y,
      minZ: z - 0.65,
      maxX: x + 0.65,
      maxY: y + 7,
      maxZ: z + 0.65,
      layer: COLLISION_LAYER.WORLD,
    });
    placed++;
  }

  trunks.count = placed;
  crowns.count = placed;
  subCrowns.count = placed;
  ferns.count = placed;
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  subCrowns.instanceMatrix.needsUpdate = true;
  ferns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  trunks.computeBoundingSphere();
  crowns.computeBoundingSphere();
  subCrowns.computeBoundingSphere();
  ferns.computeBoundingSphere();

  trunks.matrixAutoUpdate = false;
  crowns.matrixAutoUpdate = false;
  subCrowns.matrixAutoUpdate = false;
  ferns.matrixAutoUpdate = false;
  trunks.updateMatrix();
  crowns.updateMatrix();
  subCrowns.updateMatrix();
  ferns.updateMatrix();
  scene.add(trunks, crowns, subCrowns, ferns);
  res.register('object3d', scope, () => {
    scene.remove(trunks, crowns, subCrowns, ferns);
  });
}

export function buildPerimeterRidges(
  scene: THREE.Scene,
  mapId: MapId,
  assets: AssetManager,
  res: ResourceManager,
  scope: ResourceScope
): void {
  const count = 32;
  const rockGeo = new THREE.DodecahedronGeometry(11, 1);
  res.registerGeometry(rockGeo, scope);
  const rockMat = assets.getSharedMaterial(`ridge_${mapId}`, {
    color: mapId === 'desert_base' ? 0x9b7653 : mapId === 'jungle_zone' ? 0x354730 : 0x363c44,
    roughness: 0.94,
    metalness: 0.06,
  });
  const ridges = new THREE.InstancedMesh(rockGeo, rockMat, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const r = 126 + (i % 3) * 8;
    dummy.position.set(Math.cos(a) * r, 3 + (i % 4) * 2.5, Math.sin(a) * r);
    dummy.scale.set(1.6 + (i % 3) * 0.4, 1.2 + (i % 4) * 0.45, 1.5);
    dummy.rotation.y = a;
    dummy.updateMatrix();
    ridges.setMatrixAt(i, dummy.matrix);
  }
  ridges.instanceMatrix.needsUpdate = true;
  ridges.computeBoundingSphere();
  scene.add(ridges);
  res.register('object3d', scope, () => scene.remove(ridges));
}

