import { describe, expect, it } from 'vitest';
import { COLLISION_LAYER, type SpatialAABB } from '@/src/physics/SpatialHash';
import { CollisionSystem, type RaycastHitResult } from '@/src/physics/solvers/CollisionSystem';
import { intersectRayBox, RAY_BOX_PARALLEL_EPSILON_STRICT } from '@/src/physics/broadphase/rayMath';

interface SlabOracleResult {
  distance: number;
  normalX: number;
  normalY: number;
  normalZ: number;
}

/**
 * Frozen oracle: the pre-refactor CollisionSystem slab algorithm (1e-8 parallel guard).
 * Kept verbatim so the shared rayMath implementation can never drift from it silently.
 */
function oracleSlabHit(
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
  out: SlabOracleResult
): boolean {
  let tmin = 0;
  let tmax = maxDist;
  let nx = 0;
  let ny = 0;
  let nz = 0;

  if (Math.abs(dx) < 1e-8) {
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

  if (Math.abs(dy) < 1e-8) {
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

  if (Math.abs(dz) < 1e-8) {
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

interface DeterministicRng {
  (): number;
}

function makeLcg(seed: number): DeterministicRng {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeBox(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): SpatialAABB {
  return {
    id: 'test_box',
    minX,
    minY,
    minZ,
    maxX,
    maxY,
    maxZ,
    layer: COLLISION_LAYER.WORLD,
  };
}

function makeHitScratch(): RaycastHitResult {
  return {
    hit: false,
    distance: 0,
    pointX: 0,
    pointY: 0,
    pointZ: 0,
    normalX: 0,
    normalY: 1,
    normalZ: 0,
    collider: null,
  };
}

function makeOracleScratch(): SlabOracleResult {
  return { distance: 0, normalX: 0, normalY: 1, normalZ: 0 };
}

function aimAtBox(
  rng: DeterministicRng,
  ox: number,
  oy: number,
  oz: number,
  cx: number,
  cy: number,
  cz: number,
  hx: number,
  hy: number,
  hz: number
): [number, number, number] {
  const tx = cx + (rng() - 0.5) * 1.8 * hx;
  const ty = cy + (rng() - 0.5) * 1.8 * hy;
  const tz = cz + (rng() - 0.5) * 1.8 * hz;
  let dx = tx - ox;
  let dy = ty - oy;
  let dz = tz - oz;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) {
    dx = 0;
    dy = 0;
    dz = 1;
  } else {
    dx /= len;
    dy /= len;
    dz /= len;
  }
  return [dx, dy, dz];
}

describe('ray-box slab equivalence (CollisionSystem vs canonical rayMath)', () => {
  const system = new CollisionSystem();
  const hit = makeHitScratch();
  const oracle = makeOracleScratch();

  it('matches the frozen pre-refactor algorithm on 2000 seeded random rays and boxes', () => {
    const rng = makeLcg(0x5eed1234);
    let hits = 0;
    let misses = 0;

    for (let i = 0; i < 2000; i++) {
      const cx = (rng() - 0.5) * 16;
      const cy = (rng() - 0.5) * 8;
      const cz = (rng() - 0.5) * 16;
      const hx = 0.05 + rng() * 3;
      const hy = 0.05 + rng() * 3;
      const hz = 0.05 + rng() * 3;
      const box = makeBox(cx - hx, cy - hy, cz - hz, cx + hx, cy + hy, cz + hz);

      const ox = (rng() - 0.5) * 24;
      const oy = (rng() - 0.5) * 12;
      const oz = (rng() - 0.5) * 24;

      let dx: number;
      let dy: number;
      let dz: number;
      if (rng() < 0.65) {
        const aimed = aimAtBox(rng, ox, oy, oz, cx, cy, cz, hx, hy, hz);
        dx = aimed[0];
        dy = aimed[1];
        dz = aimed[2];
      } else if (rng() < 0.18) {
        dx = 0;
        dy = 0;
        dz = rng() < 0.5 ? -1 : 1;
      } else {
        dx = rng() * 2 - 1;
        dy = rng() * 2 - 1;
        dz = rng() * 2 - 1;
        const len = Math.hypot(dx, dy, dz);
        dx /= len;
        dy /= len;
        dz /= len;
      }

      const maxDist = 0.25 + rng() * 30;
      const radius = rng() < 0.3 ? rng() * 0.4 : 0;

      const hitResult = system.intersectRayBox(ox, oy, oz, dx, dy, dz, maxDist, box, radius, hit);
      const oracleResult = oracleSlabHit(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        maxDist,
        box.minX - radius,
        box.minY - radius,
        box.minZ - radius,
        box.maxX + radius,
        box.maxY + radius,
        box.maxZ + radius,
        oracle
      );

      expect(hitResult).toBe(oracleResult);
      if (oracleResult) {
        hits++;
        expect(hit.distance).toBe(oracle.distance);
        expect(hit.normalX).toBe(oracle.normalX);
        expect(hit.normalY).toBe(oracle.normalY);
        expect(hit.normalZ).toBe(oracle.normalZ);
        expect(hit.pointX).toBe(ox + dx * oracle.distance);
        expect(hit.pointY).toBe(oy + dy * oracle.distance);
        expect(hit.pointZ).toBe(oz + dz * oracle.distance);
        expect(hit.collider).toBe(box);
        expect(hit.hit).toBe(true);
      } else {
        misses++;
      }
    }

    expect(hits).toBeGreaterThan(100);
    expect(misses).toBeGreaterThan(100);
  });

  it('matches the frozen oracle across degenerate near-parallel direction components', () => {
    const box = makeBox(-1, -1, -1, 1, 1, 1);
    const magnitudes = [0, 1e-13, 1e-11, 1e-10, 1e-9, 5e-9, 1e-8, 2e-8, 1e-7, 1e-5];

    for (const magnitude of magnitudes) {
      for (const sign of [-1, 1]) {
        for (let axis = 0; axis < 3; axis++) {
          for (const originOffset of [-2.5, -1, 0, 0.5, 1, 4]) {
            const dirs = [0.37, 0.51, 0.77];
            dirs[axis] = sign * magnitude;
            const origin = [0.13, -0.29, 0.41];
            origin[axis] = originOffset;

            const hitResult = system.intersectRayBox(
              origin[0],
              origin[1],
              origin[2],
              dirs[0],
              dirs[1],
              dirs[2],
              12,
              box,
              0,
              hit
            );
            const oracleResult = oracleSlabHit(
              origin[0],
              origin[1],
              origin[2],
              dirs[0],
              dirs[1],
              dirs[2],
              12,
              box.minX,
              box.minY,
              box.minZ,
              box.maxX,
              box.maxY,
              box.maxZ,
              oracle
            );

            expect(hitResult).toBe(oracleResult);
            if (oracleResult) {
              expect(hit.distance).toBe(oracle.distance);
              expect(hit.normalX).toBe(oracle.normalX);
              expect(hit.normalY).toBe(oracle.normalY);
              expect(hit.normalZ).toBe(oracle.normalZ);
            }
          }
        }
      }
    }
  });

  it('agrees exactly with canonical intersectRayBox for well-conditioned rays', () => {
    const rng = makeLcg(0xa11ce);
    let compared = 0;

    for (let i = 0; i < 1500; i++) {
      const box = makeBox(
        (rng() - 0.5) * 12,
        (rng() - 0.5) * 6,
        (rng() - 0.5) * 12,
        (rng() - 0.5) * 12,
        (rng() - 0.5) * 6,
        (rng() - 0.5) * 12
      );
      const minX = Math.min(box.minX, box.maxX);
      const maxX = Math.max(box.minX, box.maxX);
      const minY = Math.min(box.minY, box.maxY);
      const maxY = Math.max(box.minY, box.maxY);
      const minZ = Math.min(box.minZ, box.maxZ);
      const maxZ = Math.max(box.minZ, box.maxZ);
      const ordered = makeBox(minX, minY, minZ, maxX, maxY, maxZ);

      const ox = (rng() - 0.5) * 20;
      const oy = (rng() - 0.5) * 10;
      const oz = (rng() - 0.5) * 20;
      let dx: number;
      let dy: number;
      let dz: number;
      if (rng() < 0.7) {
        const aimed = aimAtBox(
          rng,
          ox,
          oy,
          oz,
          (minX + maxX) * 0.5,
          (minY + maxY) * 0.5,
          (minZ + maxZ) * 0.5,
          (maxX - minX) * 0.5,
          (maxY - minY) * 0.5,
          (maxZ - minZ) * 0.5
        );
        dx = aimed[0];
        dy = aimed[1];
        dz = aimed[2];
      } else {
        dx = rng() * 2 - 1;
        dy = rng() * 2 - 1;
        dz = rng() * 2 - 1;
        const len = Math.hypot(dx, dy, dz);
        dx /= len;
        dy /= len;
        dz /= len;
      }
      if (Math.abs(dx) < 1e-6 || Math.abs(dy) < 1e-6 || Math.abs(dz) < 1e-6) continue;
      const maxDist = 0.5 + rng() * 25;

      const systemHit = system.intersectRayBox(ox, oy, oz, dx, dy, dz, maxDist, ordered, 0, hit);
      const canonical = intersectRayBox(
        { x: ox, y: oy, z: oz },
        { x: dx, y: dy, z: dz },
        { x: minX, y: minY, z: minZ },
        { x: maxX, y: maxY, z: maxZ },
        maxDist
      );

      expect(systemHit).toBe(canonical !== null);
      if (canonical !== null) {
        expect(hit.distance).toBe(canonical);
        compared++;
      }
    }

    expect(compared).toBeGreaterThan(50);
  });

  it('documents the intentional stricter parallel guard on world swept casts', () => {
    // 5e-9 sits between the canonical 1e-9 guard and the world-cast 1e-8 guard.
    const tinyBox = makeBox(2e-12, -1, -1, 4e-12, 1, 1);
    const dx = 5e-9;

    expect(RAY_BOX_PARALLEL_EPSILON_STRICT).toBe(1e-8);
    expect(system.intersectRayBox(0, 0, 0, dx, 0, 1, 1e-3, tinyBox, 0, hit)).toBe(false);

    const canonical = intersectRayBox(
      { x: 0, y: 0, z: 0 },
      { x: dx, y: 0, z: 1 },
      { x: tinyBox.minX, y: tinyBox.minY, z: tinyBox.minZ },
      { x: tinyBox.maxX, y: tinyBox.maxY, z: tinyBox.maxZ },
      1e-3
    );
    expect(canonical).not.toBeNull();
  });

  it('reports the nearest face normal for rays that start inside the expanded box', () => {
    const box = makeBox(-1, -1, -1, 1, 1, 1);
    expect(system.intersectRayBox(0.9, 0, 0, 1, 0, 0, 5, box, 0, hit)).toBe(true);
    expect(hit.distance).toBe(0);
    expect(hit.normalX).toBe(1);
    expect(hit.normalY).toBe(0);
    expect(hit.normalZ).toBe(0);
    expect(hit.pointX).toBe(0.9);
    expect(hit.pointY).toBe(0);
    expect(hit.pointZ).toBe(0);
  });

  it('keeps the OBB path equal to the equivalent rotated local AABB path', () => {
    const yaw = 0.734;
    const centerX = 2.4;
    const centerZ = -1.6;
    const halfExtX = 1.35;
    const halfExtZ = 0.82;
    const obb: SpatialAABB = {
      id: 'obb_box',
      minX: centerX - halfExtX,
      minY: -0.5,
      minZ: centerZ - halfExtZ,
      maxX: centerX + halfExtX,
      maxY: 1.5,
      maxZ: centerZ + halfExtZ,
      layer: COLLISION_LAYER.VEHICLE,
      yaw,
      centerX,
      centerZ,
      halfExtX,
      halfExtZ,
    };

    const localBox = makeBox(-halfExtX, obb.minY, -halfExtZ, halfExtX, obb.maxY, halfExtZ);

    const rng = makeLcg(0x0bb0bb);
    let compared = 0;

    for (let i = 0; i < 400; i++) {
      const ox = (rng() - 0.5) * 14;
      const oy = (rng() - 0.5) * 6;
      const oz = (rng() - 0.5) * 14;
      let dx: number;
      let dy: number;
      let dz: number;
      if (rng() < 0.75) {
        const aimed = aimAtBox(rng, ox, oy, oz, centerX, (obb.minY + obb.maxY) * 0.5, centerZ, halfExtX, (obb.maxY - obb.minY) * 0.5, halfExtZ);
        dx = aimed[0];
        dy = aimed[1];
        dz = aimed[2];
      } else {
        dx = rng() * 2 - 1;
        dy = rng() * 2 - 1;
        dz = rng() * 2 - 1;
        const len = Math.hypot(dx, dy, dz);
        dx /= len;
        dy /= len;
        dz /= len;
      }
      const maxDist = 0.5 + rng() * 20;

      const cos = Math.cos(-yaw);
      const sin = Math.sin(-yaw);
      const relX = ox - centerX;
      const relZ = oz - centerZ;
      const lox = relX * cos - relZ * sin;
      const loz = relX * sin + relZ * cos;
      const ldx = dx * cos - dz * sin;
      const ldz = dx * sin + dz * cos;

      const obbHit = system.intersectRayBox(ox, oy, oz, dx, dy, dz, maxDist, obb, 0, hit);
      const obbDistance = hit.distance;
      const obbNormalX = hit.normalX;
      const obbNormalZ = hit.normalZ;

      const localHit = system.intersectRayBox(lox, oy, loz, ldx, dy, ldz, maxDist, localBox, 0, hit);

      expect(obbHit).toBe(localHit);
      if (!localHit) continue;

      expect(obbDistance).toBeCloseTo(hit.distance, 12);
      const wCos = Math.cos(yaw);
      const wSin = Math.sin(yaw);
      const expectedNx = hit.normalX * wCos - hit.normalZ * wSin;
      const expectedNz = hit.normalX * wSin + hit.normalZ * wCos;
      expect(obbNormalX).toBeCloseTo(expectedNx, 12);
      expect(obbNormalZ).toBeCloseTo(expectedNz, 12);
      compared++;
    }

    expect(compared).toBeGreaterThan(20);
  });
});
