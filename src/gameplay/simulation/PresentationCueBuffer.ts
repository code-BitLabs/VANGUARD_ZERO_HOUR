import type { HitKind, KillFeedItem } from '@/src/schemas/events.schema';

export interface VfxCue {
  kind: string;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  scale: number;
  extraId?: string;
}

export interface AudioCue {
  soundId: string;
  spatial: boolean;
  x: number;
  y: number;
  z: number;
  priority: number;
  volume: number;
  detuneSemitones: number;
}

export interface UiFeedCue {
  kind: 'kill_feed' | 'hit_feedback' | 'alert' | 'subtitle';
  text?: string;
  durationSec?: number;
  isHeadshot?: boolean;
  isKill?: boolean;
  damage?: number;
  hitKind?: HitKind;
  killFeedItem?: KillFeedItem;
}

/**
 * Pre-allocated multi-channel ring buffer separating headless deterministic simulation
 * from rendering, WebAudio synthesis, and React/Zustand dispatch.
 * Guarantees zero heap allocation per tick.
 */
export class PresentationCueBuffer {
  // VFX Channel: ring buffer with oldest-overwrite & drop telemetry
  private readonly vfxSlots: VfxCue[];
  private vfxHead = 0;
  private vfxCount = 0;
  private droppedVfxCount = 0;

  // Audio Channel: priority & spatial coalescing
  private readonly audioSlots: AudioCue[];
  private audioCount = 0;
  private coalescedAudioCount = 0;

  // UI Feed Channel: 32 items with explicit reference clearing
  private readonly uiSlots: UiFeedCue[];
  private uiCount = 0;

  constructor(
    public readonly vfxCapacity: number = 128,
    public readonly audioCapacity: number = 48,
    public readonly uiCapacity: number = 32
  ) {
    this.vfxSlots = new Array(vfxCapacity);
    for (let i = 0; i < vfxCapacity; i++) {
      this.vfxSlots[i] = {
        kind: '',
        x: 0,
        y: 0,
        z: 0,
        dx: 0,
        dy: 0,
        dz: 0,
        scale: 1,
      };
    }

    this.audioSlots = new Array(audioCapacity);
    for (let i = 0; i < audioCapacity; i++) {
      this.audioSlots[i] = {
        soundId: '',
        spatial: false,
        x: 0,
        y: 0,
        z: 0,
        priority: 5,
        volume: 1,
        detuneSemitones: 0,
      };
    }

    this.uiSlots = new Array(uiCapacity);
    for (let i = 0; i < uiCapacity; i++) {
      this.uiSlots[i] = {
        kind: 'hit_feedback',
      };
    }
  }

  public pushVfx(
    kind: string,
    x: number,
    y: number,
    z: number,
    dx: number = 0,
    dy: number = 1,
    dz: number = 0,
    scale: number = 1,
    extraId?: string
  ): boolean {
    let slotIdx: number;
    if (this.vfxCount < this.vfxCapacity) {
      slotIdx = (this.vfxHead + this.vfxCount) % this.vfxCapacity;
      this.vfxCount++;
    } else {
      // Buffer full: overwrite oldest slot to prioritize fresh high-cadence visuals
      slotIdx = this.vfxHead;
      this.vfxHead = (this.vfxHead + 1) % this.vfxCapacity;
      this.droppedVfxCount++;
    }

    const slot = this.vfxSlots[slotIdx];
    slot.kind = kind;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.dx = dx;
    slot.dy = dy;
    slot.dz = dz;
    slot.scale = scale;
    slot.extraId = extraId;
    return true;
  }

  public pushAudio2D(
    soundId: string,
    priority: number = 5,
    volume: number = 1,
    detuneSemitones: number = 0
  ): boolean {
    // 2D Audio Coalescing: merge identical sound in same tick to prevent acoustic phase tearing
    for (let i = 0; i < this.audioCount; i++) {
      const existing = this.audioSlots[i];
      if (!existing.spatial && existing.soundId === soundId) {
        existing.volume = Math.max(existing.volume, volume);
        existing.priority = Math.min(existing.priority, priority);
        this.coalescedAudioCount++;
        return true;
      }
    }

    if (this.audioCount >= this.audioCapacity) return false;
    const slot = this.audioSlots[this.audioCount++];
    slot.soundId = soundId;
    slot.spatial = false;
    slot.x = 0;
    slot.y = 0;
    slot.z = 0;
    slot.priority = priority;
    slot.volume = volume;
    slot.detuneSemitones = detuneSemitones;
    return true;
  }

  public pushAudioSpatial(
    soundId: string,
    x: number,
    y: number,
    z: number,
    priority: number = 5,
    volume: number = 1,
    detuneSemitones: number = 0
  ): boolean {
    // Spatial Audio Coalescing: (soundId, 4m spatial bucket)
    const bucketX = Math.floor(x * 0.25);
    const bucketZ = Math.floor(z * 0.25);

    for (let i = 0; i < this.audioCount; i++) {
      const existing = this.audioSlots[i];
      if (existing.spatial && existing.soundId === soundId) {
        const otherBucketX = Math.floor(existing.x * 0.25);
        const otherBucketZ = Math.floor(existing.z * 0.25);
        if (bucketX === otherBucketX && bucketZ === otherBucketZ) {
          existing.volume = Math.max(existing.volume, volume);
          existing.priority = Math.min(existing.priority, priority);
          this.coalescedAudioCount++;
          return true;
        }
      }
    }

    if (this.audioCount >= this.audioCapacity) return false;
    const slot = this.audioSlots[this.audioCount++];
    slot.soundId = soundId;
    slot.spatial = true;
    slot.x = x;
    slot.y = y;
    slot.z = z;
    slot.priority = priority;
    slot.volume = volume;
    slot.detuneSemitones = detuneSemitones;
    return true;
  }

  public pushUiHit(
    isHeadshot: boolean,
    isKill: boolean,
    damage: number,
    hitKind: HitKind
  ): boolean {
    if (this.uiCount >= this.uiCapacity) return false;
    const slot = this.uiSlots[this.uiCount++];
    slot.kind = 'hit_feedback';
    slot.isHeadshot = isHeadshot;
    slot.isKill = isKill;
    slot.damage = damage;
    slot.hitKind = hitKind;
    slot.text = undefined;
    slot.durationSec = undefined;
    slot.killFeedItem = undefined;
    return true;
  }

  public pushUiKillFeed(item: KillFeedItem): boolean {
    if (this.uiCount >= this.uiCapacity) return false;
    const slot = this.uiSlots[this.uiCount++];
    slot.kind = 'kill_feed';
    slot.killFeedItem = item;
    slot.text = undefined;
    slot.durationSec = undefined;
    slot.isHeadshot = undefined;
    slot.isKill = undefined;
    slot.damage = undefined;
    slot.hitKind = undefined;
    return true;
  }

  public pushUiAlert(text: string, durationSec: number = 3.0): boolean {
    if (this.uiCount >= this.uiCapacity) return false;
    const slot = this.uiSlots[this.uiCount++];
    slot.kind = 'alert';
    slot.text = text;
    slot.durationSec = durationSec;
    slot.killFeedItem = undefined;
    slot.isHeadshot = undefined;
    slot.isKill = undefined;
    slot.damage = undefined;
    slot.hitKind = undefined;
    return true;
  }

  public pushUiSubtitle(text: string, durationSec: number = 3.5): boolean {
    if (this.uiCount >= this.uiCapacity) return false;
    const slot = this.uiSlots[this.uiCount++];
    slot.kind = 'subtitle';
    slot.text = text;
    slot.durationSec = durationSec;
    slot.killFeedItem = undefined;
    slot.isHeadshot = undefined;
    slot.isKill = undefined;
    slot.damage = undefined;
    slot.hitKind = undefined;
    return true;
  }

  public drainVfx(handler: (cue: VfxCue) => void): number {
    const count = this.vfxCount;
    for (let i = 0; i < count; i++) {
      const idx = (this.vfxHead + i) % this.vfxCapacity;
      handler(this.vfxSlots[idx]);
    }
    this.vfxHead = 0;
    this.vfxCount = 0;
    return count;
  }

  public drainAudio(handler: (cue: AudioCue) => void): number {
    const count = this.audioCount;
    for (let i = 0; i < count; i++) {
      handler(this.audioSlots[i]);
    }
    this.audioCount = 0;
    return count;
  }

  public drainUi(handler: (cue: UiFeedCue) => void): number {
    const count = this.uiCount;
    for (let i = 0; i < count; i++) {
      const slot = this.uiSlots[i];
      handler(slot);
      // Explicit reference clearing to prevent GC pressure from held string & object references
      slot.killFeedItem = undefined;
      slot.text = undefined;
    }
    this.uiCount = 0;
    return count;
  }

  public clear(): void {
    this.vfxHead = 0;
    this.vfxCount = 0;
    this.audioCount = 0;
    this.uiCount = 0;
    for (let i = 0; i < this.uiCapacity; i++) {
      this.uiSlots[i].killFeedItem = undefined;
      this.uiSlots[i].text = undefined;
    }
  }

  public getDroppedVfxCount(): number {
    return this.droppedVfxCount;
  }

  public getCoalescedAudioCount(): number {
    return this.coalescedAudioCount;
  }

  public resetTelemetryCounters(): void {
    this.droppedVfxCount = 0;
    this.coalescedAudioCount = 0;
  }

  public get counts(): { vfx: number; audio: number; ui: number } {
    return {
      vfx: this.vfxCount,
      audio: this.audioCount,
      ui: this.uiCount,
    };
  }
}
