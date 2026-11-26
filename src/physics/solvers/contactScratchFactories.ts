import type { OrientedSlopeHorizontalBlock } from '@/src/physics/OrientedSlope';
import type { CircleBoxContact2D } from './CollisionSystem';

/**
 * Neutral scratch initialisers shared by the character and vehicle contact solvers.
 *
 * Both solvers own their own instance (scratch must never be aliased across solvers), but the
 * initial shape has to stay identical. The reason tag is deliberately `exterior_side`: it is the
 * first value the slope resolver overwrites before any read.
 */
export function createCircleBoxContact2D(): CircleBoxContact2D {
  return {
    overlaps: false,
    penetration: 0,
    normalX: 0,
    normalZ: 0,
    contactX: 0,
    contactZ: 0,
  };
}

export function createOrientedSlopeBlockScratch(): OrientedSlopeHorizontalBlock {
  return {
    blocked: false,
    pushX: 0,
    pushZ: 0,
    normalX: 0,
    normalZ: 0,
    penetration: 0,
    reason: 'exterior_side',
  };
}
