/**
 * Authoritative world-space endpoints for the sniper perception laser.
 *
 * Which hostile owns the beam, whether the player is a valid target, and where solid geometry
 * clips the beam all depend on perception state that lives in the simulation. Gameplay therefore
 * computes the sight; the presentation side only renders it.
 */
export interface PerceptionLaserSight {
  readonly startX: number;
  readonly startY: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endY: number;
  readonly endZ: number;
}

/** Writable form used by the simulation's reusable sight buffer (one per manager, never shared). */
export type MutablePerceptionLaserSight = {
  -readonly [K in keyof PerceptionLaserSight]: PerceptionLaserSight[K];
};

/**
 * Rendering boundary for the sniper perception laser.
 *
 * Implementations own the geometry, material, line object and scene membership. Gameplay owns
 * only the decision of whether the laser is visible and where it points.
 */
export interface IPerceptionLaserPresenter {
  /** Positions the beam on `sight`, or hides it when the sight is `null`. */
  update(sight: PerceptionLaserSight | null): void;
}
