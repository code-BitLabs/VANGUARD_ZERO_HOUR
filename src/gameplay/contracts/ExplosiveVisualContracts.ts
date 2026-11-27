import type { ResourceScope } from '@/src/core/ResourceManager';

/**
 * Surface direction the C4 was planted against. Gameplay computes it from the placement sweep; the
 * presenter only uses it to orient the mesh, so it crosses the boundary as plain numbers.
 */
export interface ExplosiveSurfaceNormal {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Rendering boundary for explosive ordnance presentation: the C4 placement wireframe, planted
 * charges, their status LED, the airstrike ground rings, and the detonation effects for a placed
 * C4 charge and the strategic nuke.
 *
 * Implementations own every mesh, geometry, material, scene membership and `ResourceManager`
 * registration. `ExplosiveManager` owns placement validity, fuses, detonation, chain reactions and
 * every damage number; it pushes state across this boundary and never builds render objects.
 *
 * Every method is optional-safe at the call site: the manager works with no presenter attached (the
 * headless path used by tests and by server-side simulation), so implementations may assume they are
 * only called while attached.
 */
export interface IExplosiveVisualPresenter {
  /** Shows the placement wireframe at `x,y,z` oriented to `normal`. Gameplay already offset the point. */
  showPreview(
    x: number,
    y: number,
    z: number,
    normal: ExplosiveSurfaceNormal
  ): void;
  /** Hides the placement wireframe without touching its last transform. */
  hidePreview(): void;

  /**
   * Adds the body/LED visual for a charge that has just been planted. `scope` is the lifecycle scope
   * the charge was planted into, or `null` when the plant happened outside a mission scope.
   */
  addPlantedC4(
    id: string,
    x: number,
    y: number,
    z: number,
    normal: ExplosiveSurfaceNormal,
    scope: ResourceScope | null
  ): void;
  /**
   * Moves/reorients a planted charge. `yaw` is the host vehicle's yaw, or 0 for a world surface;
   * the charge keeps its original surface orientation as the base.
   */
  syncPlantedC4Transform(id: string, x: number, y: number, z: number, yaw: number): void;
  /** Drives the blinking status LED; the beep cadence itself stays in the manager. */
  setPlantedC4LedVisible(id: string, visible: boolean): void;
  /** Removes one planted charge (detonation, mission reset). Missing ids are a no-op. */
  removePlantedC4(id: string): void;

  /** Adds a ground ring that marks an incoming airstrike at `x,y,z`. */
  addStrikeMarker(id: string, x: number, y: number, z: number, scope: ResourceScope | null): void;
  /** Applies the ring pulse for the marker's remaining lifetime, in seconds. */
  pulseStrikeMarker(id: string, remainingSec: number): void;
  /** Removes one airstrike ring. Missing ids are a no-op. */
  removeStrikeMarker(id: string): void;

  /**
   * Plays the one-shot detonation presentation for a strategic nuclear blast at `x,y,z`: the fireball,
   * shockwave, stem and fallout ring, plus the detonation audio cue. `falloutRadiusMeters` is the
   * hazard radius gameplay left behind, so the ring matches the zone the blast actually created.
   * `reducedMotion` is the same settings flag the rest of the presentation honours.
   */
  spawnStrategicNukeBlast(
    x: number,
    y: number,
    z: number,
    falloutRadiusMeters: number,
    reducedMotion: boolean
  ): void;

  /**
   * Plays the one-shot detonation presentation for a placed C4 charge at `x,y,z`: the blast effect
   * at the charge's fixed visual scale plus its spatial audio cue. The cue's distance/volume are
   * presentation constants owned by the implementation, not gameplay values.
   */
  spawnChargeDetonation(x: number, y: number, z: number): void;

  /** Releases every resource this presenter registered and removes any visual still in the scene. */
  dispose(): void;
}
