import { describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import {
  PresentationCueBuffer,
  type UiFeedCue,
} from '@/src/gameplay/simulation/PresentationCueBuffer';
import { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { AudioSettingsSchema } from '@/src/schemas/settings.schema';
import { gameSessionStore } from '@/src/stores/gameSessionStore';

interface ArcSample {
  angleRad: number;
  intensity: number;
}

function makePlayer(): PlayerController {
  const audio = new AudioManager(new ResourceManager(), AudioSettingsSchema.parse({ muted: true }));
  // yaw 0 faces -Z, so +X is the player's right (positive relative angle).
  const player = new PlayerController(audio);
  player.spawn(0, 0, 0, 0);
  return player;
}

describe('Directional damage arcs (DMGARC-01)', () => {
  it('reports the relative hit angle and clamps intensity through onDamageArc', () => {
    const player = makePlayer();
    const samples: ArcSample[] = [];
    player.onDamageArc = (angleRad, intensity) => {
      samples.push({ angleRad, intensity });
    };

    // 10 damage from +X: hard right (pi/2), intensity 10/25.
    player.applyDamage(10, 5, 0);
    expect(samples).toHaveLength(1);
    expect(samples[0].angleRad).toBeCloseTo(Math.PI / 2, 5);
    expect(samples[0].intensity).toBeCloseTo(0.4, 5);

    // 200 damage from directly ahead: intensity saturates at 1.
    player.applyDamage(200, 0, -5);
    expect(samples).toHaveLength(2);
    expect(samples[1].angleRad).toBeCloseTo(0, 5);
    expect(samples[1].intensity).toBeCloseTo(1, 5);
  });

  it('wires the world-owned player callback into exactly one damage_arc cue', () => {
    const world = new SimulationWorld({ fixedDt: 1 / 60 });
    world.player.spawn(0, 0, 0, 0);

    world.player.applyDamage(20, 5, 0);

    const cues: UiFeedCue[] = [];
    world.cueBuffer.drainUi((cue) => cues.push({ ...cue }));
    const arcs = cues.filter((cue) => cue.kind === 'damage_arc');
    expect(arcs).toHaveLength(1);
    expect(arcs[0].angleRad).toBeCloseTo(Math.PI / 2, 5);
    expect(arcs[0].intensity).toBeCloseTo(0.8, 5);
  });

  it('drops a damage_arc cue instead of growing the buffer when full', () => {
    const buffer = new PresentationCueBuffer(1);

    expect(buffer.pushUiDamageArc(0.25, 0.5)).toBe(true);
    expect(buffer.pushUiDamageArc(0.75, 0.5)).toBe(false);
    expect(buffer.counts.ui).toBe(1);
  });

  it('publishes a queued damage arc into gameSessionStore and decays it away', () => {
    const publisher = new HudSnapshotPublisher();

    publisher.queueDamageArc(Math.PI / 2, 0.9);
    expect(gameSessionStore.getState().damageArcs).toHaveLength(1);
    expect(gameSessionStore.getState().damageArcs[0].angleRad).toBeCloseTo(Math.PI / 2, 5);

    for (let i = 0; i < 20; i++) {
      publisher.tickDamageArcDecay(0.1);
    }
    expect(gameSessionStore.getState().damageArcs).toHaveLength(0);
  });
});
