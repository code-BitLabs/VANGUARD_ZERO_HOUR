import * as THREE from 'three';
import type { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import type {
  HealthPickupRenderState,
  IHealthPickupPresenter,
} from '@/src/gameplay/contracts/HealthPickupContracts';

/** Centre of the bobbing heart core; the ring stays on the ground. */
const HEART_CORE_BASE_Y = 0.82;
const HEART_CORE_BOB_AMPLITUDE = 0.11;

interface SharedHeartResources {
  lobeGeo: THREE.SphereGeometry;
  coneGeo: THREE.ConeGeometry;
  crossHGeo: THREE.BoxGeometry;
  crossVGeo: THREE.BoxGeometry;
  ringGeo: THREE.RingGeometry;
  heartMat: THREE.MeshStandardMaterial;
  crossMat: THREE.MeshStandardMaterial;
  ringMat: THREE.MeshBasicMaterial;
  /** Registration ids in insertion order, so `dispose` releases exactly what was registered. */
  registeredIds: string[];
}

interface PickupVisual {
  group: THREE.Group;
  heartCore: THREE.Group;
  /** Id of the `object3d` entry that removes the group from the scene on scope unload. */
  resourceId: string;
  /** `sync` generation that last saw this id; stale generations are removed. */
  generation: number;
}

/**
 * Draws field health pickups.
 *
 * Owns everything visual the manager used to own: the shared heart geometries and materials, the
 * heart group per pickup, and their `ResourceManager` registrations (same keys, same scopes). The
 * manager keeps the gameplay state and hands over a per-tick batch of render states; this class only
 * turns state into transforms, so there is no gameplay logic here.
 *
 * Reconciliation is id-based with a generation counter, so a sync allocates nothing while the set of
 * pickups is stable. Shared geometry/material are released when the batch empties: `clear()` on the
 * manager is the mission-transition path, and the body that spawns the next pickup must not reuse
 * geometry that the mission scope already disposed.
 */
export class HealthPickupPresenter implements IHealthPickupPresenter {
  private shared: SharedHeartResources | null = null;
  private readonly visuals = new Map<string, PickupVisual>();
  private generation = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly resourceManager: ResourceManager
  ) {}

  public sync(pickups: readonly HealthPickupRenderState[]): void {
    if (pickups.length === 0) {
      this.releaseAll();
      return;
    }

    const generation = ++this.generation;
    for (let i = 0; i < pickups.length; i++) {
      const state = pickups[i];
      const existing = this.visuals.get(state.id);
      const visual = existing ?? this.createVisual(state, generation);
      visual.generation = generation;
      visual.group.position.set(state.x, state.y, state.z);
      visual.heartCore.position.y =
        HEART_CORE_BASE_Y + Math.sin(state.bobPhase) * HEART_CORE_BOB_AMPLITUDE;
      visual.heartCore.rotation.y = state.spin;
    }
    this.removeStale(generation);
  }

  public dispose(): void {
    this.releaseAll();
  }

  private createVisual(state: HealthPickupRenderState, generation: number): PickupVisual {
    const shared = this.ensureSharedResources(state.resourceScope);

    const group = new THREE.Group();
    const heartCore = new THREE.Group();
    heartCore.name = 'health_pickup_heart_core';

    const leftLobe = new THREE.Mesh(shared.lobeGeo, shared.heartMat);
    leftLobe.position.set(-0.14, 0.14, 0);
    const rightLobe = new THREE.Mesh(shared.lobeGeo, shared.heartMat);
    rightLobe.position.set(0.14, 0.14, 0);

    const lowerTip = new THREE.Mesh(shared.coneGeo, shared.heartMat);
    lowerTip.rotation.x = Math.PI;
    lowerTip.position.set(0, -0.11, 0);

    const crossH = new THREE.Mesh(shared.crossHGeo, shared.crossMat);
    crossH.position.set(0, 0.05, 0);
    const crossV = new THREE.Mesh(shared.crossVGeo, shared.crossMat);
    crossV.position.set(0, 0.05, 0);

    heartCore.add(leftLobe, rightLobe, lowerTip, crossH, crossV);
    heartCore.position.y = 0.85;

    const baseRing = new THREE.Mesh(shared.ringGeo, shared.ringMat);
    baseRing.position.y = 0.05;

    group.add(heartCore, baseRing);
    this.scene.add(group);

    const resourceId = this.resourceManager.register('object3d', state.resourceScope, () => {
      this.scene.remove(group);
    });

    const visual: PickupVisual = { group, heartCore, resourceId, generation };
    this.visuals.set(state.id, visual);
    return visual;
  }

  private removeStale(generation: number): void {
    for (const [id, visual] of this.visuals) {
      if (visual.generation === generation) continue;
      this.releaseVisual(visual);
      this.visuals.delete(id);
    }
  }

  private releaseVisual(visual: PickupVisual): void {
    this.scene.remove(visual.group);
    this.resourceManager.release(visual.resourceId);
  }

  private releaseAll(): void {
    for (const visual of this.visuals.values()) {
      this.releaseVisual(visual);
    }
    this.visuals.clear();

    const shared = this.shared;
    if (!shared) return;
    for (const id of shared.registeredIds) {
      this.resourceManager.release(id);
    }
    this.shared = null;
  }

  private ensureSharedResources(scope: ResourceScope): SharedHeartResources {
    if (this.shared) return this.shared;

    const lobeGeo = new THREE.SphereGeometry(0.22, 12, 10);
    const coneGeo = new THREE.ConeGeometry(0.31, 0.44, 12);
    const crossHGeo = new THREE.BoxGeometry(0.24, 0.07, 0.28);
    const crossVGeo = new THREE.BoxGeometry(0.07, 0.24, 0.28);
    const ringGeo = new THREE.RingGeometry(0.42, 0.56, 20);
    ringGeo.rotateX(-Math.PI / 2);

    const heartMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.65,
      roughness: 0.28,
      metalness: 0.18,
    });
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfef2f2,
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.1,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf87171,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.68,
    });

    // Legacy registration keys: `ResourceManager.disposeAll()` and mission-scope unloads release
    // pickups through these exact ids.
    const registeredIds = [
      this.resourceManager.registerGeometry(lobeGeo, scope, 'health_pickup_lobe_geo'),
      this.resourceManager.registerGeometry(coneGeo, scope, 'health_pickup_cone_geo'),
      this.resourceManager.registerGeometry(crossHGeo, scope, 'health_pickup_cross_h_geo'),
      this.resourceManager.registerGeometry(crossVGeo, scope, 'health_pickup_cross_v_geo'),
      this.resourceManager.registerGeometry(ringGeo, scope, 'health_pickup_ring_geo'),
      this.resourceManager.registerMaterial(heartMat, scope, 'health_pickup_heart_mat'),
      this.resourceManager.registerMaterial(crossMat, scope, 'health_pickup_cross_mat'),
      this.resourceManager.registerMaterial(ringMat, scope, 'health_pickup_ring_mat'),
    ];

    this.shared = {
      lobeGeo,
      coneGeo,
      crossHGeo,
      crossVGeo,
      ringGeo,
      heartMat,
      crossMat,
      ringMat,
      registeredIds,
    };
    return this.shared;
  }
}
