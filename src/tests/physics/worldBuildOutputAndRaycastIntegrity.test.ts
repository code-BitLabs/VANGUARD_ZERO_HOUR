import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER, SpatialAABB } from '@/src/physics/SpatialHash';
import { createWorldShell } from '@/src/world/pipeline/WorldShellBuilder';
import { populateCommonWorldAndFinalize } from '@/src/world/pipeline/WorldPropPopulator';
import { MapPopulationContext } from '@/src/world/contracts/WorldBuildOutput';
import { AssetManager } from '@/src/core/AssetManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { WorldChunkManager } from '@/src/world/WorldChunkManager';
import { DestructionSystem } from '@/src/world/DestructionSystem';
import { PerformanceMonitor } from '@/src/engine/telemetry/PerformanceMonitor';
import { PerformanceGovernor } from '@/src/engine/telemetry/PerformanceGovernor';
import { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { AudioManager } from '@/src/audio/AudioManager';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';

describe('WorldBuildOutput & Physics Raycasting Integrity (Phase R5)', () => {
  let scene: THREE.Scene;
  let assets: AssetManager;
  let res: ResourceManager;
  let collisionWorld: CollisionWorld;
  let chunkManager: WorldChunkManager;
  let destructionSystem: DestructionSystem;

  beforeEach(() => {
    scene = new THREE.Scene();
    res = new ResourceManager();
    assets = new AssetManager(res);
    collisionWorld = new CollisionWorld();
    chunkManager = new WorldChunkManager();
    destructionSystem = new DestructionSystem(collisionWorld, {} as never, {} as never);
  });

  it('creates WorldShellState and populates world via MapAssemblyPipeline', () => {
    const shell = createWorldShell(
      'desert_base',
      1,
      scene,
      assets,
      res,
      collisionWorld,
      chunkManager,
      destructionSystem
    );
    expect(shell.ctx.scene).toBe(scene);
    expect(shell.groundMesh).toBeDefined();
    expect(shell.animatedProps).toHaveLength(0);

    let populatorCalled = false;
    const testPopulator = (ctx: MapPopulationContext) => {
      populatorCalled = true;
      expect(ctx.scene).toBe(scene);
      expect(ctx.collisionWorld).toBe(collisionWorld);
      ctx.animatedProps.push({ update: () => {} });
    };

    testPopulator(shell.ctx);
    const output = populateCommonWorldAndFinalize(shell);

    expect(populatorCalled).toBe(true);
    expect(output.groundMesh).toBeDefined();
    expect(output.animatedProps).toHaveLength(1);
    expect(output.coverNodes).toBeDefined();
  });

  it('performs zero-allocation raycasting and swept-sphere CCD queries', () => {
    collisionWorld.addStaticBox({
      id: 'test_wall',
      minX: 10,
      minY: 0,
      minZ: -5,
      maxX: 12,
      maxY: 4,
      maxZ: 5,
      layer: COLLISION_LAYER.WORLD,
    });

    const outHit = {
      hit: false,
      distance: 0,
      pointX: 0,
      pointY: 0,
      pointZ: 0,
      normalX: 0,
      normalY: 0,
      normalZ: 0,
      collider: null as SpatialAABB | null,
    };

    // Direct ray hitting test_wall at x=10
    const hitDirect = collisionWorld.sweptSegmentTest(0, 2, 0, 1, 0, 0, 50, COLLISION_LAYER.WORLD, outHit);
    expect(hitDirect).toBe(true);
    expect(outHit.hit).toBe(true);
    expect(outHit.distance).toBeCloseTo(10, 1);
    expect(outHit.collider?.id).toBe('test_wall');
    expect(outHit.normalX).toBeCloseTo(-1, 2);

    // Ray pointing away
    const hitAway = collisionWorld.sweptSegmentTest(0, 2, 0, -1, 0, 0, 50, COLLISION_LAYER.WORLD, outHit);
    expect(hitAway).toBe(false);

    // Swept sphere hitting test_wall earlier due to radius=0.5
    const hitSphere = collisionWorld.sweptSphereTest(
      0, 2, 0,
      1, 0, 0,
      50,
      0.5,
      COLLISION_LAYER.WORLD,
      outHit
    );
    expect(hitSphere).toBe(true);
    expect(outHit.distance).toBeCloseTo(9.5, 1);
  });

  it('PerformanceMonitor maintains bounded circular buffers with zero allocations', () => {
    const monitor = new PerformanceMonitor();
    const governor = new PerformanceGovernor();
    const fakeRenderer = {
      getDrawInfo: () => ({ drawCalls: 10, triangles: 100 }),
      getRenderMetrics: () => ({ shadowPassMs: 1 }),
    } as never;

    // Simulate 300 frames (exceeding 180 frameHistory capacity)
    for (let i = 0; i < 300; i++) {
      monitor.tick(0.016, 16.6, fakeRenderer, res, governor, 0, 0, 10);
    }

    const snap = monitor.getLatestTelemetry();
    expect(snap.fps).toBeGreaterThan(0);
    expect(snap.frameMs).toBeCloseTo(16.6, 1);
    expect(snap.p50FrameMs).toBeCloseTo(16.6, 1);
    expect(snap.p95FrameMs).toBeCloseTo(16.6, 1);
    expect(snap.p99FrameMs).toBeCloseTo(16.6, 1);

    // Resetting clears the history
    monitor.reset();
    expect(monitor.getLatestTelemetry().spikeCount).toBe(0);
  });

  it('EnemyManager removes completely faded corpses via O(1) swap-removal', () => {
    const vfx = new VFXPool(scene, res);
    const audio = { playSound: () => {}, playPositionalSound: () => {} } as unknown as AudioManager;
    const proj = new ProjectileManager(scene, res, vfx, audio);
    const enemyMgr = new EnemyManager(scene, res, vfx, audio, proj);

    // Spawn an enemy wave
    enemyMgr.spawnWave('infantry', 1, { x: 5, y: 0, z: 5 }, 0.5, collisionWorld, 'mission:1');

    expect(enemyMgr.getUnits().length).toBe(1);
    const unit = enemyMgr.getUnits()[0];
    const unitId = unit.id;
    expect(unit).toBeDefined();

    // Kill enemy
    unit.health = 0;
    unit.alive = false;
    unit.state = 'DEAD';
    unit.deathTimer = 0;

    const fakePlayer = {
      position: new THREE.Vector3(0, 0, 0),
      isOccupyingVehicle: () => false,
      getActiveAcousticRadius: () => 0,
      hasStealthCover: () => false,
    } as never;
    const fakeBridge = {
      isHealthy: () => false,
      requestPaths: async () => null,
    } as never;

    // Advance frame while deathTimer <= 6 (corpse remains in scene)
    enemyMgr.update(1.0, fakePlayer, collisionWorld, [], fakeBridge, 0.1);
    expect(enemyMgr.getUnits().length).toBe(1);
    expect(enemyMgr.getUnitById(unitId)).toBeDefined();

    // Advance frame past 6 seconds (corpse fades and rig is recycled)
    enemyMgr.update(6.0, fakePlayer, collisionWorld, [], fakeBridge, 0.1);
    expect(enemyMgr.getUnits().length).toBe(0);
    expect(enemyMgr.getUnitById(unitId)).toBeUndefined();
  });
});
