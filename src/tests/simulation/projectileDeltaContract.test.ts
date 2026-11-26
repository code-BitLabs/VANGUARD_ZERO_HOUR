import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { AudioSettingsSchema } from '@/src/schemas/settings.schema';

function makeProjectiles(): { projectiles: ProjectileManager; collision: CollisionWorld } {
  const scene = new THREE.Scene();
  const resources = new ResourceManager();
  const vfx = new VFXPool(scene, resources);
  const audio = new AudioManager(resources, AudioSettingsSchema.parse({ muted: true }));
  const telemetry = new CombatTelemetryRecorder();
  const projectiles = new ProjectileManager(scene, resources, vfx, audio, telemetry);
  return { projectiles, collision: new CollisionWorld() };
}

describe('ProjectileManager.update delta contract', () => {
  it('keeps projectile state finite when dt is non-finite', () => {
    const { projectiles, collision } = makeProjectiles();
    projectiles.spawn({
      kind: 'rocket',
      fromPlayer: true,
      origin: new THREE.Vector3(0, 12, 0),
      direction: new THREE.Vector3(0, 0, -1),
    });

    projectiles.update(Number.NaN, collision, () => {}, []);

    const samples = projectiles.getFlightTelemetrySamples();
    expect(samples.length).toBeGreaterThan(0);
    for (const s of samples) {
      expect(Number.isFinite(s.x)).toBe(true);
      expect(Number.isFinite(s.y)).toBe(true);
      expect(Number.isFinite(s.z)).toBe(true);
      expect(Number.isFinite(s.speed)).toBe(true);
    }
  });

  it('does not move a projectile on a non-finite tick', () => {
    const { projectiles, collision } = makeProjectiles();
    projectiles.spawn({
      kind: 'rocket',
      fromPlayer: true,
      origin: new THREE.Vector3(0, 12, 0),
      direction: new THREE.Vector3(0, 0, -1),
    });

    const before = projectiles.getFlightTelemetrySamples()[0];
    projectiles.update(Number.NaN, collision, () => {}, []);
    const after = projectiles.getFlightTelemetrySamples()[0];

    expect(after.x).toBe(before.x);
    expect(after.y).toBe(before.y);
    expect(after.z).toBe(before.z);
  });

  it('still advances normally on the next finite tick', () => {
    const { projectiles, collision } = makeProjectiles();
    projectiles.spawn({
      kind: 'rocket',
      fromPlayer: true,
      origin: new THREE.Vector3(0, 12, 0),
      direction: new THREE.Vector3(0, 0, -1),
    });

    projectiles.update(Number.NaN, collision, () => {}, []);
    const before = projectiles.getFlightTelemetrySamples()[0];
    projectiles.update(1 / 60, collision, () => {}, []);
    const after = projectiles.getFlightTelemetrySamples()[0];

    expect(after.z).not.toBe(before.z);
    expect(Number.isFinite(after.z)).toBe(true);
  });
});
