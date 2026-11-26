export type OcclusionSweep = (
  originX: number,
  originY: number,
  originZ: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDistance: number
) => boolean;

const MIN_OCCLUSION_DISTANCE = 2.2;
const OCCLUSION_SKIN = 0.65;
const MIN_SWEEP_DISTANCE = 0.5;

/**
 * Builds the listener→source occlusion probe used by spatial audio.
 *
 * Returns true when solid geometry blocks the segment. Very short listener-source distances skip the
 * sweep because the listener is effectively inside the source and a self-hit would mute it.
 */
export function createSpatialOcclusionProbe(sweep: OcclusionSweep): (
  listenerX: number,
  listenerY: number,
  listenerZ: number,
  sourceX: number,
  sourceY: number,
  sourceZ: number
) => boolean {
  return (listenerX, listenerY, listenerZ, sourceX, sourceY, sourceZ) => {
    const dx = sourceX - listenerX;
    const dy = sourceY - listenerY;
    const dz = sourceZ - listenerZ;
    const distance = Math.hypot(dx, dy, dz);
    if (distance < MIN_OCCLUSION_DISTANCE) return false;
    const inv = 1 / distance;
    return sweep(
      listenerX,
      listenerY,
      listenerZ,
      dx * inv,
      dy * inv,
      dz * inv,
      Math.max(MIN_SWEEP_DISTANCE, distance - OCCLUSION_SKIN)
    );
  };
}
