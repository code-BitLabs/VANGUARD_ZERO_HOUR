import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import { PresentationCueBuffer, type UiFeedCue } from '@/src/gameplay/simulation/PresentationCueBuffer';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { createTestWorld } from '@/src/tests/harnesses/createTestWorld';
import { gameSessionStore } from '@/src/stores/gameSessionStore';

function spawnOneEnemy(world: SimulationWorld) {
  world.enemies.spawnWave(
    'infantry',
    1,
    { x: 0, y: 0, z: -12 },
    0.1,
    world.collisionWorld,
    'mission:dmgnum'
  );
  const unit = world.enemies.getUnits()[0];
  if (!unit) throw new Error('failed to spawn test enemy');
  return unit;
}

function drainCues(world: SimulationWorld): UiFeedCue[] {
  const cues: UiFeedCue[] = [];
  world.cueBuffer.drainUi((cue) => cues.push({ ...cue }));
  return cues;
}

describe('Floating damage numbers (DMGNUM-01)', () => {
  beforeEach(() => {
    gameSessionStore.getState().resetSession();
  });

  it('emits no damage_number cue when the setting is disabled', () => {
    const world = createTestWorld({ fixedDt: 1 / 60 });
    const unit = spawnOneEnemy(world);

    // Prove the same hit path is live, so the negative assertion below is not vacuous.
    world.setDamageNumbersEnabled(true);
    world.combatDamage.onEnemyHitscanHit(unit, 25, false, false);
    expect(drainCues(world).filter((cue) => cue.kind === 'damage_number')).toHaveLength(1);

    world.setDamageNumbersEnabled(false);
    world.combatDamage.onEnemyHitscanHit(unit, 25, false, false);
    expect(drainCues(world).filter((cue) => cue.kind === 'damage_number')).toHaveLength(0);
  });

  it('emits exactly one damage_number cue per weapon hit when enabled', () => {
    const world = createTestWorld({ fixedDt: 1 / 60 });
    world.setDamageNumbersEnabled(true);
    const unit = spawnOneEnemy(world);

    world.combatDamage.onEnemyHitscanHit(unit, 27, true, false);

    const damageNumbers = drainCues(world).filter((cue) => cue.kind === 'damage_number');
    expect(damageNumbers).toHaveLength(1);
    // A headshot must read at head height, not at the enemy's feet.
    expect(damageNumbers[0].wx).toBeCloseTo(unit.headPosition.x, 5);
    expect(damageNumbers[0].wy).toBeCloseTo(unit.headPosition.y, 5);
    expect(damageNumbers[0].wz).toBeCloseTo(unit.headPosition.z, 5);
    expect(damageNumbers[0].damage).toBe(27);
    expect(damageNumbers[0].isHeadshot).toBe(true);
  });

  it('caps the pre-allocated cue ring without growing it', () => {
    const buffer = new PresentationCueBuffer(1);

    expect(buffer.pushUiDamageNumber(0, 0, -5, 10, false)).toBe(true);
    expect(buffer.pushUiDamageNumber(0, 0, -5, 10, false)).toBe(false);
    expect(buffer.counts.ui).toBe(1);
  });

  it('projects a point in front of the camera once and rejects a point behind it', () => {
    const publisher = new HudSnapshotPublisher();
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 1000);

    publisher.queueDamageNumber(0, 0, -10, 42, true, camera);
    const projected = gameSessionStore.getState().damageNumbers;
    expect(projected).toHaveLength(1);
    expect(projected[0].xPct).toBeCloseTo(0.5, 5);
    expect(projected[0].yPct).toBeCloseTo(0.5, 5);
    expect(projected[0].damage).toBe(42);
    expect(projected[0].isHeadshot).toBe(true);

    publisher.queueDamageNumber(0, 0, 10, 99, false, camera);
    expect(gameSessionStore.getState().damageNumbers).toHaveLength(1);
  });

  it('caps the live collection at 12 and drops the oldest entries first', () => {
    for (let damage = 1; damage <= 13; damage++) {
      gameSessionStore.getState().pushDamageNumber({
        xPct: 0.5,
        yPct: 0.5,
        damage,
        isHeadshot: false,
      });
    }

    const live = gameSessionStore.getState().damageNumbers;
    expect(live).toHaveLength(12);
    expect(live[0].damage).toBe(2);
    expect(live[live.length - 1].damage).toBe(13);
  });
});
