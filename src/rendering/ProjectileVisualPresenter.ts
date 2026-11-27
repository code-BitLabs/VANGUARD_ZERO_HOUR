import * as THREE from 'three';
import type { ResourceManager } from '@/src/core/ResourceManager';
import {
  PROJECTILE_POOL_CAPACITY,
  type IProjectileVisualPresenter,
  type ProjectileKind,
} from '@/src/gameplay/contracts/ProjectileContracts';

/** A body/skin pair a projectile kind is drawn with. */
interface ProjectileVisualSpec {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material;
}

interface VisualSlot {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  /** Projectile id currently drawn by this slot, or `null` while the slot is free. */
  boundId: string | null;
}

/**
 * Draws airborne projectiles.
 *
 * Owns everything visual that `ProjectileManager` used to own: the `projectile_pool_root` group, the
 * four shared bodies and skins, the mesh per projectile slot, and their `ResourceManager`
 * registrations (same keys, same `shared` scope). The manager keeps flight, homing, collision,
 * detonation and pooling, and calls the four methods below.
 *
 * Slots are handed out round-robin from a fixed pool of `PROJECTILE_POOL_CAPACITY` meshes, so
 * acquiring a projectile never allocates a mesh. Binding is total over `ProjectileKind`: `create`
 * always writes both geometry and material, which is why a recycled slot cannot keep showing the
 * previous kind. A released slot is hidden and unbound; its geometry is left alone because the next
 * `create` owns the assignment and the shared geometries outlive every projectile.
 */
export class ProjectileVisualPresenter implements IProjectileVisualPresenter {
  private readonly root = new THREE.Group();
  private readonly slots: VisualSlot[] = [];
  private readonly byId = new Map<string, VisualSlot>();
  private readonly specs: Record<ProjectileKind, ProjectileVisualSpec>;
  private readonly registeredIds: string[];
  private cursor = 0;
  private disposed = false;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly resourceManager: ResourceManager
  ) {
    this.root.name = 'projectile_pool_root';

    const rocketGeo = new THREE.CylinderGeometry(0.08, 0.1, 0.72, 8);
    rocketGeo.rotateX(Math.PI / 2);
    const grenadeGeo = new THREE.SphereGeometry(0.14, 8, 8);
    const bombGeo = new THREE.CylinderGeometry(0.24, 0.34, 1.45, 10);
    bombGeo.rotateX(Math.PI / 2);
    const nukeGeo = new THREE.CylinderGeometry(0.45, 0.62, 2.6, 12);
    nukeGeo.rotateX(Math.PI / 2);

    const rocketMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.7,
      metalness: 0.5,
      roughness: 0.35,
    });
    const grenadeMat = new THREE.MeshStandardMaterial({
      color: 0x365314,
      emissive: 0xef4444,
      emissiveIntensity: 0.45,
      roughness: 0.5,
    });
    const bombMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.35,
      metalness: 0.75,
      roughness: 0.3,
    });
    const nukeMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf97316,
      emissiveIntensity: 0.95,
      metalness: 0.85,
      roughness: 0.2,
    });

    // Legacy registration keys: `ProjectileManager` registered these exact ids in the `shared`
    // scope, and engine teardown releases them through the same ids.
    this.registeredIds = [
      this.resourceManager.registerGeometry(rocketGeo, 'shared', 'proj_rocket_geo'),
      this.resourceManager.registerGeometry(grenadeGeo, 'shared', 'proj_grenade_geo'),
      this.resourceManager.registerGeometry(bombGeo, 'shared', 'proj_bomb_geo'),
      this.resourceManager.registerGeometry(nukeGeo, 'shared', 'proj_nuke_geo'),
      this.resourceManager.registerMaterial(rocketMat, 'shared', 'proj_rocket_mat'),
      this.resourceManager.registerMaterial(grenadeMat, 'shared', 'proj_grenade_mat'),
      this.resourceManager.registerMaterial(bombMat, 'shared', 'proj_bomb_mat'),
      this.resourceManager.registerMaterial(nukeMat, 'shared', 'proj_nuke_mat'),
    ];

    // The conventional-bomb branch used to be `profile.category === 'conventional_bomb'`; the
    // category is a constant of each id, so the same decision is expressed by listing the ids.
    this.specs = {
      rocket: { geometry: rocketGeo, material: rocketMat },
      guided_missile: { geometry: rocketGeo, material: rocketMat },
      enemy_rocket: { geometry: rocketGeo, material: rocketMat },
      hand_grenade: { geometry: grenadeGeo, material: grenadeMat },
      enemy_grenade: { geometry: grenadeGeo, material: grenadeMat },
      grenade_shell: { geometry: grenadeGeo, material: rocketMat },
      cluster_submunition: { geometry: grenadeGeo, material: rocketMat },
      strategic_nuclear_weapon: { geometry: nukeGeo, material: nukeMat },
      standard_aerial_bomb: { geometry: bombGeo, material: bombMat },
      heavy_explosive_bomb: { geometry: bombGeo, material: bombMat },
      precision_guided_bomb: { geometry: bombGeo, material: bombMat },
      cluster_munition_bomb: { geometry: bombGeo, material: bombMat },
    };

    // Every slot exists up front, exactly as the pooled projectile meshes did. The material rotation
    // is the same as before; `create` overwrites it for the kind being launched.
    const initialMaterials = [rocketMat, grenadeMat, bombMat, nukeMat];
    for (let i = 0; i < PROJECTILE_POOL_CAPACITY; i++) {
      const mesh = new THREE.Mesh(rocketGeo, initialMaterials[i % initialMaterials.length]);
      mesh.visible = false;
      this.root.add(mesh);
      this.slots.push({ mesh, boundId: null });
    }

    this.scene.add(this.root);
  }

  public create(id: string, kind: ProjectileKind): void {
    if (this.disposed) return;

    const slot = this.acquireSlot(id);
    const previousId = slot.boundId;
    if (previousId !== null && previousId !== id) {
      // Defensive: the simulation releases before rebinding, but a slot can never point at two
      // projectiles or keep a stale id that a later `release` would act on.
      this.byId.delete(previousId);
    }

    const spec = this.specs[kind];
    slot.mesh.geometry = spec.geometry;
    slot.mesh.material = spec.material;
    slot.mesh.visible = true;
    slot.boundId = id;
    this.byId.set(id, slot);
  }

  public updatePose(
    id: string,
    x: number,
    y: number,
    z: number,
    qx: number,
    qy: number,
    qz: number,
    qw: number,
    visible: boolean
  ): void {
    const slot = this.byId.get(id);
    if (!slot) return;
    slot.mesh.position.set(x, y, z);
    slot.mesh.quaternion.set(qx, qy, qz, qw);
    slot.mesh.visible = visible;
  }

  public release(id: string): void {
    const slot = this.byId.get(id);
    if (!slot) return;
    slot.mesh.visible = false;
    slot.boundId = null;
    this.byId.delete(id);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const slot of this.slots) {
      slot.mesh.visible = false;
      slot.boundId = null;
    }
    this.byId.clear();
    this.root.clear();
    this.scene.remove(this.root);
    for (const id of this.registeredIds) {
      this.resourceManager.release(id);
    }
  }

  /** Number of projectile ids currently drawn. Mirrors `ProjectileManager.getActiveCount()`. */
  public getActiveVisualCount(): number {
    return this.byId.size;
  }

  private acquireSlot(id: string): VisualSlot {
    const existing = this.byId.get(id);
    if (existing) return existing;

    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.slots.length;
    return slot;
  }
}
