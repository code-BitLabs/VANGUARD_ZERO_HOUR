import type * as THREE from 'three';
import type { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import type { OperatorCustomization, SquadRoleId } from '@/src/schemas/campaign.schema';

/**
 * One friendly operator's drawn rig.
 *
 * The squad manager and `SquadVisualRigSync` animate it, but they never construct it: every node
 * here is built by the presentation implementation and handed back. The manager only parents the
 * root, moves transforms and drives the halo material it is given.
 */
export interface FriendlyOperatorRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  head: THREE.Object3D;
  rifle: THREE.Object3D;
  statusHalo: THREE.Mesh;
  statusHaloMat: THREE.MeshBasicMaterial;
  baseHaloColorHex: number;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  muzzleFlash: THREE.Mesh;
}

/** A pooled squad-order marker. Owned and animated by the manager, built by the implementation. */
export interface SquadCommandBeacon {
  root: THREE.Group;
  ring: THREE.Mesh;
  pillar: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  active: boolean;
  ttlSec: number;
}

/**
 * Render-construction port for friendly squad visuals.
 *
 * The manager owns deployment, orders, vitals and the per-tick animation of every node, but meshes,
 * materials, geometries and `ResourceManager` registrations are render objects. This factory builds
 * them inside the mission's `ResourceScope`; the implementation lives in `src/rendering/` and the
 * composition root supplies it.
 */
export interface ISquadVisualFactory {
  /** Squad root transform node that operator rigs and command beacons are parented into. */
  buildSquadRoot(): THREE.Group;
  /** Builds one operator rig from its role and saved customization. */
  buildOperatorRig(role: SquadRoleId, customization: OperatorCustomization): FriendlyOperatorRig;
  /** Builds one hidden command beacon ready for the manager's pool. */
  buildCommandBeacon(): SquadCommandBeacon;
}

/**
 * Creates the mission-scoped factory.
 *
 * A factory per mission scope (rather than one shared instance) keeps every geometry and material
 * registered in the scope that will unload it, exactly as the manager did when it constructed the
 * palette itself.
 */
export type SquadVisualFactoryProvider = (
  resourceManager: ResourceManager,
  scope: ResourceScope
) => ISquadVisualFactory;
