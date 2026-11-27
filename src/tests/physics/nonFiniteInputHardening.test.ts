import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import {
  intersectLocalSlabs,
  intersectRayBox,
  intersectRayBoxSlabs,
  intersectRaySphere,
  RAY_BOX_PARALLEL_EPSILON_STRICT,
  type LocalSlabHit,
  type RayBoxSlabHit,
} from '@/src/physics/broadphase/rayMath';
import { COLLISION_LAYER, SpatialHash } from '@/src/physics/SpatialHash';
import { CollisionSystem, type RaycastHitResult } from '@/src/physics/solvers/CollisionSystem';
import { SettingsBundleSchema } from '@/src/schemas/settings.schema';
import { createDestructibleCollider, DestructionSystem } from '@/src/world/DestructionSystem';

const NAN = Number.NaN;
const INF = Number.POSITIVE_INFINITY;

function slabHit(): RayBoxSlabHit {
  return { distance: 0, normalX: 0, normalY: 0, normalZ: 0 };
}

function localHit(): LocalSlabHit {
  return { distance: 0, axis: -1, sign: 1 };
}

function raycastResult(): RaycastHitResult {
  return {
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
}

/** Box candidate the cast passes straight through when the ray is finite. */
const UNIT_BOX_MIN = { x: -1, y: -1, z: -1 };
const UNIT_BOX_MAX = { x: 1, y: 1, z: 1 };

describe('PHY-02 non-finite ray inputs resolve to a defined miss', () => {
  it('rejects a NaN direction instead of reporting a phantom distance-0 hit', () => {
    const out = slabHit();
    const hit = intersectRayBoxSlabs(
      0,
      0,
      -5,
      NAN,
      0,
      1,
      10,
      -1,
      -1,
      -1,
      1,
      1,
      1,
      RAY_BOX_PARALLEL_EPSILON_STRICT,
      out
    );
    expect(hit).toBe(false);
    expect(out.distance).toBe(0);
  });

  it('rejects a NaN origin and an infinite origin', () => {
    const origin = { x: NAN, y: 0, z: -5 };
    const dir = { x: 0, y: 0, z: 1 };
    expect(intersectRayBox(origin, dir, UNIT_BOX_MIN, UNIT_BOX_MAX, 10)).toBeNull();

    const infiniteOrigin = { x: INF, y: 0, z: -5 };
    expect(intersectRayBox(infiniteOrigin, dir, UNIT_BOX_MIN, UNIT_BOX_MAX, 10)).toBeNull();
  });

  it('rejects a non-finite distance budget instead of allowing an unbounded query', () => {
    const origin = { x: 0, y: 0, z: -5 };
    const dir = { x: 0, y: 0, z: 1 };
    expect(
      intersectRayBox(origin, dir, UNIT_BOX_MIN, UNIT_BOX_MAX, Number.POSITIVE_INFINITY)
    ).toBeNull();
    expect(intersectRayBox(origin, dir, UNIT_BOX_MIN, UNIT_BOX_MAX, NAN)).toBeNull();
  });

  it('still reports the exact entry distance for a finite ray', () => {
    const origin = { x: 0, y: 0, z: -5 };
    const dir = { x: 0, y: 0, z: 1 };
    expect(intersectRayBox(origin, dir, UNIT_BOX_MIN, UNIT_BOX_MAX, 10)).toBeCloseTo(4, 6);
  });

  it('treats non-finite sphere hits as a miss', () => {
    const dir = { x: 0, y: 0, z: 1 };
    expect(intersectRaySphere({ x: NAN, y: 0, z: -5 }, dir, { x: 0, y: 0, z: 0 }, 1, 10)).toBeNull();
    expect(
      intersectRaySphere({ x: 0, y: 0, z: -5 }, { x: 0, y: NAN, z: 1 }, { x: 0, y: 0, z: 0 }, 1, 10)
    ).toBeNull();
  });

  it('rejects non-finite oriented-slab inputs', () => {
    const out = localHit();
    const hit = intersectLocalSlabs(0, 0, NAN, 0, 0, 1, 1, 1, 1, 10, RAY_BOX_PARALLEL_EPSILON_STRICT, out);
    expect(hit).toBe(false);
  });
});

describe('PHY-02 swept cast rejects non-finite budgets before the terrain march', () => {
  it('does not march the terrain heightfield unbounded for an infinite maxDist', () => {
    const hash = new SpatialHash();
    const collision = new CollisionSystem();
    const out = raycastResult();
    let samples = 0;
    const terrainHeight = (): number => {
      samples++;
      if (samples > 512) throw new Error('terrain march ran unbounded');
      return 0;
    };

    const hit = collision.sweptCast(
      hash,
      0,
      10,
      0,
      0,
      -1,
      0,
      Number.POSITIVE_INFINITY,
      0,
      COLLISION_LAYER.WORLD,
      out,
      null,
      undefined,
      terrainHeight
    );

    expect(hit).toBe(false);
    expect(out.hit).toBe(false);
    expect(out.collider).toBeNull();
    expect(samples).toBeLessThanOrEqual(512);
  });

  it('reports a miss for a NaN origin without posting a phantom contact', () => {
    const hash = new SpatialHash();
    const collision = new CollisionSystem();
    const out = raycastResult();

    const hit = collision.sweptCast(
      hash,
      NAN,
      1,
      0,
      0,
      -1,
      0,
      4,
      0,
      COLLISION_LAYER.WORLD,
      out,
      null,
      undefined,
      () => 0
    );

    expect(hit).toBe(false);
    expect(out.hit).toBe(false);
  });
});

describe('PHY-02 non-finite damage leaves destructibles destructible', () => {
  function buildDestructible(): DestructionSystem {
    const resourceManager = new ResourceManager();
    const vfx = new VFXPool(new THREE.Scene(), resourceManager);
    const audio = new AudioManager(resourceManager, SettingsBundleSchema.parse({}).audio);
    const destruction = new DestructionSystem(new CollisionWorld().physicsWorld, vfx, audio);
    destruction.register({
      id: 'hardening_crate',
      kind: 'wooden_crate',
      isObjectiveTarget: false,
      position: new THREE.Vector3(0, 0, 0),
      health: 60,
      maxHealth: 60,
      state: 'INTACT',
      blastRadius: 0,
      blastDamage: 0,
      meshGroup: new THREE.Group(),
      collider: createDestructibleCollider('hardening_crate', 0, 0, 0, 1, 1, 1),
    });
    return destruction;
  }

  it('ignores NaN/Infinity damage and keeps the crate damageable afterwards', () => {
    const destruction = buildDestructible();

    expect(destruction.applyDamage('hardening_crate', NAN)).toBe(false);
    expect(destruction.applyDamage('hardening_crate', Number.POSITIVE_INFINITY)).toBe(false);
    expect(destruction.applyDamage('hardening_crate', Number.NEGATIVE_INFINITY)).toBe(false);

    const afterGuardedHits = destruction.getById('hardening_crate');
    expect(afterGuardedHits?.health).toBe(60);
    expect(afterGuardedHits?.state).toBe('INTACT');

    expect(destruction.applyDamage('hardening_crate', 60)).toBe(true);
    const destroyed = destruction.getById('hardening_crate');
    expect(destroyed?.state).toBe('DESTROYED');
  });
});
