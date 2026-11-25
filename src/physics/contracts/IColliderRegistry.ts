import { SpatialAABB } from '@/src/physics/SpatialHash';

/**
 * Interface Segregation contract for static and kinematic collider registration.
 * Allows systems like DestructionSystem and CargoLiftManager to manipulate colliders
 * without coupling directly to the full concrete PhysicsWorld or duck-typing.
 */
export interface IColliderRegistry {
  registerStaticCollider(collider: SpatialAABB): void;
  updateCollider(collider: SpatialAABB): void;
  removeCollider(colliderOrId: SpatialAABB | string): boolean;
  getStaticCollider(colliderId: string): SpatialAABB | undefined;
}
