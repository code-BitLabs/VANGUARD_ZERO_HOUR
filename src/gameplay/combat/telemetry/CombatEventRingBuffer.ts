import type {
  CombatEventRecord,
  DamageTelemetryRecord,
  DestructionTelemetryRecord,
  DiagnosticWarning,
  ExplosionTelemetryRecord,
  ShotTelemetryRecord,
} from '@/src/core/contracts/telemetry';

/**
 * Bounded, insertion-ordered storage for combat telemetry records.
 *
 * Owns the fixed-size rings and their monotonic sequence counters only.
 * Aggregation and snapshot shaping live in `CombatMetricsAggregator` / the recorder.
 */
export class CombatEventRingBuffer {
  public static readonly MAX_EVENTS = 500;
  public static readonly MAX_SHOTS = 256;
  public static readonly MAX_DAMAGE_RECORDS = 192;
  public static readonly MAX_EXPLOSIONS = 96;
  public static readonly MAX_DESTRUCTIONS = 96;

  private seqEvent = 0;
  private seqShot = 0;
  private seqExplosion = 0;

  private events: CombatEventRecord[] = [];
  private shots: ShotTelemetryRecord[] = [];
  private damages: DamageTelemetryRecord[] = [];
  private explosions: ExplosionTelemetryRecord[] = [];
  private destructions: DestructionTelemetryRecord[] = [];
  private warnings: DiagnosticWarning[] = [];

  public reset(): void {
    this.seqEvent = 0;
    this.seqShot = 0;
    this.seqExplosion = 0;
    this.events = [];
    this.shots = [];
    this.damages = [];
    this.explosions = [];
    this.destructions = [];
    this.warnings = [];
  }

  public nextShotId(): number {
    return ++this.seqShot;
  }

  public nextExplosionId(): number {
    return ++this.seqExplosion;
  }

  public appendEvent(record: Omit<CombatEventRecord, 'id'>): number {
    const id = ++this.seqEvent;
    const full: CombatEventRecord = { ...record, id };
    if (this.events.length >= CombatEventRingBuffer.MAX_EVENTS) {
      this.events.shift();
    }
    this.events.push(full);
    return id;
  }

  public appendShot(record: ShotTelemetryRecord): void {
    if (this.shots.length >= CombatEventRingBuffer.MAX_SHOTS) {
      this.shots.shift();
    }
    this.shots.push(record);
  }

  public appendDamage(record: DamageTelemetryRecord): void {
    if (this.damages.length >= CombatEventRingBuffer.MAX_DAMAGE_RECORDS) {
      this.damages.shift();
    }
    this.damages.push(record);
  }

  public appendExplosion(record: ExplosionTelemetryRecord): void {
    if (this.explosions.length >= CombatEventRingBuffer.MAX_EXPLOSIONS) {
      this.explosions.shift();
    }
    this.explosions.push(record);
  }

  public appendDestruction(record: DestructionTelemetryRecord): void {
    if (this.destructions.length >= CombatEventRingBuffer.MAX_DESTRUCTIONS) {
      this.destructions.shift();
    }
    this.destructions.push(record);
  }

  public setWarnings(warnings: DiagnosticWarning[]): void {
    this.warnings = warnings;
  }

  public getLastDamage(): DamageTelemetryRecord | null {
    return this.damages.length > 0 ? this.damages[this.damages.length - 1] : null;
  }

  public getLastFiveDamages(): DamageTelemetryRecord[] {
    return this.damages.slice(-5);
  }

  public getShotsTail(limit: number): ShotTelemetryRecord[] {
    return this.shots.slice(-limit);
  }

  public getEventsNewestFirst(): CombatEventRecord[] {
    return [...this.events].reverse();
  }

  public getDamagesNewestFirst(limit: number): DamageTelemetryRecord[] {
    return [...this.damages].reverse().slice(0, limit);
  }

  public getExplosionsNewestFirst(): ExplosionTelemetryRecord[] {
    return [...this.explosions].reverse();
  }

  public getDestructionsNewestFirst(): DestructionTelemetryRecord[] {
    return [...this.destructions].reverse();
  }

  public getWarnings(): DiagnosticWarning[] {
    return [...this.warnings];
  }

  public getRollingDamage(windowSec: number, nowSec: number): number {
    const cutoff = nowSec - windowSec;
    let sum = 0;
    for (let i = this.damages.length - 1; i >= 0; i--) {
      const record = this.damages[i];
      if (record.timestampSec < cutoff) break;
      sum += record.damage;
    }
    return sum;
  }

  public getBufferCounts(): { events: number; shots: number; damages: number; explosions: number } {
    return {
      events: this.events.length,
      shots: this.shots.length,
      damages: this.damages.length,
      explosions: this.explosions.length,
    };
  }
}
