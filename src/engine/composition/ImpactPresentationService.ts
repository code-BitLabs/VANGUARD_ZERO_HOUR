import * as THREE from 'three';
import type { CollisionWorld, RayHit } from '@/src/physics/CollisionWorld';
import { SOLID_OBSTRUCTION_MASK } from '@/src/gameplay/combat/BallisticSolver';
import type { VFXPool } from '@/src/effects/VFXPool';
import type { BattlefieldVfxSystem } from '@/src/effects/BattlefieldVfxSystem';
import type { BuiltWorldData } from '@/src/world/MapBuilderAsync';
import type { WorldChunkManager } from '@/src/world/WorldChunkManager';
import type { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import {
  classifyImpactMaterialFromObject,
  type ImpactSurfaceMaterial,
  type SurfaceDecalManager,
} from '@/src/effects/SurfaceDecalManager';

export interface ImpactPresentationDeps {
  collisionWorld: CollisionWorld;
  chunkManager: WorldChunkManager;
  battlefieldVfx: BattlefieldVfxSystem;
  surfaceDecals: SurfaceDecalManager;
  vfx: VFXPool;
  enemies: EnemyManager;
  getWorldData: () => BuiltWorldData | null;
}

export class ImpactPresentationService {
  private readonly raycaster = new THREE.Raycaster();
  private readonly queryRoots: THREE.Object3D[] = [];
  private readonly explosionPos = new THREE.Vector3();
  private readonly downOrigin = new THREE.Vector3();
  private readonly downDir = new THREE.Vector3(0, -1, 0);
  private readonly upVec = new THREE.Vector3(0, 1, 0);
  private readonly downHit: RayHit = {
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

  constructor(private readonly deps: ImpactPresentationDeps) {}

  findDecalTargetMesh(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    near: number,
    far: number,
    colliderId?: string | null,
    hitPoint?: THREE.Vector3
  ): THREE.Mesh | null {
    const worldData = this.deps.getWorldData();
    if (worldData) {
      if (colliderId) {
        const directMesh = worldData.colliderMeshes?.get(colliderId);
        if (directMesh && directMesh.visible) return directMesh;
      } else if (hitPoint) {
        if (
          worldData.roadMesh &&
          Math.abs(hitPoint.x) <= 9.2 &&
          Math.abs(hitPoint.y - 0.025) <= 0.15
        ) {
          return worldData.roadMesh;
        }
        const terrainY = this.deps.collisionWorld.getGroundHeightAt(hitPoint.x, hitPoint.z);
        if (worldData.groundMesh && Math.abs(hitPoint.y - terrainY) <= 0.35) {
          return worldData.groundMesh;
        }
      }
    }

    const sampleX = hitPoint ? hitPoint.x : origin.x + direction.x * ((near + far) * 0.5);
    const sampleZ = hitPoint ? hitPoint.z : origin.z + direction.z * ((near + far) * 0.5);
    this.queryRoots.length = 0;
    this.deps.chunkManager.getChunksAround(sampleX, sampleZ, 16, this.queryRoots);
    if (worldData?.groundMesh) {
      this.queryRoots.push(worldData.groundMesh);
    }
    if (this.queryRoots.length === 0) return null;

    this.raycaster.set(origin, direction);
    this.raycaster.near = near;
    this.raycaster.far = far;
    const hits = this.raycaster.intersectObjects(this.queryRoots, true);
    this.queryRoots.length = 0;
    for (let i = 0; i < hits.length; i++) {
      const obj = hits[i].object;
      if (
        obj instanceof THREE.Mesh &&
        !(obj instanceof THREE.InstancedMesh) &&
        !obj.userData?.isDecal &&
        obj.geometry?.attributes?.position
      ) {
        return obj;
      }
    }
    return null;
  }

  emitWorldImpact(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    point: THREE.Vector3,
    normal: THREE.Vector3,
    distance: number,
    colliderId?: string | null
  ): void {
    const hitMesh = this.findDecalTargetMesh(
      origin,
      direction,
      Math.max(0.05, distance - 2.0),
      distance + 1.5,
      colliderId,
      point
    );
    let surface: ImpactSurfaceMaterial = hitMesh
      ? classifyImpactMaterialFromObject(hitMesh)
      : 'concrete';
    if (!hitMesh && colliderId) {
      const idLow = colliderId.toLowerCase();
      if (/metal|steel|barrel|tank|apc|pipe|radar|crate|beam/.test(idLow)) surface = 'metal';
      else if (/wood|plank|tree|bridge|cache/.test(idLow)) surface = 'wood';
      else if (/glass|window/.test(idLow)) surface = 'glass';
    }
    this.deps.battlefieldVfx.emitSurfaceImpact(surface, point, normal);
    if (hitMesh) {
      this.deps.surfaceDecals.spawnImpactDecal({
        targetMesh: hitMesh,
        point,
        normal,
        surface,
        destructibleId: colliderId ?? null,
      });
    }
    this.deps.enemies.notifyBulletImpactSound(point, surface === 'metal' ? 14 : 9);
  }

  emitEnemyImpact(point: THREE.Vector3, hitKind: string): void {
    if (hitKind === 'armor_deflect' || hitKind === 'armor_break') {
      this.deps.battlefieldVfx.emitSurfaceImpact('metal', point, this.upVec);
      return;
    }
    this.deps.vfx.spawnImpact(point.x, point.y, point.z, 'blood');
  }

  emitExplosionVfx(x: number, y: number, z: number, radius: number): void {
    const scale = Math.max(0.65, Math.min(2.2, radius / 6.0));
    this.explosionPos.set(x, y, z);
    this.deps.battlefieldVfx.emitEffect('explosion_debris', this.explosionPos, this.upVec, scale);
    this.deps.battlefieldVfx.emitEffect('smoke_plumes', this.explosionPos, this.upVec, scale);
    this.downOrigin.set(x, y + 1.6, z);
    const groundY = this.deps.collisionWorld.getGroundHeightAt(x, z);
    const onGround = Math.abs(y - groundY) <= 0.35;
    let hitColliderId: string | null = null;
    if (!onGround) {
      const hitDown = this.deps.collisionWorld.sweptSegmentTest(
        this.downOrigin.x,
        this.downOrigin.y,
        this.downOrigin.z,
        0,
        -1,
        0,
        Math.max(4.5, radius),
        SOLID_OBSTRUCTION_MASK,
        this.downHit
      );
      if (hitDown && this.downHit.hit) {
        hitColliderId = this.downHit.collider?.id ?? null;
      }
    }
    const worldData = this.deps.getWorldData();
    const groundMesh = onGround
      ? (worldData?.groundMesh ?? null)
      : this.findDecalTargetMesh(
          this.downOrigin,
          this.downDir,
          0.05,
          Math.max(4.5, radius),
          hitColliderId,
          this.explosionPos
        );
    if (groundMesh) {
      this.explosionPos.set(x, Number.isFinite(groundY) ? groundY + 0.02 : y, z);
      const destructibleId =
        typeof groundMesh.userData?.destructibleId === 'string'
          ? groundMesh.userData.destructibleId
          : hitColliderId;
      this.deps.surfaceDecals.spawnImpactDecal({
        targetMesh: groundMesh,
        point: this.explosionPos,
        normal: this.upVec,
        isExplosion: true,
        radiusScale: scale,
        destructibleId,
      });
    }
  }
}
