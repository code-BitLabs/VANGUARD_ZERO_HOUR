import { describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { AudioSettingsSchema } from '@/src/schemas/settings.schema';

function makePlayer(): PlayerController {
  const resources = new ResourceManager();
  const audio = new AudioManager(resources, AudioSettingsSchema.parse({ muted: true }));
  return new PlayerController(audio);
}

/**
 * Regression cover for EXP-01. CombatEventRingBuffer resets its explosion and shot
 * sequences to 0 on every checkpoint restore, so retained dedup entries in the player
 * would make post-restore ids collide and be dropped as "already applied".
 */
describe('player damage dedup across respawn', () => {
  it('still ignores a repeated explosion id within one life', () => {
    const player = makePlayer();
    player.spawn(0, 0, 0);

    expect(player.applyValidatedExplosionDamage(1, 20, 4, 0)).toBeGreaterThan(0);
    expect(player.applyValidatedExplosionDamage(1, 20, 4, 0)).toBe(0);
  });

  it('applies explosion id 1 again after spawn() restarts the telemetry sequence', () => {
    const player = makePlayer();
    player.spawn(0, 0, 0);

    const first = player.applyValidatedExplosionDamage(1, 20, 4, 0);
    expect(first).toBeGreaterThan(0);

    player.spawn(0, 0, 0); // in-place checkpoint restore path

    const second = player.applyValidatedExplosionDamage(1, 20, 4, 0);
    expect(second).toBeGreaterThan(0);
  });

  it('applies explosion id 1 again after reset() (full world rebuild path)', () => {
    const player = makePlayer();
    player.spawn(0, 0, 0);

    expect(player.applyValidatedExplosionDamage(1, 20, 4, 0)).toBeGreaterThan(0);

    player.reset();

    expect(player.applyValidatedExplosionDamage(1, 20, 4, 0)).toBeGreaterThan(0);
  });

  it('applies the same shot id again after spawn()', () => {
    const player = makePlayer();
    player.spawn(0, 0, 0);

    expect(player.applyValidatedShotDamage(7, 10, 4, 0)).toBeGreaterThan(0);
    expect(player.applyValidatedShotDamage(7, 10, 4, 0)).toBe(0);

    player.spawn(0, 0, 0);

    expect(player.applyValidatedShotDamage(7, 10, 4, 0)).toBeGreaterThan(0);
  });

  it('applies the same shot id again after reset()', () => {
    const player = makePlayer();
    player.spawn(0, 0, 0);

    expect(player.applyValidatedShotDamage(7, 10, 4, 0)).toBeGreaterThan(0);

    player.reset();

    expect(player.applyValidatedShotDamage(7, 10, 4, 0)).toBeGreaterThan(0);
  });
});
