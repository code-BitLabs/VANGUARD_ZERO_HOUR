import * as THREE from 'three';

export function findPrimaryMesh(obj: THREE.Object3D): THREE.Mesh | null {
  let found: THREE.Mesh | null = null;
  obj.traverse((child) => {
    if (!found && child instanceof THREE.Mesh && !(child instanceof THREE.InstancedMesh)) {
      found = child;
    }
  });
  return found;
}
