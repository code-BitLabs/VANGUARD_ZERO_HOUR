import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import {
  AGENT_PROFILE_ALL_INFANTRY_MASK,
  buildAllowedProfilesMask,
} from '@/src/navigation/AgentTraversalProfile';

export const INFANTRY_PORTAL_MASK = AGENT_PROFILE_ALL_INFANTRY_MASK;
export const LIGHT_INFANTRY_MASK = buildAllowedProfilesMask(['player', 'standard_infantry']);

const _mergeMat4 = new THREE.Matrix4();
const _mergePos = new THREE.Vector3();
const _mergeQuat = new THREE.Quaternion();
const _mergeEuler = new THREE.Euler();
const _mergeScale = new THREE.Vector3(1, 1, 1);

export interface StaticPartSpec {
  geo: THREE.BufferGeometry;
  x: number;
  y: number;
  z: number;
  rx?: number;
  ry?: number;
  rz?: number;
  rotOrder?: THREE.EulerOrder;
}

export function buildMergedStaticMesh(
  parts: StaticPartSpec[],
  mat: THREE.Material,
  res: ResourceManager,
  scope: ResourceScope,
  name: string,
  castShadow: boolean,
  receiveShadow: boolean,
  skipBvh: boolean
): THREE.Mesh | null {
  if (parts.length === 0) return null;
  const transformed: THREE.BufferGeometry[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    _mergePos.set(p.x, p.y, p.z);
    _mergeEuler.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0, p.rotOrder ?? 'XYZ');
    _mergeQuat.setFromEuler(_mergeEuler);
    _mergeMat4.compose(_mergePos, _mergeQuat, _mergeScale);
    p.geo.applyMatrix4(_mergeMat4);
    transformed.push(p.geo);
  }
  const merged = mergeGeometries(transformed, false);
  for (let i = 0; i < transformed.length; i++) {
    transformed[i].dispose();
  }
  if (!merged) return null;
  res.registerGeometry(merged, scope);
  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  if (skipBvh) {
    mesh.userData.skipBvh = true;
  }
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  res.register('object3d', scope, () => {
    if (mesh.parent) mesh.parent.remove(mesh);
  });
  return mesh;
}

export function addVisualBox(
  parent: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  res: ResourceManager,
  scope: ResourceScope,
  name?: string,
  castShadow = true
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  res.registerGeometry(geo, scope);
  const mesh = new THREE.Mesh(geo, mat);
  if (name) mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function addRampVisualFlight(
  parent: THREE.Group,
  startX: number,
  startY: number,
  startZ: number,
  endX: number,
  endY: number,
  endZ: number,
  width: number,
  thickness: number,
  deckMat: THREE.Material,
  railMat: THREE.Material,
  res: ResourceManager,
  scope: ResourceScope,
  slopeId?: string,
  colliderMeshes?: Map<string, THREE.Mesh>
): void {
  const dx = endX - startX;
  const dy = endY - startY;
  const dz = endZ - startZ;
  const horizLen = Math.max(0.1, Math.hypot(dx, dz));
  const fullLen = Math.hypot(horizLen, dy);
  const yaw = Math.atan2(dx, dz);
  const pitch = Math.atan2(dy, horizLen);

  const flightGrp = new THREE.Group();
  flightGrp.position.set((startX + endX) * 0.5, (startY + endY) * 0.5, (startZ + endZ) * 0.5);
  flightGrp.rotation.order = 'YXZ';
  flightGrp.rotation.y = yaw;
  flightGrp.rotation.x = -pitch;
  flightGrp.matrixAutoUpdate = false;
  flightGrp.updateMatrix();

  const deckGeo = new THREE.BoxGeometry(width, thickness, fullLen + 0.16);
  res.registerGeometry(deckGeo, scope);
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.position.y = -thickness * 0.5;
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  deckMesh.matrixAutoUpdate = false;
  deckMesh.updateMatrix();
  flightGrp.add(deckMesh);
  if (slopeId && colliderMeshes) {
    colliderMeshes.set(slopeId, deckMesh);
  }

  const trimParts: StaticPartSpec[] = [];
  for (const side of [-1, 1]) {
    trimParts.push({
      geo: new THREE.BoxGeometry(0.1, 0.95, fullLen),
      x: side * (width * 0.5 - 0.05),
      y: 0.48,
      z: 0,
    });
  }
  const steps = Math.max(4, Math.floor(horizLen / 0.75));
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) / steps - 0.5;
    trimParts.push({
      geo: new THREE.BoxGeometry(width - 0.24, 0.05, 0.22),
      x: 0,
      y: 0.02,
      z: t * fullLen,
    });
  }
  const mergedTrim = buildMergedStaticMesh(
    trimParts,
    railMat,
    res,
    scope,
    'stair_rail_and_treads',
    false,
    true,
    true
  );
  if (mergedTrim) {
    flightGrp.add(mergedTrim);
  }

  parent.add(flightGrp);
}
