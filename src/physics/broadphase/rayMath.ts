/**
 * Canonical, zero-allocation Ray-Box and Ray-Sphere intersection math.
 * Standardized slab algorithm with 1e-9 zero-direction guards to prevent division-by-zero
 * and phantom hits on parallel rays.
 */

export interface RayVector3Like {
  x: number;
  y: number;
  z: number;
}

export function intersectRaySphere(
  origin: RayVector3Like,
  dir: RayVector3Like,
  center: RayVector3Like,
  radius: number,
  maxDist: number
): number | null {
  const ocX = origin.x - center.x;
  const ocY = origin.y - center.y;
  const ocZ = origin.z - center.z;
  const b = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
  const c = ocX * ocX + ocY * ocY + ocZ * ocZ - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sqrtDisc = Math.sqrt(disc);
  let t = -b - sqrtDisc;
  if (t < 0) {
    t = -b + sqrtDisc;
  }
  if (t >= 0 && t < maxDist) return t;
  return null;
}

export function intersectRayBox(
  origin: RayVector3Like,
  dir: RayVector3Like,
  boxMin: RayVector3Like,
  boxMax: RayVector3Like,
  maxDist: number
): number | null {
  let tmin = 0;
  let tmax = maxDist;

  // X slab
  if (Math.abs(dir.x) < 1e-9) {
    if (origin.x < boxMin.x || origin.x > boxMax.x) return null;
  } else {
    const invD = 1 / dir.x;
    let t1 = (boxMin.x - origin.x) * invD;
    let t2 = (boxMax.x - origin.x) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  // Y slab
  if (Math.abs(dir.y) < 1e-9) {
    if (origin.y < boxMin.y || origin.y > boxMax.y) return null;
  } else {
    const invD = 1 / dir.y;
    let t1 = (boxMin.y - origin.y) * invD;
    let t2 = (boxMax.y - origin.y) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  // Z slab
  if (Math.abs(dir.z) < 1e-9) {
    if (origin.z < boxMin.z || origin.z > boxMax.z) return null;
  } else {
    const invD = 1 / dir.z;
    let t1 = (boxMin.z - origin.z) * invD;
    let t2 = (boxMax.z - origin.z) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin;
}
