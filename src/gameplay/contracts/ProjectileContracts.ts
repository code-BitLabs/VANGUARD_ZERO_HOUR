/**
 * Visual archetype of an airborne projectile. Gameplay decides *what* is in the air; the presenter
 * decides which body and skin represent it. Every kind is listed here, and the presenter maps the
 * whole union, so a released visual can never fall back to a previous kind.
 */
export type ProjectileKind =
  | 'rocket'
  | 'guided_missile'
  | 'grenade_shell'
  | 'hand_grenade'
  | 'enemy_rocket'
  | 'enemy_grenade'
  | 'standard_aerial_bomb'
  | 'heavy_explosive_bomb'
  | 'precision_guided_bomb'
  | 'cluster_munition_bomb'
  | 'cluster_submunition'
  | 'strategic_nuclear_weapon';

/**
 * Fixed number of airborne projectiles the simulation tracks.
 *
 * The presenter mirrors this with one visual slot per projectile slot, so a slot handed back by the
 * simulation is always available for reuse. Keeping the number here stops the two capacities from
 * drifting apart and silently forcing a mesh allocation mid-flight.
 */
export const PROJECTILE_POOL_CAPACITY = 72;

/**
 * Rendering boundary for airborne projectiles.
 *
 * Implementations own the meshes, geometries, materials, scene membership and resource
 * registrations. Gameplay owns flight, homing, collision, detonation and pooling; it never touches
 * a render object.
 */
export interface IProjectileVisualPresenter {
  /** Binds a visual slot to `id` and draws it with the archetype for `kind`. */
  create(id: string, kind: ProjectileKind): void;
  /**
   * Positions the visual for `id`. The quaternion is absolute, not incremental, so a caller can skip
   * updates and still leave the visual in a consistent pose. Unknown ids are ignored.
   */
  updatePose(
    id: string,
    x: number,
    y: number,
    z: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
    visible: boolean
  ): void;
  /** Hides the visual for `id` and returns its slot to the pool. Unknown ids are ignored. */
  release(id: string): void;
  /** Hides every visual and releases the shared GPU resources. Idempotent. */
  dispose(): void;
}
