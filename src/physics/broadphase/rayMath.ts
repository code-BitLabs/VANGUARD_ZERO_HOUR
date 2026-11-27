/**
 * Canonical, zero-allocation Ray-Box and Ray-Sphere intersection math.
 * Single slab implementation shared by weapon hitboxes and the world swept-cast system.
 */

export const RAY_BOX_PARALLEL_EPSILON = 1e-9;
/** Stricter parallel guard used by world swept casts so near-axis rays never resolve from a 1/0 blow-up. */
export const RAY_BOX_PARALLEL_EPSILON_STRICT = 1e-8;

export interface RayVector3Like {
  x: number;
  y: number;
  z: number;
}

export interface RayBoxSlabHit {
  distance: number;
  normalX: number;
  normalY: number;
  normalZ: number;
}

// Only touched inside the synchronous, callback-free helpers below.
const slabScratch: RayBoxSlabHit = {
  distance: 0,
  normalX: 0,
  normalY: 0,
  normalZ: 0,
};

/**
 * PHY-02 hardening guard. NaN/infinite ray inputs make every slab comparison false, so the
 * algorithm falls through to "ray started inside" and reports a phantom `distance: 0` contact
 * (a box bounds input is not checked: those are authored world geometry, not per-shot input).
 * Callers must treat `false` as a clean miss; the upstream non-finite value is still a bug.
 */
function hasFiniteRayInput(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number
): boolean {
  return (
    Number.isFinite(ox) &&
    Number.isFinite(oy) &&
    Number.isFinite(oz) &&
    Number.isFinite(dx) &&
    Number.isFinite(dy) &&
    Number.isFinite(dz) &&
    // A non-finite budget would let the slab exit test succeed at any distance.
    Number.isFinite(maxDist)
  );
}

/**
 * Axis-aligned 3-slab ray test. Writes exit distance `t` and the true entry-face normal into `out`.
 * Any `|dir| < epsilon` component is treated as parallel.
 * Returns `false` (a miss, `out` untouched) for non-finite ray inputs or a non-finite `maxDist`.
 */
export function intersectRayBoxSlabs(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist: number,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  epsilon: number,
  out: RayBoxSlabHit
): boolean {
  if (!hasFiniteRayInput(ox, oy, oz, dx, dy, dz, maxDist)) return false;

  let tmin = 0;
  let tmax = maxDist;
  let nx = 0;
  let ny = 0;
  let nz = 0;

  // X slab
  if (Math.abs(dx) < epsilon) {
    if (ox < minX || ox > maxX) return false;
  } else {
    const inv = 1 / dx;
    let t1 = (minX - ox) * inv;
    let t2 = (maxX - ox) * inv;
    let n1x = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n1x = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = n1x;
      ny = 0;
      nz = 0;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  // Y slab
  if (Math.abs(dy) < epsilon) {
    if (oy < minY || oy > maxY) return false;
  } else {
    const inv = 1 / dy;
    let t1 = (minY - oy) * inv;
    let t2 = (maxY - oy) * inv;
    let n1y = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n1y = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = 0;
      ny = n1y;
      nz = 0;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  // Z slab
  if (Math.abs(dz) < epsilon) {
    if (oz < minZ || oz > maxZ) return false;
  } else {
    const inv = 1 / dz;
    let t1 = (minZ - oz) * inv;
    let t2 = (maxZ - oz) * inv;
    let n1z = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n1z = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      nx = 0;
      ny = 0;
      nz = n1z;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (tmin < 0 || tmin > maxDist) return false;

  // Ray started inside the volume (tmin === 0): report the nearest face so contacts keep a usable normal.
  if (nx === 0 && ny === 0 && nz === 0) {
    const dMinX = Math.abs(ox - minX);
    const dMaxX = Math.abs(maxX - ox);
    const dMinY = Math.abs(oy - minY);
    const dMaxY = Math.abs(maxY - oy);
    const dMinZ = Math.abs(oz - minZ);
    const dMaxZ = Math.abs(maxZ - oz);
    const minD = Math.min(dMinX, dMaxX, dMinY, dMaxY, dMinZ, dMaxZ);
    if (minD === dMinX) nx = -1;
    else if (minD === dMaxX) nx = 1;
    else if (minD === dMinY) ny = -1;
    else if (minD === dMaxY) ny = 1;
    else if (minD === dMinZ) nz = -1;
    else nz = 1;
  }

  out.distance = tmin;
  out.normalX = nx;
  out.normalY = ny;
  out.normalZ = nz;
  return true;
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
  maxDist: number,
  epsilon: number = RAY_BOX_PARALLEL_EPSILON
): number | null {
  const hit = intersectRayBoxSlabs(
    origin.x,
    origin.y,
    origin.z,
    dir.x,
    dir.y,
    dir.z,
    maxDist,
    boxMin.x,
    boxMin.y,
    boxMin.z,
    boxMax.x,
    boxMax.y,
    boxMax.z,
    epsilon,
    slabScratch
  );
  return hit ? slabScratch.distance : null;
}

/** Ray/slab parallelism guard shared by oriented (tilted) region casts. */
export const SLOPE_SLAB_PARALLEL_EPSILON = 1e-8;

export interface LocalSlabHit {
  distance: number;
  axis: number;
  sign: number;
}

export const localSlabHitScratch: LocalSlabHit = { distance: 0, axis: -1, sign: 1 };

/**
 * Origin-centred 3-slab test used by oriented (tilted) region raycasts.
 * Returns entry distance, the dominant entry axis (0/1/2, -1 when starting inside)
 * and the entry sign so the caller can map the hit normal back into world space.
 */
export function intersectLocalSlabs(
  lox: number,
  loy: number,
  loz: number,
  ldx: number,
  ldy: number,
  ldz: number,
  hx: number,
  hy: number,
  hz: number,
  maxDist: number,
  epsilon: number,
  out: LocalSlabHit = localSlabHitScratch
): boolean {
  if (!hasFiniteRayInput(lox, loy, loz, ldx, ldy, ldz, maxDist)) return false;

  let tmin = 0;
  let tmax = maxDist;
  let axis = -1;
  let sign = 1;

  for (let i = 0; i < 3; i++) {
    const lo = i === 0 ? lox : i === 1 ? loy : loz;
    const ld = i === 0 ? ldx : i === 1 ? ldy : ldz;
    const h = i === 0 ? hx : i === 1 ? hy : hz;

    if (Math.abs(ld) < epsilon) {
      if (lo < -h || lo > h) return false;
      continue;
    }

    const inv = 1 / ld;
    let t1 = (-h - lo) * inv;
    let t2 = (h - lo) * inv;
    let s = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      s = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      axis = i;
      sign = s;
    }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return false;
  }

  if (tmin < 0 || tmin > maxDist) return false;
  out.distance = tmin;
  out.axis = axis;
  out.sign = sign;
  return true;
}
