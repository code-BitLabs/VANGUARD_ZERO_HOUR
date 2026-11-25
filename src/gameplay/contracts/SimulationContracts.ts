import type { SpatialAABB, SpatialBroadphasePort } from '@/src/physics/SpatialHash';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';

export type { SpatialBroadphasePort };

/**
 * Authoritative tick-based simulation clock contract.
 */
export interface SimulationClockPort {
  readonly fixedDt: number;
  readonly tickIndex: number;
  readonly elapsedSec: number;
  advanceTick(): void;
  reset(tickIndex?: number): void;
  nextSequenceId(prefix?: string): string;
  captureState(): { tickIndex: number; sequenceCounter: number };
  restoreState(state: { tickIndex: number; sequenceCounter: number }): void;
}

/**
 * Deterministic pseudo-random number stream provider.
 */
export interface SimulationRngStreamProvider {
  next(): number;
  range(min: number, max: number): number;
  nextInt(min: number, max: number): number;
  gaussianApprox(): number;
  getState(): number;
  setState(state: number): void;
  createChildStream(salt: string): SimulationRngStreamProvider;
}

/**
 * Normalized vehicle control input values for driving and turret systems.
 */
export interface VehicleControlInput {
  readonly gas: number;
  readonly brakeReverse: number;
  readonly steer: number;
  readonly handbrake: boolean;
  readonly boost?: boolean;
}

/**
 * Normalized immutable per-tick input state.
 * Captures all player, vehicle, and weapon actions for a discrete simulation step.
 */
export interface PlayerInputFrame {
  readonly tick: number;
  readonly forward: number;
  readonly right: number;
  readonly lookYawDelta: number;
  readonly lookPitchDelta: number;
  readonly actionsHeldMask: number;
  readonly actionsPressedMask: number;
  readonly queuedWeaponSlot?: number | null;
  readonly vehicleControls?: VehicleControlInput;
  readonly wheelDelta?: number;
}

/**
 * Configuration options for initializing SimulationWorld.
 */
export interface SimulationWorldConfig {
  readonly fixedDt?: number;
  readonly seed?: number;
  readonly difficulty?: Difficulty;
  readonly deploymentMode?: DeploymentMode;
}
