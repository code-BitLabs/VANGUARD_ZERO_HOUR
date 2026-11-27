import { expect } from 'vitest';
import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';
import { SCENE_CHILDREN_SLACK } from './soakPressure';

/**
 * Invariant checker for the long-run soak.
 *
 * Every failure throws with the tick index and the specific contradiction, because "the suite failed"
 * is not a usable result for a lifecycle defect that only appears at tick 721 of 10,000.
 *
 * Registry checks use the ids the soak itself created. `EnemyManager` keeps a corpse in both the
 * array and the id registry until it expires, then removes it from both in the same mid-tick step, so
 * "the registry knows a unit the array dropped" is a real contradiction rather than a transient.
 */

export interface SoakTally {
  readonly ticks: number;
  readonly unitsSpawned: number;
  readonly deaths: number;
  /** Deaths caused by the soak's own `damageUnit` calls, so the rest came through combat. */
  readonly scriptedKills: number;
  readonly corpseRemovals: number;
  readonly peakLive: number;
  readonly peakCorpses: number;
  readonly peakProjectiles: number;
  readonly peakVfxActive: number;
  readonly peakSceneChildren: number;
  readonly peakRegisteredIds: number;
  readonly hashAtCheckpoints: readonly number[];
  readonly finalHash: number;
}

export interface Peaks {
  live: number;
  corpses: number;
  projectiles: number;
  vfx: number;
  sceneChildren: number;
  registered: number;
  /** Scene child count once every wave archetype has spawned; 0 until then. */
  sceneChildrenBaseline: number;
}

export function emptyPeaks(): Peaks {
  return {
    live: 0,
    corpses: 0,
    projectiles: 0,
    vfx: 0,
    sceneChildren: 0,
    registered: 0,
    sceneChildrenBaseline: 0,
  };
}

export class SoakProbe {
  private readonly everSpawned = new Set<string>();
  private readonly aliveById = new Map<string, boolean>();
  private readonly lastSeenTick = new Map<string, number>();
  private corpseRemovalsCount = 0;
  public deaths = 0;

  public recordSpawn(world: SimulationWorld): void {
    for (const unit of world.enemies.getUnits()) this.everSpawned.add(unit.id);
  }

  /** Per-tick: death transitions and the hard pool ceilings (cheap, no allocation). */
  public recordTick(world: SimulationWorld, tick: number): void {
    for (const unit of world.enemies.getUnits()) {
      if (this.aliveById.get(unit.id) === true && !unit.alive) this.deaths++;
      this.aliveById.set(unit.id, unit.alive);
      this.lastSeenTick.set(unit.id, tick);
    }
    expect(world.projectiles.getActiveCount()).toBeLessThanOrEqual(
      world.projectiles.getPoolCapacity()
    );
    expect(world.vfx.getActiveCount()).toBeLessThanOrEqual(world.vfx.getPoolCapacity());
  }

  /** Every `SAMPLE_INTERVAL` ticks: the full invariant set, reported with the tick index. */
  public sample(world: SimulationWorld, tick: number, peaks: Peaks): void {
    // Any id not seen this tick has left the array. A dead id leaving the array is a corpse that
    // completed the removal path; `corpseRemovals` is the measured proof the path actually ran.
    for (const [id, seenTick] of this.lastSeenTick) {
      if (seenTick === tick) continue;
      if (this.aliveById.get(id) === false) this.corpseRemovalsCount++;
      this.lastSeenTick.delete(id);
    }

    const units = world.enemies.getUnits();
    const arrayIds = new Set<string>();
    let live = 0;
    let corpses = 0;

    for (const unit of units) {
      if (arrayIds.has(unit.id)) {
        throw new Error(`soak tick ${tick}: duplicate unit id ${unit.id} in enemies array`);
      }
      arrayIds.add(unit.id);

      if (
        !Number.isFinite(unit.position.x) ||
        !Number.isFinite(unit.position.y) ||
        !Number.isFinite(unit.position.z)
      ) {
        throw new Error(
          `soak tick ${tick}: unit ${unit.id} position is not finite ` +
            `(${unit.position.x}, ${unit.position.y}, ${unit.position.z})`
        );
      }
      if (unit.alive) {
        live++;
        if (!Number.isFinite(unit.velocity.x) || !Number.isFinite(unit.velocity.z)) {
          throw new Error(
            `soak tick ${tick}: live unit ${unit.id} velocity is not finite ` +
              `(${unit.velocity.x}, ${unit.velocity.z})`
          );
        }
      } else {
        corpses++;
        if (unit.state !== 'DEAD' || unit.health !== 0) {
          throw new Error(
            `soak tick ${tick}: unit ${unit.id} is not alive but state=${unit.state} health=${unit.health}`
          );
        }
      }
      if (world.enemies.getUnitById(unit.id) !== unit) {
        throw new Error(`soak tick ${tick}: unit ${unit.id} is in the array but not in the registry`);
      }
    }

    for (const id of this.everSpawned) {
      const registered = world.enemies.getUnitById(id);
      if (registered !== undefined && !arrayIds.has(id)) {
        throw new Error(
          `soak tick ${tick}: registry still returns removed unit ${id} (array has ${arrayIds.size})`
        );
      }
      if (registered === undefined && arrayIds.has(id)) {
        throw new Error(`soak tick ${tick}: array unit ${id} is missing from the registry`);
      }
      if (registered === undefined && this.aliveById.get(id) !== false) {
        throw new Error(`soak tick ${tick}: unit ${id} vanished without ever being marked dead`);
      }
    }

    if (world.enemies.getActiveCount() !== live) {
      throw new Error(
        `soak tick ${tick}: getActiveCount()=${world.enemies.getActiveCount()} but ${live} units are alive`
      );
    }

    peaks.live = Math.max(peaks.live, live);
    peaks.corpses = Math.max(peaks.corpses, corpses);
    peaks.projectiles = Math.max(peaks.projectiles, world.projectiles.getActiveCount());
    peaks.vfx = Math.max(peaks.vfx, world.vfx.getActiveCount());
    peaks.sceneChildren = Math.max(peaks.sceneChildren, world.scene.children.length);
    peaks.registered = Math.max(peaks.registered, this.everSpawned.size);
    // Rig roots are the only scene children that scale with entity churn. Once the pool is warm they
    // must plateau: a rising count means rigs are being built per spawn instead of recycled.
    if (
      peaks.sceneChildrenBaseline > 0 &&
      world.scene.children.length > peaks.sceneChildrenBaseline + SCENE_CHILDREN_SLACK
    ) {
      throw new Error(
        `soak tick ${tick}: scene grew from ${peaks.sceneChildrenBaseline} after warmup to ` +
          `${world.scene.children.length} (allowed ${SCENE_CHILDREN_SLACK}) — pooled rigs are not reused`
      );
    }
  }

  public registeredCount(): number {
    return this.everSpawned.size;
  }

  /** Ids last observed dead and no longer in the array: a corpse that completed the removal path. */
  public corpseRemovals(): number {
    return this.corpseRemovalsCount;
  }
}
