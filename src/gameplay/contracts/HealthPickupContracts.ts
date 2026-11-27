import type { ResourceScope } from '@/src/core/ResourceManager';

/**
 * Visual archetype of a field pickup. Gameplay decides *what* a pickup is; the presenter decides how
 * that archetype is built. Only the heart medkit exists today.
 */
export type HealthPickupVisualKind = 'heart';

/**
 * One pickup as the presentation layer needs to draw it.
 *
 * Everything that changes the *rules* (heal amount, collection radius, respawn timing, source) stays
 * in `HealthPickupManager`; this is only the subset a renderer must observe.
 *
 * `resourceScope` travels with the entry because the presenter owns the GPU resources and has to
 * register each group in the same lifecycle scope the pickup was spawned into, exactly as the
 * manager used to.
 */
export interface HealthPickupRenderState {
  readonly id: string;
  readonly kind: HealthPickupVisualKind;
  readonly resourceScope: ResourceScope;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Accumulated bob phase, advanced by the simulation at 2.8 rad/s. */
  readonly bobPhase: number;
  /** Accumulated yaw, advanced by the simulation at 1.65 rad/s. */
  readonly spin: number;
}

/** Writable form used by the manager's reusable per-tick batch; never escapes `sync`. */
export type MutableHealthPickupRenderState = {
  -readonly [K in keyof HealthPickupRenderState]: HealthPickupRenderState[K];
};

/**
 * Rendering boundary for field health pickups.
 *
 * Implementations own the meshes, geometries, materials, scene membership and resource
 * registrations. Gameplay owns spawn eligibility, animation phase and collection.
 */
export interface IHealthPickupPresenter {
  /**
   * Reconciles the drawn pickups with `pickups`: entries are created, updated or removed by id.
   * Called once per simulation step, so implementations must not allocate per call beyond the
   * pickup count.
   */
  sync(pickups: readonly HealthPickupRenderState[]): void;
  /** Releases every geometry, material and scene entry this presenter registered. */
  dispose(): void;
}
