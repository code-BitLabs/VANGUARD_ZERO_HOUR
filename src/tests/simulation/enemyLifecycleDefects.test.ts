import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import type { EnemyUnit } from '@/src/gameplay/ai/EnemyTypes';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { SettingsBundleSchema } from '@/src/schemas/settings.schema';

interface LifecycleHarness {
  readonly resourceManager: ResourceManager;
  readonly audio: AudioManager;
  readonly enemies: EnemyManager;
  readonly player: PlayerController;
  readonly collision: CollisionWorld;
  readonly telemetry: CombatTelemetryRecorder;
  dispose(): void;
}

function createHarness(): LifecycleHarness {
  const resourceManager = new ResourceManager();
  const scene = new THREE.Scene();
  const audio = new AudioManager(
    resourceManager,
    SettingsBundleSchema.parse({ audio: { muted: true } }).audio
  );
  const vfx = new VFXPool(scene, resourceManager);
  const telemetry = new CombatTelemetryRecorder();
  const projectiles = new ProjectileManager(scene, resourceManager, vfx, audio, telemetry);
  const collision = new CollisionWorld();
  collision.setTerrainHeightFn(() => 0);
  const player = new PlayerController(audio);
  player.spawn(0, 0, 0);
  const enemies = new EnemyManager(
    scene,
    resourceManager,
    vfx,
    audio,
    projectiles,
    undefined,
    undefined,
    telemetry
  );
  enemies.setDifficulty('normal');
  return {
    resourceManager,
    audio,
    enemies,
    player,
    collision,
    telemetry,
    dispose: () => resourceManager.disposeAll(),
  };
}

function configureWalker(unit: EnemyUnit, playerDistanceM: number): void {
  unit.position.set(0, 0, -playerDistanceM);
  unit.velocity.set(0, 0, 0);
  unit.grounded = true;
  unit.yaw = Math.PI;
  unit.state = 'INVESTIGATING';
  unit.stateTimerSec = 8;
  unit.initialGraceTimerSec = 0;
  unit.lastKnownPosition = new THREE.Vector3(0, 0, -playerDistanceM - 60);
  unit.lkpTimestampSec = 0;
  unit.waypoint.set(0, 0, -playerDistanceM - 60);
  unit.hasValidWaypoint = true;
  unit.aiAccum = 0;
  unit.hasLos = false;
  unit.patrolYaw = Math.PI;
  unit.squadOrder = null;
}

describe('enemy lifecycle defects', () => {
  it('AI-01a: evicts every corpse even after the ring buffer recycles the oldest rigs', () => {
    const h = createHarness();
    try {
      h.enemies.spawnWave('infantry', 10, { x: 0, y: 0, z: -20 }, 3, h.collision, 'mission:1', 'squad_alpha');
      const ids = h.enemies.getUnits().map((u) => u.id);
      expect(ids).toHaveLength(10);

      for (const id of ids) {
        const unit = h.enemies.getUnitById(id);
        expect(unit).toBeDefined();
        if (!unit) continue;
        h.enemies.damageUnit(unit, 9999, true);
      }
      expect(h.enemies.getUnits().every((u) => !u.alive)).toBe(true);

      for (let tick = 0; tick < 7 * 60; tick++) {
        h.enemies.update(1 / 60, h.player, h.collision, [], null, 0.1);
      }

      expect(h.enemies.getUnits()).toHaveLength(0);
      for (const id of ids) {
        expect(h.enemies.getUnitById(id)).toBeUndefined();
      }
    } finally {
      h.dispose();
    }
  });

  it('AI-01b: a checkpoint clear restores the tactical bark throttle', () => {
    const h = createHarness();
    try {
      const barkSpy = vi.spyOn(h.audio, 'playSpatial');
      const barkPos = new THREE.Vector3(0, 0, -10);

      h.telemetry.tickExposure(5, false);
      h.enemies.alerting.tryPlayTacticalBark('enemy_bark_flank', barkPos);
      expect(barkSpy).toHaveBeenCalledTimes(1);

      h.telemetry.tickExposure(30, false);
      h.enemies.clear();
      // Checkpoint restart re-zeroes telemetry elapsed; the bark throttle must not stay ahead of it.
      h.telemetry.reset();
      h.enemies.alerting.tryPlayTacticalBark('enemy_bark_flank', barkPos);
      expect(barkSpy).toHaveBeenCalledTimes(2);
    } finally {
      h.dispose();
    }
  });

  it('AI-01c: a unit killed while riding a lift stops riding so the corpse falls', () => {
    const h = createHarness();
    try {
      h.enemies.spawnWave('infantry', 1, { x: 0, y: 0, z: -10 }, 0.1, h.collision, 'mission:1', 'squad_alpha');
      const unit = h.enemies.getUnits()[0];
      expect(unit).toBeDefined();
      if (!unit) return;

      unit.position.set(0, 4, -10);
      unit.velocity.set(0, 0, 0);
      unit.grounded = false;
      unit.isRidingLift = true;
      h.enemies.damageUnit(unit, 9999, true);
      expect(unit.alive).toBe(false);
      expect(unit.isRidingLift).toBe(false);

      // Defensive: a stale flag must not leave the corpse hanging in the dead update path either.
      unit.isRidingLift = true;
      unit.grounded = false;
      unit.position.set(0, 4, -10);
      unit.velocity.set(0, 0, 0);
      for (let tick = 0; tick < 90; tick++) {
        h.enemies.update(1 / 60, h.player, h.collision, [], null, 0.1);
      }
      expect(unit.position.y).toBeLessThan(0.5);
    } finally {
      h.dispose();
    }
  });

  it('AI-01d: a distant unit covers comparable ground to a nearby unit over the same simulated time', () => {
    const h = createHarness();
    try {
      h.enemies.spawnWave('infantry', 1, { x: 0, y: 0, z: -30 }, 0.1, h.collision, 'mission:1', 'squad_near');
      h.enemies.spawnWave('infantry', 1, { x: 0, y: 0, z: -100 }, 0.1, h.collision, 'mission:1', 'squad_far');
      const near = h.enemies.getUnits()[0];
      const far = h.enemies.getUnits()[1];
      if (!near || !far) throw new Error('expected two spawned units');

      configureWalker(near, 30);
      configureWalker(far, 100);
      const nearStartZ = near.position.z;
      const farStartZ = far.position.z;

      for (let tick = 0; tick < 120; tick++) {
        h.enemies.update(1 / 60, h.player, h.collision, [], null, 0.1);
      }

      const nearDistance = Math.abs(near.position.z - nearStartZ);
      const farDistance = Math.abs(far.position.z - farStartZ);
      expect(nearDistance).toBeGreaterThan(2);
      // The AI throttle runs far units at up to 0.35 s per step; locomotion must integrate that
      // window instead of clamping to 0.05 s (~14% ground speed).
      expect(farDistance).toBeGreaterThan(nearDistance * 0.7);
    } finally {
      h.dispose();
    }
  });
});
