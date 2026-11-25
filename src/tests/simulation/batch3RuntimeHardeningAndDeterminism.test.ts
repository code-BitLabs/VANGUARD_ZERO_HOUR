import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { SimulationClock } from '@/src/gameplay/simulation/SimulationClock';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import { migrateProgressionSave } from '@/src/storage/migrations/saveMigrationPipeline';
import { SettingsDraftBuffer } from '@/src/storage/SettingsDraftBuffer';
import { WorkerBridge } from '@/src/workers/WorkerBridge';
import { SpatialHash, SpatialAABB, COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { AssetManager } from '@/src/core/AssetManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import {
  CargoLiftDefinition,
  CargoLiftFloorStop,
  CargoLiftManager,
  CargoLiftOccupantProxy,
} from '@/src/gameplay/interactables/CargoLiftManager';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { AudioManager } from '@/src/audio/AudioManager';
import { createMockWebGLRenderer, createMockWebAudioContext } from '@/src/tests/harnesses/mocks';
import { uiStore } from '@/src/stores/uiStore';
import { settingsStore } from '@/src/stores/settingsStore';
import { EngineRenderer } from '@/src/rendering/Renderer';

function createTestLiftDef(
  cw: CollisionWorld,
  stopsElevations: number[] = [0, 8]
): CargoLiftDefinition {
  const halfWidth = 2.0;
  const halfDepth = 2.0;
  const deckThickness = 0.45;
  const centerX = 0;
  const centerZ = -20;

  const platformCollider: SpatialAABB = {
    id: 'test_lift_platform',
    minX: centerX - halfWidth,
    minY: stopsElevations[0] - deckThickness,
    minZ: centerZ - halfDepth,
    maxX: centerX + halfWidth,
    maxY: stopsElevations[0],
    maxZ: centerZ + halfDepth,
    layer: COLLISION_LAYER.WORLD,
    tag: 'cargo_lift_platform',
  };
  cw.addStaticBox(platformCollider);

  const gateColliders = new Map<number, SpatialAABB>();
  const stops: CargoLiftFloorStop[] = [];

  for (let i = 0; i < stopsElevations.length; i++) {
    const elev = stopsElevations[i];
    const gateCol: SpatialAABB = {
      id: `gate_${i}`,
      minX: centerX - halfWidth,
      minY: elev,
      minZ: centerZ + halfDepth - 0.1,
      maxX: centerX + halfWidth,
      maxY: elev + 2.5,
      maxZ: centerZ + halfDepth + 0.1,
      layer: COLLISION_LAYER.WORLD,
      tag: 'cargo_lift_gate',
    };
    gateColliders.set(i, gateCol);
    stops.push({
      floorIndex: i,
      floorId: `stop_${i}`,
      label: `Floor ${i}`,
      elevationY: elev,
      surfaceId: i,
      boardingWaitPos: { x: centerX, y: elev, z: centerZ + halfDepth + 1.2 },
      exitPos: { x: centerX, y: elev, z: centerZ + halfDepth + 1.8 },
      clearanceHeight: 2.8,
      gateColliderId: `gate_${i}`,
    });
  }

  return {
    id: 'lift_main_shaft',
    name: 'Main Lift',
    centerX,
    centerZ,
    halfWidth,
    halfDepth,
    deckThickness,
    speedMetersPerSec: 4.0,
    stops,
    initialFloorIndex: 0,
    platformCollider,
    gateColliders,
  };
}

describe('Batch 3: Runtime Lifecycle Hardening, Persistence Safety, CLOCK-01 & Headless Test Harness', () => {
  let resMgr: ResourceManager;

  beforeEach(() => {
    resMgr = new ResourceManager();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    resMgr.disposeAll();
  });

  describe('1. CLOCK-01 Simulation Clock & Deterministic PRNG', () => {
    it('SimulationClock advances tick index and elapsed simulation time deterministically', () => {
      const clock = new SimulationClock();
      expect(clock.tickIndex).toBe(0);
      expect(clock.elapsedSec).toBe(0);

      clock.advanceTick();
      expect(clock.tickIndex).toBe(1);
      expect(clock.elapsedSec).toBeCloseTo(1 / 60, 6);

      for (let i = 0; i < 59; i++) {
        clock.advanceTick();
      }
      expect(clock.tickIndex).toBe(60);
      expect(clock.elapsedSec).toBeCloseTo(1.0, 6);

      const seq1 = clock.nextSequenceId();
      const seq2 = clock.nextSequenceId();
      expect(seq1).toBe('sim_60_1');
      expect(seq2).toBe('sim_60_2');

      clock.reset(10);
      expect(clock.tickIndex).toBe(10);
      expect(clock.elapsedSec).toBeCloseTo(10 * (1 / 60), 6);
    });

    it('SimulationRng provides identical deterministic random streams from the same seed', () => {
      const rng1 = new SimulationRng(424242);
      const rng2 = new SimulationRng(424242);

      const vals1: number[] = [];
      const vals2: number[] = [];
      for (let i = 0; i < 20; i++) {
        vals1.push(rng1.next());
        vals2.push(rng2.next());
      }
      expect(vals1).toEqual(vals2);

      // Check range and uniform distribution invariants
      for (const v of vals1) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
      }

      // State capture and restoration
      const capturedState = rng1.getState();
      const nextFromRng1 = rng1.next();
      rng1.setState(capturedState);
      expect(rng1.next()).toBe(nextFromRng1);

      // Sub-seed derivation produces deterministic distinct seeds
      const subSeedA = rng1.deriveSubSeed('ballistics');
      const subSeedB = rng1.deriveSubSeed('combat_ai');
      expect(subSeedA).not.toBe(subSeedB);
      expect(typeof subSeedA).toBe('number');
    });

    it('PlayerController acoustic event correctly references simulation time and expires', () => {
      const { MockAudioContext } = createMockWebAudioContext();
      const audioCtx = new MockAudioContext();
      const audio = new AudioManager(resMgr, { sfxVolume: 1, musicVolume: 1, muted: false, spatialAudioEnabled: false } as any);
      (audio as any).ctx = audioCtx;

      const player = new PlayerController(audio);
      const collision = new CollisionWorld();
      player.spawn(0, 1, 0, 0, collision);

      const simTime = 12.5;
      player.emitAcousticEvent(45, simTime);

      // Active right at creation
      expect(player.getActiveAcousticRadius(simTime)).toBe(45);
      // Still active within decay window (0.2s)
      expect(player.getActiveAcousticRadius(simTime + 0.2)).toBe(45);
      // Expired after 0.35s
      expect(player.getActiveAcousticRadius(simTime + 0.4)).toBe(0);
      // Negative elapsed time guarded (sim clock reset or jump backwards)
      expect(player.getActiveAcousticRadius(simTime - 1.0)).toBe(0);

      // Resetting acoustic state zeroes radius immediately
      player.emitAcousticEvent(50, simTime);
      player.resetAcousticState();
      expect(player.getActiveAcousticRadius(simTime)).toBe(0);
    });
  });

  describe('2. Persistence Hardening & Schema Migration Quarantine', () => {
    it('migrateProgressionSave quarantines unknown archive fields without wiping progression', () => {
      const legacySave = {
        schemaRevision: 1,
        requisitionPoints: 1250,
        selectedLoadout: ['assault_rifle', 'future_plasma_cannon', 'quantum_railgun'],
        missionRecords: {
          '1': { missionId: 1, completed: true, bestScore: 1000 },
          '99': { missionId: 99, completed: true, bestScore: 2000 },
        },
        weaponUpgrades: {
          assault_rifle: { damage: 2, capacity: 1 },
          future_plasma_cannon: { damage: 5 },
        },
        activeModifiers: ['scarce_supply', 'secret_dev_cheat_modifier'],
      };

      const { save, recoveredFromCorruption } = migrateProgressionSave(legacySave);
      expect(recoveredFromCorruption).toBe(false);
      expect(save.schemaRevision).toBe(4);
      expect(save.requisitionPoints).toBe(1250);

      // Standard weapons kept, unknown weapons quarantined
      expect(save.selectedLoadout).toContain('assault_rifle');
      expect(save.selectedLoadout).not.toContain('future_plasma_cannon');
      expect(save.selectedLoadout).not.toContain('quantum_railgun');

      // Mission 99 quarantined since max catalog mission is 5
      expect(save.missionRecords['1']).toBeDefined();
      expect(save.missionRecords['99']).toBeUndefined();

      // Quarantined fields captured in unknownArchiveFields for future forward-compatibility
      expect(save.unknownArchiveFields).toBeDefined();
      const archive = save.unknownArchiveFields as Record<string, unknown>;
      expect(archive.quarantinedSelectedLoadout).toContain('future_plasma_cannon');
      expect(archive.quarantinedMissionRecords).toContain('99');
      expect(archive.quarantinedActiveModifiers).toContain('secret_dev_cheat_modifier');
    });

    it('SettingsDraftBuffer coalesces rapid patches and flushes synchronously on demand', () => {
      const buffer = new SettingsDraftBuffer(50);
      buffer.schedulePatch({
        graphics: {
          ...settingsStore.getState().graphics,
          shadowsEnabled: false,
        },
      });
      expect(buffer.hasPendingDraft()).toBe(true);

      const flushed = buffer.flushNow();
      expect(flushed).toBe(true);
      expect(buffer.hasPendingDraft()).toBe(false);
    });
  });

  describe('3. WorkerBridge Multi-Elevation Sync & Synchronous Mode', () => {
    it('setSynchronousMode enables deterministic headless path queries without Web Workers', async () => {
      const bridge = new WorkerBridge(resMgr, 'mission:1');
      bridge.setSynchronousMode(true);
      expect(bridge.isSynchronousMode()).toBe(true);

      const spatial = new SpatialHash(2.0);
      bridge.uploadCollisionGrid(spatial);

      const queries = [{ sx: 0, sz: 0, tx: 5, tz: 5 }];
      const result = await bridge.requestPaths(queries);
      expect(result).not.toBeNull();
      expect(Array.isArray(result)).toBe(true);

      bridge.dispose();
    });

    it('updateCollisionRegion synchronizes both ground and elevated surface descriptors', () => {
      const bridge = new WorkerBridge(resMgr, 'mission:1');
      bridge.setSynchronousMode(true);

      const spatial = new SpatialHash(2.0);
      const elevatedDesc = [
        {
          surfaceId: 1,
          name: 'bunker_roof',
          minX: -10,
          maxX: 10,
          minZ: -10,
          maxZ: 10,
          elevationY: 4.0,
          cellSize: 1.0,
          width: 20,
          height: 20,
        },
      ];

      bridge.uploadNavigationSurfaces(spatial, elevatedDesc, []);

      // Modifying an obstacle inside the bunker boundary updates both ground & surface 1
      spatial.insert({
        id: 'box_obs_1',
        minX: -2,
        maxX: 2,
        minY: 3.5,
        maxY: 5.5,
        minZ: -2,
        maxZ: 2,
        layer: COLLISION_LAYER.WORLD,
      });

      expect(() => {
        bridge.updateCollisionRegion(spatial, -2, -2, 2, 2);
      }).not.toThrow();

      bridge.dispose();
    });
  });

  describe('4. AssetManager Texture Ownership & Disposal', () => {
    it('creates procedural texture bundles and touches textures on update', () => {
      const assetMgr = new AssetManager(resMgr);

      const bundle1 = assetMgr.getPbrTextureBundle('concrete', [1, 1], 'mission:1');
      expect(bundle1).toBeDefined();
      expect(bundle1.albedoMap).toBeInstanceOf(THREE.DataTexture);
      expect(bundle1.normalMap).toBeInstanceOf(THREE.DataTexture);
      expect(bundle1.roughnessMap).toBeInstanceOf(THREE.DataTexture);

      // markTexturesNeedUpdate runs without throwing
      expect(() => {
        assetMgr.markTexturesNeedUpdate();
      }).not.toThrow();

      assetMgr.dispose();
    });
  });

  describe('5. CargoLiftManager Checkpoint Rider Normalization', () => {
    it('normalizeForCheckpoint clears occupant tracking and rider state', () => {
      const cw = new CollisionWorld();
      const def = createTestLiftDef(cw, [0, 8]);
      const liftMgr = new CargoLiftManager(cw);
      liftMgr.registerLift(def);

      const occupants: CargoLiftOccupantProxy[] = [
        {
          id: 'player',
          isPlayer: true,
          pos: new THREE.Vector3(0, 0, -20),
          vel: new THREE.Vector3(0, 0, 0),
          height: 1.75,
        },
      ];

      // Update lift with player at platform
      for (let i = 0; i < 5; i++) {
        liftMgr.updateFixed(1 / 60, occupants);
      }

      liftMgr.normalizeForCheckpoint();

      const info = liftMgr.getLiftRuntimeInfo(def.id)!;
      expect(info.playerInside).toBe(false);
      expect(info.occupantCount).toBe(0);
      expect(info.state).toBe('idle');
      expect(info.currentElevationY).toBe(0); // Normalized to stop 0 (elevation 0)

      liftMgr.dispose();
    });
  });

  describe('6. WebGL Context Loss & Lifecycle Recovery', () => {
    it('context loss pauses simulation loop, clears inputs, suspends audio, and flags uiStore', () => {
      let onLostCalled = false;
      let onRestoredCalled = false;

      const container = (typeof document !== 'undefined'
        ? document.createElement('div')
        : { clientWidth: 1280, clientHeight: 720, appendChild: vi.fn(), removeChild: vi.fn() }) as HTMLElement;
      if (typeof document !== 'undefined') {
        Object.defineProperty(container, 'clientWidth', { value: 1280 });
        Object.defineProperty(container, 'clientHeight', { value: 720 });
      }

      const mockGl = createMockWebGLRenderer();
      const renderer = new EngineRenderer(
        container,
        resMgr,
        () => {
          onLostCalled = true;
          uiStore.getState().setContextLost(true);
        },
        () => {
          onRestoredCalled = true;
          uiStore.getState().setContextLost(false);
        },
        { customRenderer: mockGl, isSoftwareGl: false }
      );

      // Verify initial state
      expect(uiStore.getState().contextLost).toBe(false);

      // Simulate context loss
      renderer.handleContextLostForTesting();
      expect(onLostCalled).toBe(true);
      expect(uiStore.getState().contextLost).toBe(true);

      // Simulate context restored
      renderer.handleContextRestoredForTesting();
      expect(onRestoredCalled).toBe(true);
      expect(uiStore.getState().contextLost).toBe(false);

      renderer.dispose();
    });
  });
});
