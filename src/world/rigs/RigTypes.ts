import type * as THREE from 'three';

/**
 * Articulated hostile soldier rig scene-graph references returned by EnemyRigBuilder
 * and pooled by EnemyRigPool. Kept in a leaf types module to avoid circular imports.
 */
export interface SoldierRigBuild {
  root: THREE.Group;
  pelvisGroup: THREE.Group;
  torsoGroup: THREE.Group;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  weaponArm: THREE.Object3D;
  rightForearm: THREE.Group;
  leftArm: THREE.Group;
  leftForearm: THREE.Group;
  headMesh: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
  hipRestY: number;
}
