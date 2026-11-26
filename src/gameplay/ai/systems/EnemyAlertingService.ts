import * as THREE from 'three';
import { AudioManager } from '@/src/audio/AudioManager';
import { AUTHORITATIVE_COMBAT_CONFIG } from '@/src/schemas/combat.schema';
import type { IncomingThreatWarning } from '@/src/schemas/events.schema';
import type { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import type { PlayerController } from '@/src/gameplay/player/PlayerController';
import type { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import type { EnemyUnit } from '../EnemyTypes';

export type EnemyBarkKind = 'enemy_bark_flank' | 'enemy_bark_frag';

/** Minimum spacing between audible squad barks so simultaneous units do not stack the cue. */
const TACTICAL_BARK_COOLDOWN_MS = 2400;

/** Throttle baseline restored on mission clear so a checkpoint restart can bark immediately. */
const TACTICAL_BARK_INITIAL_MS = -4000;

/** Host services the alerting layer needs; supplied once by the EnemyManager orchestrator. */
export interface EnemyAlertingDeps {
  readonly projectiles: ProjectileManager;
  readonly audio: AudioManager;
  readonly telemetry: CombatTelemetryRecorder | null;
}

/**
 * Owns hostile threat acquisition and external stimulus propagation for the enemy registry.
 *
 * Two directions of awareness live here:
 * - Inbound acquisition: which live threat (frag grenade, sniper/rocket telegraph) is most urgent
 *   for the player HUD, resolved from projectile and unit state only.
 * - Outbound propagation: world stimuli (searchlight sweep, bullet-impact acoustics) push nearby
 *   unaware/suspicious units into INVESTIGATING at the stimulus site without leaking shooter origin.
 *
 * The registry itself stays with EnemyManager; every method takes the live unit array so no
 * per-tick copy or back-reference is needed.
 */
export class EnemyAlertingService {
  private lastTacticalBarkMs = TACTICAL_BARK_INITIAL_MS;

  constructor(private readonly deps: EnemyAlertingDeps) {}

  /**
   * Restores the pre-mission throttle baseline. Telemetry elapsed is zeroed on a checkpoint
   * restart, so a stale bark timestamp would keep the next attempt muted for a whole run.
   */
  public reset(): void {
    this.lastTacticalBarkMs = TACTICAL_BARK_INITIAL_MS;
  }

  /**
   * Alerts unaware/suspicious enemies near a world event (e.g. sweeping searchlight spotting the player).
   */
  public alertSquadsNearPosition(
    enemies: readonly EnemyUnit[],
    pos: THREE.Vector3,
    radius: number,
    nowSec: number
  ): number {
    let alerted = 0;
    const rSq = radius * radius;
    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      if (!u.alive) continue;
      const dx = u.position.x - pos.x;
      const dz = u.position.z - pos.z;
      if (dx * dx + dz * dz > rSq) continue;
      u.initialGraceTimerSec = 0;
      if (!u.lastKnownPosition) u.lastKnownPosition = new THREE.Vector3();
      u.lastKnownPosition.copy(pos);
      u.lkpTimestampSec = nowSec;
      if (u.state === 'UNAWARE' || u.state === 'SUSPICIOUS') {
        u.state = 'INVESTIGATING';
        u.stateTimerSec = AUTHORITATIVE_COMBAT_CONFIG.investigateDurationSec;
        alerted++;
      }
    }
    return alerted;
  }

  /**
   * Alerts nearby unaware/suspicious enemies to investigate a distinct bullet-impact surface sound
   * without leaking the player's position (keeps gunshot, mechanical, and impact acoustics separate).
   */
  public notifyBulletImpactSound(
    enemies: readonly EnemyUnit[],
    impactPoint: THREE.Vector3,
    radiusMeters: number
  ): number {
    if (radiusMeters <= 0) return 0;
    const nowSec = this.deps.telemetry?.getElapsedSec() ?? 0;
    let alerted = 0;
    const rSq = radiusMeters * radiusMeters;
    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      if (!u.alive) continue;
      if (u.state !== 'UNAWARE' && u.state !== 'SUSPICIOUS') continue;
      const dx = u.position.x - impactPoint.x;
      const dy = u.position.y - impactPoint.y;
      const dz = u.position.z - impactPoint.z;
      if (dx * dx + dy * dy + dz * dz > rSq) continue;
      const prev = u.state;
      u.state = 'INVESTIGATING';
      u.stateTimerSec = AUTHORITATIVE_COMBAT_CONFIG.investigateDurationSec;
      if (!u.lastKnownPosition) u.lastKnownPosition = new THREE.Vector3();
      u.lastKnownPosition.copy(impactPoint);
      u.lkpTimestampSec = nowSec;
      this.deps.telemetry?.recordStateTransition(u.id, u.squadId, 'ground', prev, 'INVESTIGATING');
      alerted++;
    }
    return alerted;
  }

  public tryPlayTacticalBark(kind: EnemyBarkKind, pos: THREE.Vector3): void {
    const nowMs = (this.deps.telemetry?.getElapsedSec() ?? 0) * 1000;
    if (nowMs - this.lastTacticalBarkMs < TACTICAL_BARK_COOLDOWN_MS) return;
    this.lastTacticalBarkMs = nowMs;
    this.deps.audio.playSpatial(kind, pos.x, pos.y + 1.55, pos.z, 6, 0.62);
  }

  public getActiveThreatWarning(
    enemies: readonly EnemyUnit[],
    player: PlayerController
  ): IncomingThreatWarning | null {
    // Hostile live grenade near the player takes top urgency so the player can displace from cover
    const liveGrenade = this.deps.projectiles.getNearestHostileGrenade(player.position, 11.5);
    if (liveGrenade) {
      return {
        kind: 'grenade',
        label: `INCOMING FRAG GRENADE (${Math.max(1, Math.round(liveGrenade.distanceM))}m) — MOVE`,
        progress: Number(liveGrenade.progress.toFixed(2)),
        angleRad: player.computeRelativeThreatAngle(liveGrenade.x, liveGrenade.z),
      };
    }

    let bestUnit: EnemyUnit | null = null;
    let bestProgress = -1;

    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      if (!u.alive || !u.telegraphKind || u.telegraphDurationSec <= 0 || u.telegraphTimerSec <= 0) {
        continue;
      }
      const progress = Math.min(
        1,
        Math.max(0, 1 - u.telegraphTimerSec / Math.max(0.05, u.telegraphDurationSec))
      );
      if (progress > bestProgress) {
        bestProgress = progress;
        bestUnit = u;
      }
    }

    if (!bestUnit || !bestUnit.telegraphKind) return null;

    return {
      kind: bestUnit.telegraphKind,
      label:
        bestUnit.telegraphKind === 'sniper'
          ? 'SNIPER LASER LOCK — TAKE COVER'
          : 'INCOMING RPG LOCK — EVADE',
      progress: Number(bestProgress.toFixed(2)),
      angleRad: player.computeRelativeThreatAngle(bestUnit.position.x, bestUnit.position.z),
    };
  }
}
