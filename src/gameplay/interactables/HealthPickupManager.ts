import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import type { ResourceScope } from '@/src/core/ResourceManager';
import type { IResettable } from '@/src/core/contracts/IResettable';
import { VFXPool } from '@/src/effects/VFXPool';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { Difficulty, MapId } from '@/src/schemas/common.schema';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { getDifficultyRecoveryProfile } from './SustainmentTypes';
import { SimulationRng } from '@/src/gameplay/simulation/SimulationRng';
import type {
  HealthPickupVisualKind,
  IHealthPickupPresenter,
  MutableHealthPickupRenderState,
} from '@/src/gameplay/contracts/HealthPickupContracts';

export interface HealthPickupItem {
  id: string;
  source: 'station' | 'drop' | 'map_station';
  sourceEnemyId: string | null;
  position: THREE.Vector3;
  baseY: number;
  healAmount: number;
  armorAmount: number;
  collected: boolean;
  /** Accumulated bob phase (radians); the presenter derives the vertical offset from it. */
  phase: number;
  /** Accumulated yaw (radians); the presenter applies it verbatim. */
  spin: number;
  /** Lifecycle scope the visual must be registered in. */
  scope: ResourceScope;
}

export const HEALTH_PICKUP_RADIUS = 2.25;
export const HEALTH_PICKUP_HEAL_AMOUNT = 35;
export const MAX_ACTIVE_ENEMY_HEALTH_DROPS = 3;

const BOB_RATE_RAD_PER_SEC = 2.8;
const SPIN_RATE_RAD_PER_SEC = 1.65;
const PICKUP_VISUAL_KIND: HealthPickupVisualKind = 'heart';

const MAP_MED_STATION_COORDS: Record<MapId, ReadonlyArray<{ x: number; z: number }>> = {
  warzone_city: [
    { x: -14, z: 36 },
    { x: 16, z: 10 },
    { x: -12, z: -18 },
    { x: 14, z: -48 },
  ],
  desert_base: [
    { x: -12, z: 32 },
    { x: 14, z: 2 },
    { x: -16, z: -26 },
    { x: 12, z: -50 },
  ],
  jungle_zone: [
    { x: -10, z: 38 },
    { x: 15, z: 8 },
    { x: -14, z: -20 },
    { x: 8, z: -46 },
  ],
  industrial_complex: [
    { x: -16, z: 36 },
    { x: 18, z: 6 },
    { x: -14, z: -22 },
    { x: 10, z: -52 },
  ],
};

/**
 * Field health pickup rules: spawn eligibility, drop budget, bob phase, collection and feedback.
 *
 * Visuals live in a rendering-side presenter (see `HealthPickupPresenter`); this manager only owns
 * the authoritative state and pushes it across the boundary once per step. With no presenter
 * attached the simulation still runs — that is the headless path.
 */
export class HealthPickupManager implements IResettable {
  private pickups: HealthPickupItem[] = [];
  private evaluatedEnemyIds = new Set<string>();
  private seq = 0;
  private nearbyFullHealthPrompt: string | null = null;
  private fullHealthSubtitleCooldown = 0;
  public rng: SimulationRng;

  private presenter: IHealthPickupPresenter | null = null;
  /** Grow-only pool of render states, reused so a steady pickup count allocates nothing. */
  private readonly renderStatePool: MutableHealthPickupRenderState[] = [];
  /** Reused batch handed to the presenter; its lifetime never outlives a single `sync` call. */
  private readonly renderBatch: MutableHealthPickupRenderState[] = [];

  constructor(
    private readonly vfx: VFXPool,
    private readonly audio: AudioManager,
    rng?: SimulationRng
  ) {
    this.rng = rng ?? new SimulationRng(0x9e3779b9);
  }

  /**
   * Attaches (or detaches) the rendering presenter. The composition root owns the presenter's
   * lifetime; the manager only pushes state into it.
   */
  public setPresenter(presenter: IHealthPickupPresenter | null): void {
    this.presenter = presenter;
    this.syncPresenter();
  }

  spawnMapMedStations(
    mapId: MapId,
    collision: CollisionWorld,
    scope: ResourceScope,
    difficulty: Difficulty = 'normal'
  ): void {
    const coords = MAP_MED_STATION_COORDS[mapId] ?? MAP_MED_STATION_COORDS.warzone_city;
    const prof = getDifficultyRecoveryProfile(difficulty);
    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      const y = collision.getGroundHeightAt(c.x, c.z);
      this.spawnPickup(
        { x: c.x, y, z: c.z },
        'station',
        scope,
        null,
        prof.pickupHp,
        prof.pickupArmor
      );
    }
  }

  spawnPickup(
    pos: { x: number; y: number; z: number },
    source: 'station' | 'drop' | 'map_station',
    scope: ResourceScope,
    sourceEnemyId: string | null = null,
    healAmount = HEALTH_PICKUP_HEAL_AMOUNT,
    armorAmount = 0
  ): HealthPickupItem {
    const item: HealthPickupItem = {
      id: `heart_pickup_${++this.seq}`,
      source,
      sourceEnemyId,
      position: new THREE.Vector3(pos.x, pos.y, pos.z),
      baseY: pos.y,
      healAmount,
      armorAmount,
      collected: false,
      phase: (this.seq * 1.1) % (Math.PI * 2),
      spin: 0,
      scope,
    };
    this.pickups.push(item);
    this.syncPresenter();
    return item;
  }

  /**
   * Guarantees each enemy is evaluated at most once for a health drop.
   * Respects MAX_ACTIVE_ENEMY_HEALTH_DROPS to prevent farming.
   */
  tryEvaluateEnemyDrop(
    enemy: { id: string; position: { x: number; y: number; z: number }; healthDropEvaluated?: boolean },
    playerHealth: number,
    playerMaxHealth: number,
    scope: ResourceScope,
    deterministicRoll?: number,
    difficulty: Difficulty = 'normal'
  ): boolean {
    if (enemy.healthDropEvaluated || this.evaluatedEnemyIds.has(enemy.id)) {
      return false;
    }
    enemy.healthDropEvaluated = true;
    this.evaluatedEnemyIds.add(enemy.id);

    const activeDrops = this.getActiveDropCount();
    if (activeDrops >= MAX_ACTIVE_ENEMY_HEALTH_DROPS) {
      return false;
    }

    // Balanced drop rate: higher chance when player is damaged (< 85% HP), modest baseline otherwise
    const dropChance =
      playerHealth < playerMaxHealth * 0.55
        ? 0.55
        : playerHealth < playerMaxHealth * 0.88
          ? 0.35
          : 0.2;
    const roll = deterministicRoll !== undefined ? deterministicRoll : this.rng.next();
    if (roll > dropChance) {
      return false;
    }

    const prof = getDifficultyRecoveryProfile(difficulty);
    this.spawnPickup(
      { x: enemy.position.x, y: enemy.position.y, z: enemy.position.z },
      'drop',
      scope,
      enemy.id,
      prof.pickupHp,
      prof.pickupArmor
    );
    return true;
  }

  update(
    dt: number,
    player: PlayerController,
    inVehicle: boolean,
    onAlert?: (msg: string, dur: number) => void,
    onSubtitle?: (msg: string, dur: number) => void,
    onPickupCollected?: (healedAmount: number) => void
  ): void {
    this.nearbyFullHealthPrompt = null;
    if (this.fullHealthSubtitleCooldown > 0) {
      this.fullHealthSubtitleCooldown = Math.max(0, this.fullHealthSubtitleCooldown - dt);
    }
    const radiusSq = HEALTH_PICKUP_RADIUS * HEALTH_PICKUP_RADIUS;

    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (p.collected) continue;

      // Animation is simulation state: the presenter only turns it into transforms.
      p.phase += dt * BOB_RATE_RAD_PER_SEC;
      p.spin += dt * SPIN_RATE_RAD_PER_SEC;

      if (!player.alive || inVehicle) continue;

      const dx = player.position.x - p.position.x;
      const dz = player.position.z - p.position.z;
      const dy = Math.abs(player.position.y - p.position.y);
      const horizDistSq = dx * dx + dz * dz;

      if (horizDistSq <= radiusSq && dy <= 2.4) {
        const needsHp = player.health < player.maxHealth - 0.01;
        const needsArmor = p.armorAmount > 0 && player.armor < player.maxArmor * 0.85;
        if (needsHp || needsArmor) {
          const healed = needsHp ? player.heal(p.healAmount) : 0;
          const armorRec = p.armorAmount > 0 ? player.restoreHealthAndArmor(0, p.armorAmount).armorAdded : 0;
          const actualHealed = needsHp ? Math.max(1, Math.round(healed)) : 0;
          p.collected = true;
          this.vfx.spawnImpact(p.position.x, p.position.y + 0.9, p.position.z, 'metal');
          this.audio.play2D('ui_click', 6, 0.65);
          onPickupCollected?.(actualHealed);
          const armTag = armorRec > 0 ? ` · +${armorRec} ARM` : '';
          onAlert?.(
            `FIELD MEDKIT COLLECTED: ${actualHealed > 0 ? `+${actualHealed} HP` : ''}${armTag} (${Math.round(player.health)}/${player.maxHealth} HP)`,
            2.4
          );
        } else {
          const maxHp = Math.round(player.maxHealth);
          this.nearbyFullHealthPrompt = `HEART MEDKIT NEARBY — HEALTH FULL (${maxHp}/${maxHp})`;
          if (this.fullHealthSubtitleCooldown <= 0) {
            this.fullHealthSubtitleCooldown = 3.2;
            onSubtitle?.(
              `MEDKIT: Health already full (${maxHp}/${maxHp}) — saved for combat recovery.`,
              2.4
            );
          }
        }
      }
    }

    this.syncPresenter();
  }

  getNearbyFullHealthPrompt(): string | null {
    return this.nearbyFullHealthPrompt;
  }

  getActivePickups(): readonly HealthPickupItem[] {
    return this.pickups.filter((p) => !p.collected);
  }

  getActiveCount(): number {
    let count = 0;
    for (let i = 0; i < this.pickups.length; i++) {
      if (!this.pickups[i].collected) count++;
    }
    return count;
  }

  getActiveDropCount(): number {
    let count = 0;
    for (let i = 0; i < this.pickups.length; i++) {
      if (!this.pickups[i].collected && this.pickups[i].source === 'drop') {
        count++;
      }
    }
    return count;
  }

  getActiveEnemyDropCount(): number {
    return this.getActiveDropCount();
  }

  public reset(): void {
    this.clear();
  }

  clear(): void {
    this.pickups.length = 0;
    this.evaluatedEnemyIds.clear();
    this.nearbyFullHealthPrompt = null;
    this.fullHealthSubtitleCooldown = 0;
    // An empty batch tells the presenter to release every visual (and the shared geometry) it owns.
    this.syncPresenter();
  }

  /** Builds the per-tick render batch in reusable storage and hands it to the presenter. */
  private syncPresenter(): void {
    const presenter = this.presenter;
    if (!presenter) return;

    let used = 0;
    for (let i = 0; i < this.pickups.length; i++) {
      const p = this.pickups[i];
      if (p.collected) continue;
      let state = this.renderStatePool[used];
      if (!state) {
        state = {
          id: '',
          kind: PICKUP_VISUAL_KIND,
          resourceScope: p.scope,
          x: 0,
          y: 0,
          z: 0,
          bobPhase: 0,
          spin: 0,
        };
        this.renderStatePool[used] = state;
      }
      state.id = p.id;
      state.kind = PICKUP_VISUAL_KIND;
      state.resourceScope = p.scope;
      state.x = p.position.x;
      state.y = p.position.y;
      state.z = p.position.z;
      state.bobPhase = p.phase;
      state.spin = p.spin;
      this.renderBatch[used] = state;
      used++;
    }
    this.renderBatch.length = used;
    presenter.sync(this.renderBatch);
  }
}
