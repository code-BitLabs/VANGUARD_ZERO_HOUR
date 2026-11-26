import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EnemyAlertingService } from '@/src/gameplay/ai/systems/EnemyAlertingService';
import type { EnemyUnit } from '@/src/gameplay/ai/EnemyTypes';

interface UnitSeed {
  id: string;
  x: number;
  z: number;
  state?: EnemyUnit['state'];
  alive?: boolean;
}

function unit(seed: UnitSeed): EnemyUnit {
  return {
    id: seed.id,
    alive: seed.alive ?? true,
    state: seed.state ?? 'UNAWARE',
    position: new THREE.Vector3(seed.x, 0, seed.z),
    lastKnownPosition: null,
    lkpTimestampSec: 0,
    initialGraceTimerSec: 2,
    stateTimerSec: 0,
  } as unknown as EnemyUnit;
}

function service(overrides: { recordStateTransition?: () => void } = {}): EnemyAlertingService {
  const telemetry = {
    getElapsedSec: () => 12,
    recordStateTransition: overrides.recordStateTransition ?? (() => undefined),
  };
  return new EnemyAlertingService({
    projectiles: {} as never,
    audio: { playSpatial: () => undefined } as never,
    telemetry: telemetry as never,
  });
}

describe('EnemyAlertingService', () => {
  it('promotes unaware units near a world event and leaves distant or dead units untouched', () => {
    const near = unit({ id: 'near', x: 1, z: 0 });
    const far = unit({ id: 'far', x: 40, z: 0 });
    const dead = unit({ id: 'dead', x: 0.5, z: 0, alive: false });
    const alerted = service().alertSquadsNearPosition(
      [near, far, dead],
      new THREE.Vector3(0, 0, 0),
      6,
      30
    );
    expect(alerted).toBe(1);
    expect(near.state).toBe('INVESTIGATING');
    expect(near.stateTimerSec).toBeGreaterThan(0);
    expect(near.lastKnownPosition?.x).toBe(0);
    expect(near.lkpTimestampSec).toBe(30);
    expect(far.state).toBe('UNAWARE');
    expect(dead.state).toBe('UNAWARE');
  });

  it('only diverts unaware/suspicious units when a bullet impact is heard', () => {
    const unaware = unit({ id: 'u1', x: 2, z: 0 });
    const engaged = unit({ id: 'u2', x: 1, z: 0, state: 'ENGAGING' });
    const alerted = service().notifyBulletImpactSound(
      [unaware, engaged],
      new THREE.Vector3(0, 0, 0),
      8
    );
    expect(alerted).toBe(1);
    expect(unaware.state).toBe('INVESTIGATING');
    expect(engaged.state).toBe('ENGAGING');
  });

  it('uses the impact point rather than the shooter origin as last-known position', () => {
    const witness = unit({ id: 'w', x: 0, z: 3 });
    service().notifyBulletImpactSound([witness], new THREE.Vector3(0, 0, 2.4), 5);
    expect(witness.lastKnownPosition?.z).toBeCloseTo(2.4, 6);
  });

  it('ignores zero-radius acoustic stimuli', () => {
    const witness = unit({ id: 'w', x: 0, z: 0 });
    expect(service().notifyBulletImpactSound([witness], new THREE.Vector3(), 0)).toBe(0);
    expect(witness.state).toBe('UNAWARE');
  });
});
