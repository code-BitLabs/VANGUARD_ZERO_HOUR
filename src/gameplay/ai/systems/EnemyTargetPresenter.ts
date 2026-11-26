import * as THREE from 'three';
import type { HitscanTarget } from '@/src/gameplay/weapons/WeaponSystem';
import type { EnemyUnit } from '../EnemyTypes';

/** Damage sink the presenter dispatches hits into; provided by the owning registry. */
export type EnemyDamageSink = (
  unit: EnemyUnit,
  damage: number,
  isHeadshot: boolean,
  stimulusOrigin?: THREE.Vector3,
  armorPenetration?: number,
  impulseWeight?: number
) => boolean;

export interface EnemyTargetPresenterDeps {
  /** Difficulty-scaled hitbox multiplier, read lazily so difficulty changes stay live. */
  hitboxScale(): number;
  damageUnit: EnemyDamageSink;
}

interface HitscanSlot {
  target: HitscanTarget;
  unit: EnemyUnit | null;
  cb: ((unit: EnemyUnit, damage: number, isHeadshot: boolean, killed: boolean) => void) | null;
}

/**
 * Presents the enemy registry to the weapon ray system.
 *
 * Owns the anatomical hit volumes (contiguous legs/torso/head zones) and the pooled
 * `HitscanTarget` wrappers. Slots and their `onHit` closures are allocated once per registry
 * capacity and refreshed in place each frame, so filling targets allocates nothing after warm-up.
 */
export class EnemyTargetPresenter {
  private readonly _deadTargetOrigin = new THREE.Vector3();
  private readonly _hitscanPool: HitscanSlot[] = [];

  constructor(private readonly deps: EnemyTargetPresenterDeps) {}

  public syncUnitHitboxes(u: EnemyUnit): void {
    const baseScale = u.archetype === 'heavy_armor' ? 1.22 : 1.1;
    const hitboxScale = this.deps.hitboxScale();
    const widthScale = baseScale * hitboxScale;
    const stanceScale = 1 - 0.22 * u.animCrouchBlend;
    const px = u.position.x;
    const py = u.position.y;
    const pz = u.position.z;

    // Contiguous 3-zone vertical hit volumes with zero gaps:
    // Lower body (legs): 0.00 -> 0.75 * baseScale * stanceScale
    // Upper torso: 0.75 -> 1.45 * baseScale * stanceScale
    // Head sphere: centered at 1.65 * baseScale * stanceScale (radius 0.32 * widthScale spans 1.33..1.97)
    const legTopY = py + 0.75 * baseScale * stanceScale;
    const torsoTopY = py + 1.45 * baseScale * stanceScale;

    u.headPosition.set(px, py + 1.65 * baseScale * stanceScale, pz);
    u.bodyCenter.set(px, (legTopY + torsoTopY) * 0.5, pz);
    u.lowerBodyCenter.set(px, (py + legTopY) * 0.5, pz);

    const torsoHalfW = 0.39 * widthScale;
    u.torsoBoxMin.set(px - torsoHalfW, legTopY, pz - torsoHalfW);
    u.torsoBoxMax.set(px + torsoHalfW, torsoTopY, pz + torsoHalfW);

    const lowerHalfW = 0.35 * widthScale;
    u.lowerBodyBoxMin.set(px - lowerHalfW, py, pz - lowerHalfW);
    u.lowerBodyBoxMax.set(px + lowerHalfW, legTopY, pz + lowerHalfW);
  }

  /**
   * Fills `out` with one pooled target per living unit. Returned targets alias unit-owned
   * vectors, so callers must consume them before the next physics tick mutates those vectors.
   */
  public fillHitscanTargets(
    enemies: readonly EnemyUnit[],
    out: HitscanTarget[],
    onEnemyHit: (unit: EnemyUnit, damage: number, isHeadshot: boolean, killed: boolean) => void
  ): void {
    let slotIdx = 0;
    const hitboxScale = this.deps.hitboxScale();
    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      if (!u.alive) continue;
      const scale = (u.archetype === 'heavy_armor' ? 1.22 : 1.1) * hitboxScale;
      let slot = this._hitscanPool[slotIdx];
      if (!slot) {
        const newSlot: HitscanSlot = {
          unit: null,
          cb: null,
          target: {
            id: u.id,
            kind: 'enemy',
            name: u.displayName,
            alive: true,
            position: u.bodyCenter,
            hitRadius: 0.56 * scale,
            headPosition: u.headPosition,
            headRadius: 0.32 * scale,
            lowerBodyPosition: u.lowerBodyCenter,
            lowerBodyRadius: 0.42 * scale,
            torsoBoxMin: u.torsoBoxMin,
            torsoBoxMax: u.torsoBoxMax,
            lowerBodyBoxMin: u.lowerBodyBoxMin,
            lowerBodyBoxMax: u.lowerBodyBoxMax,
            onHit: (damage, isHeadshot, hitPoint, _hitZone, armorPenetration, _hitDir, impulseWeight) => {
              const cur = newSlot.unit;
              if (!cur) return;
              const killed = this.deps.damageUnit(
                cur,
                damage,
                isHeadshot,
                hitPoint,
                armorPenetration,
                impulseWeight
              );
              newSlot.cb?.(cur, damage, isHeadshot, killed);
            },
          },
        };
        this._hitscanPool.push(newSlot);
        slot = newSlot;
      }
      slot.unit = u;
      slot.cb = onEnemyHit;
      const t = slot.target;
      t.id = u.id;
      t.name = u.displayName;
      t.alive = u.alive;
      t.position = u.bodyCenter;
      t.hitRadius = 0.56 * scale;
      t.headPosition = u.headPosition;
      t.headRadius = 0.32 * scale;
      t.lowerBodyPosition = u.lowerBodyCenter;
      t.lowerBodyRadius = 0.42 * scale;
      t.torsoBoxMin = u.torsoBoxMin;
      t.torsoBoxMax = u.torsoBoxMax;
      t.lowerBodyBoxMin = u.lowerBodyBoxMin;
      t.lowerBodyBoxMax = u.lowerBodyBoxMax;
      out.push(t);
      slotIdx++;
    }
  }

  /** Detaches pooled targets from live units so a stale target can never dispatch a hit. */
  public reset(): void {
    for (let i = 0; i < this._hitscanPool.length; i++) {
      this._hitscanPool[i].unit = null;
      this._hitscanPool[i].cb = null;
      this._hitscanPool[i].target.alive = false;
      this._hitscanPool[i].target.position = this._deadTargetOrigin;
      this._hitscanPool[i].target.headPosition = this._deadTargetOrigin;
      this._hitscanPool[i].target.lowerBodyPosition = this._deadTargetOrigin;
      this._hitscanPool[i].target.torsoBoxMin = undefined;
      this._hitscanPool[i].target.torsoBoxMax = undefined;
      this._hitscanPool[i].target.lowerBodyBoxMin = undefined;
      this._hitscanPool[i].target.lowerBodyBoxMax = undefined;
    }
  }
}
