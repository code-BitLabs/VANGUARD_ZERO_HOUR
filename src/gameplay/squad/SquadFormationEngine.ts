import type { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import { PHYSICS_MASKS } from '@/src/physics/contracts/PhysicsLayers';
import {
  DynamicFormationContext,
  FormationWorldSlot,
  projectFormationSlotsInto,
  selectDynamicFormation,
  SquadFormationType,
} from './SquadFormationSolver';

export interface SquadFormationOperatorView {
  alive: boolean;
  position: { readonly x: number; readonly y: number; readonly z: number };
  suppressionLevel: number;
  isRidingLift: boolean;
}

export interface SquadFormationThreatView {
  x: number;
  z: number;
  isElevated: boolean;
}

export interface SquadFormationInput {
  playerX: number;
  playerY: number;
  playerZ: number;
  playerForwardX: number;
  playerForwardZ: number;
  firingLineIntent: boolean;
  operators: readonly SquadFormationOperatorView[];
  threats: readonly SquadFormationThreatView[];
}

const CORRIDOR_PROBE_DISTANCE = 3.2;

/**
 * Owns friendly squad formation state: corridor probing, adaptive profile selection,
 * and zero-allocation world-space slot projection. Reads only a narrow operator view,
 * never agent runtime state or scene objects.
 */
export class SquadFormationEngine {
  private formation: SquadFormationType = 'WEDGE';
  private readonly slotBuffer: FormationWorldSlot[] = [];
  private readonly formationContext: DynamicFormationContext = {
    corridorWidthMeters: 0,
    onVerticalPortalOrBridge: false,
    nearCargoLiftOrCluster: false,
    isFiringLineIntent: false,
    threatExposure: 0,
    hasDistantOrElevatedThreats: false,
  };
  private readonly corridorRayHit: RayHit = {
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

  reset(initialFormation: SquadFormationType): void {
    this.formation = initialFormation;
    this.slotBuffer.length = 0;
  }

  getActiveFormation(): SquadFormationType {
    return this.formation;
  }

  getWorldSlots(): readonly FormationWorldSlot[] {
    return this.slotBuffer;
  }

  projectSlots(
    anchorX: number,
    anchorY: number,
    anchorZ: number,
    forwardX: number,
    forwardZ: number,
    slotCount: number
  ): readonly FormationWorldSlot[] {
    projectFormationSlotsInto(
      anchorX,
      anchorY,
      anchorZ,
      forwardX,
      forwardZ,
      this.formation,
      slotCount,
      this.slotBuffer
    );
    return this.slotBuffer;
  }

  update(input: SquadFormationInput, collision: CollisionWorld): SquadFormationType {
    const corridorWidth = this.measureCorridorWidth(
      collision,
      input.playerX,
      input.playerY + 1.05,
      input.playerZ,
      input.playerForwardX,
      input.playerForwardZ
    );

    let anyOnElevationChange = false;
    let anyLiftRiding = false;
    let suppressionSum = 0;
    for (let i = 0; i < input.operators.length; i++) {
      const op = input.operators[i];
      suppressionSum += op.suppressionLevel;
      if (!op.alive) continue;
      if (Math.abs(op.position.y - input.playerY) > 0.75) anyOnElevationChange = true;
      if (op.isRidingLift) anyLiftRiding = true;
    }
    const avgSuppression =
      input.operators.length > 0 ? suppressionSum / input.operators.length : 0;

    let hasDistantOrElevatedThreats = false;
    for (let i = 0; i < input.threats.length; i++) {
      const threat = input.threats[i];
      if (
        threat.isElevated ||
        Math.hypot(threat.x - input.playerX, threat.z - input.playerZ) >= 28
      ) {
        hasDistantOrElevatedThreats = true;
        break;
      }
    }

    this.formationContext.corridorWidthMeters = corridorWidth;
    this.formationContext.onVerticalPortalOrBridge = anyOnElevationChange || corridorWidth < 2.2;
    this.formationContext.nearCargoLiftOrCluster = anyLiftRiding;
    this.formationContext.isFiringLineIntent = input.firingLineIntent;
    this.formationContext.threatExposure = avgSuppression;
    this.formationContext.hasDistantOrElevatedThreats = hasDistantOrElevatedThreats;
    this.formation = selectDynamicFormation(this.formationContext);

    projectFormationSlotsInto(
      input.playerX,
      input.playerY,
      input.playerZ,
      input.playerForwardX,
      input.playerForwardZ,
      this.formation,
      input.operators.length,
      this.slotBuffer
    );

    return this.formation;
  }

  private measureCorridorWidth(
    collision: CollisionWorld,
    x: number,
    y: number,
    z: number,
    fwdX: number,
    fwdZ: number
  ): number {
    const len = Math.hypot(fwdX, fwdZ);
    const fx = len > 1e-4 ? fwdX / len : 0;
    const fz = len > 1e-4 ? fwdZ / len : -1;
    const rx = -fz;
    const rz = fx;

    const hitR = collision.sweptSegmentTest(
      x,
      y,
      z,
      rx,
      0,
      rz,
      CORRIDOR_PROBE_DISTANCE,
      PHYSICS_MASKS.CHARACTER_SOLID,
      this.corridorRayHit
    );
    const distR = hitR ? this.corridorRayHit.distance : CORRIDOR_PROBE_DISTANCE;

    const hitL = collision.sweptSegmentTest(
      x,
      y,
      z,
      -rx,
      0,
      -rz,
      CORRIDOR_PROBE_DISTANCE,
      PHYSICS_MASKS.CHARACTER_SOLID,
      this.corridorRayHit
    );
    const distL = hitL ? this.corridorRayHit.distance : CORRIDOR_PROBE_DISTANCE;

    return distL + distR;
  }
}
