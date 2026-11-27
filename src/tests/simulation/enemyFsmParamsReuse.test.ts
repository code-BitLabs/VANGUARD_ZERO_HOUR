import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { BallisticSolver } from '@/src/gameplay/combat/BallisticSolver';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { EnemyManager } from '@/src/gameplay/ai/EnemyManager';
import type { EnemyFsmStepParams } from '@/src/gameplay/ai/EnemyAiFsm';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { SettingsBundleSchema } from '@/src/schemas/settings.schema';

/**
 * PERF/AI-01: the per-enemy FSM step takes a parameter object. Building it fresh for every enemy on
 * every tick is pure garbage: 18 fields plus two closures per enemy per AI step. The manager owns one
 * reusable buffer instead.
 *
 * This file covers both halves of that claim:
 *   1. every hostile stepped inside one tick receives the SAME parameter object (allocation reuse);
 *   2. each hostile still sees only its own sensory values (no state leaking through the buffer).
 *
 * The probe replaces only the exported step function; the real FSM still runs, so the behavioural
 * assertions below are assertions about production AI behaviour, not about the probe.
 */
const fsmProbe = vi.hoisted(() => ({ captured: [] as EnemyFsmStepParams[] }));

vi.mock('@/src/gameplay/ai/EnemyAiFsm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/gameplay/ai/EnemyAiFsm')>();
  return {
    ...actual,
    stepEnemyAwarenessFsm: (params: EnemyFsmStepParams): void => {
      fsmProbe.captured.push(params);
      actual.stepEnemyAwarenessFsm(params);
    },
  };
});

interface AiHarness {
  readonly enemies: EnemyManager;
  readonly collision: CollisionWorld;
  readonly player: PlayerController;
  readonly resourceManager: ResourceManager;
}

/** Two hostiles 20 m in front of the player, one with clear LOS and one behind a solid wall. */
const SEEING_ENEMY = { x: 0, y: 0, z: 0 } as const;
const BLIND_ENEMY = { x: 10, y: 0, z: 0 } as const;
const PLAYER_SPAWN = { x: 0, y: 1.7, z: 20 } as const;

function buildHarness(): AiHarness {
  const resourceManager = new ResourceManager();
  const scene = new THREE.Scene();
  const audio = new AudioManager(resourceManager, SettingsBundleSchema.parse({}).audio);
  const vfx = new VFXPool(scene, resourceManager);
  const telemetry = new CombatTelemetryRecorder();
  const ballistics = new BallisticSolver(vfx, telemetry);
  const projectiles = new ProjectileManager(scene, resourceManager, vfx, audio);
  const collision = new CollisionWorld();

  const player = new PlayerController(audio);
  player.spawn(PLAYER_SPAWN.x, PLAYER_SPAWN.y, PLAYER_SPAWN.z);

  const enemies = new EnemyManager(
    scene,
    resourceManager,
    vfx,
    audio,
    projectiles,
    undefined,
    ballistics,
    telemetry
  );

  // Separate squads: with a shared squad id the first sighting would be radioed to the second hostile
  // and the two outcomes could no longer be attributed to their own sensory evaluation.
  enemies.spawnWave('infantry', 1, SEEING_ENEMY, 0.01, collision, 'mission:test', 'sq_seer');
  enemies.spawnWave('infantry', 1, BLIND_ENEMY, 0.01, collision, 'mission:test', 'sq_blind');

  collision.addStaticBox({
    id: 'los_wall',
    minX: 3,
    minY: 0,
    minZ: 8,
    maxX: 7,
    maxY: 6,
    maxZ: 12,
    layer: COLLISION_LAYER.WORLD,
    tag: 'building_wall',
  });

  return { enemies, collision, player, resourceManager };
}

function placeAndArm(enemies: EnemyManager): {
  seeing: ReturnType<EnemyManager['getUnits']>[number];
  blind: ReturnType<EnemyManager['getUnits']>[number];
} {
  const units = enemies.getUnits();
  expect(units.length).toBe(2);
  const seeing = units[0];
  const blind = units[1];
  seeing.position.set(SEEING_ENEMY.x, SEEING_ENEMY.y, SEEING_ENEMY.z);
  // yaw 0 faces +Z, where the player stands, so both hostiles are inside their own vision cone and
  // the only difference between them is physical line of sight.
  seeing.yaw = 0;
  blind.position.set(BLIND_ENEMY.x, BLIND_ENEMY.y, BLIND_ENEMY.z);
  blind.yaw = 0;
  for (const unit of [seeing, blind]) {
    // Spawn staggers these; the test drives exactly one AI step per hostile in this tick.
    unit.initialGraceTimerSec = 0;
    unit.aiAccum = 0.02;
  }
  return { seeing, blind };
}

describe('EnemyManager reuses one FSM parameter buffer per tick', () => {
  beforeEach(() => {
    fsmProbe.captured.length = 0;
  });

  it('steps every hostile of a tick through the same parameter object', () => {
    const harness = buildHarness();
    placeAndArm(harness.enemies);

    harness.enemies.update(0.016, harness.player, harness.collision, [], null, 0.016);

    expect(fsmProbe.captured).toHaveLength(2);
    expect(fsmProbe.captured[0]).toBe(fsmProbe.captured[1]);

    harness.resourceManager.disposeAll();
  });

  it('gives each hostile its own sensory values when the buffer is reused', () => {
    const harness = buildHarness();
    const { seeing, blind } = placeAndArm(harness.enemies);

    harness.enemies.update(0.016, harness.player, harness.collision, [], null, 0.016);

    // The hostile with clear LOS acquires the player; the wall keeps the other one unaware. If any
    // field of the buffer survived from the previous hostile, the second one would inherit rawLos.
    expect(seeing.hasLos).toBe(true);
    expect(seeing.state).toBe('ALERTED');
    expect(blind.hasLos).toBe(false);
    expect(blind.state).toBe('UNAWARE');

    harness.resourceManager.disposeAll();
  });
});
