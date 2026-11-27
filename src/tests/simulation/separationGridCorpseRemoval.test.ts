import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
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

/**
 * `EnemyManager.update()` rebuilds the separation grid of enemy **array indices** once per tick, then
 * swap-pops corpses out of that same array later in the tick. A tail unit that the grid still holds is
 * either gone (index >= length -> `units[j]` undefined) or has been moved into the removal hole, so
 * every surviving unit processed after the removal reads stale neighbours.
 *
 * These tests pin the ownership rule: the grid must describe the array the rest of the tick is
 * actually iterating.
 */

interface Harness {
  readonly enemies: EnemyManager;
  readonly player: PlayerController;
  readonly collision: CollisionWorld;
  dispose(): void;
}

function createHarness(): Harness {
  const resourceManager = new ResourceManager();
  const scene = new THREE.Scene();
  const audio = new AudioManager(
    resourceManager,
    SettingsBundleSchema.parse({ audio: { muted: true } }).audio
  );
  const vfx = new VFXPool(scene, resourceManager);
  const telemetry = new CombatTelemetryRecorder();
  const projectiles = new ProjectileManager(vfx, audio, telemetry);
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
    enemies,
    player,
    collision,
    dispose: () => resourceManager.disposeAll(),
  };
}

/** Places a unit in a walking state so its AI step runs separation, at an explicit position. */
function configureWalker(unit: EnemyUnit, x: number, z: number): void {
  unit.position.set(x, 0, z);
  unit.velocity.set(0, 0, 0);
  unit.grounded = true;
  unit.yaw = Math.PI;
  unit.state = 'INVESTIGATING';
  unit.stateTimerSec = 8;
  unit.initialGraceTimerSec = 0;
  unit.lastKnownPosition = new THREE.Vector3(x, 0, z - 60);
  unit.lkpTimestampSec = 0;
  unit.waypoint.set(x, 0, z - 60);
  unit.hasValidWaypoint = true;
  unit.aiAccum = 0;
  unit.hasLos = false;
  unit.patrolYaw = Math.PI;
  unit.squadOrder = null;
}

describe('separation grid across mid-tick corpse removal', () => {
  it('does not read a stale index when a corpse is swap-popped before a survivor steps', () => {
    const h = createHarness();
    try {
      h.enemies.spawnWave('infantry', 3, { x: 0, y: 0, z: -20 }, 1, h.collision, 'mission:1', 'squad_sep');
      const units = h.enemies.getUnits();
      expect(units).toHaveLength(3);

      // All three share one separation-grid cell so every unit's neighbour chain holds the tail index.
      configureWalker(units[0], 0, -30);
      configureWalker(units[1], 0.4, -30);
      configureWalker(units[2], 0.8, -30);

      const corpse = units[1];
      h.enemies.damageUnit(corpse, 9999, true);
      expect(corpse.alive).toBe(false);
      // Below the removal threshold while the survivors settle into their walking state.
      corpse.deathTimer = 5.4;

      // Warm up until the survivors are actually walking (the AI FSM settles over the first frames).
      for (let tick = 0; tick < 10; tick++) {
        h.enemies.update(1 / 60, h.player, h.collision, [], null, 0.1);
      }
      // Removal now executes mid-loop: index 0 steps, index 1 is swap-popped (tail 2 moves into 1),
      // then the moved survivor steps and reads a grid that still describes the pre-removal array.
      corpse.deathTimer = 6.05;
      expect(() => h.enemies.update(1 / 60, h.player, h.collision, [], null, 0.1)).not.toThrow();

      expect(h.enemies.getUnitById(corpse.id)).toBeUndefined();
      expect(h.enemies.getUnits()).toHaveLength(2);
      for (const unit of h.enemies.getUnits()) {
        expect(Number.isFinite(unit.velocity.x)).toBe(true);
        expect(Number.isFinite(unit.velocity.z)).toBe(true);
      }
    } finally {
      h.dispose();
    }
  });
});
