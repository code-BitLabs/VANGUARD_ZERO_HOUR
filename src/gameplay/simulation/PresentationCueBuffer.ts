import type { HitKind, KillFeedItem } from '@/src/schemas/events.schema';

export interface UiFeedCue {
  kind: 'kill_feed' | 'hit_feedback' | 'alert' | 'subtitle' | 'damage_arc' | 'damage_number';
  text?: string;
  durationSec?: number;
  isHeadshot?: boolean;
  isKill?: boolean;
  damage?: number;
  hitKind?: HitKind;
  killFeedItem?: KillFeedItem;
  /** Relative yaw (rad) of the incoming damage source; only set for `damage_arc` cues. */
  angleRad?: number;
  /** 0..1 severity of the incoming hit; only set for `damage_arc` cues. */
  intensity?: number;
  /** World-space impact position; only set for `damage_number` cues. */
  wx?: number;
  wy?: number;
  wz?: number;
}

/**
 * Pre-allocated UI feed ring buffer separating headless deterministic simulation from
 * React/Zustand dispatch.
 *
 * Only UI cues travel this path. VFX and audio are emitted as direct `VFXPool` and
 * `AudioManager` calls from the systems that own them, so the former VFX and audio channels
 * had no production producer and were drained empty on every frame.
 *
 * Guarantees zero heap allocation per tick.
 */
export class PresentationCueBuffer {
  // UI Feed Channel: 32 items with explicit reference clearing
  private readonly uiSlots: UiFeedCue[];
  private uiCount = 0;

  constructor(public readonly uiCapacity: number = 32) {
    this.uiSlots = new Array(uiCapacity);
    for (let i = 0; i < uiCapacity; i++) {
      this.uiSlots[i] = {
        kind: 'hit_feedback',
      };
    }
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
    slot.angleRad = undefined;
    slot.intensity = undefined;
    slot.wx = undefined;
    slot.wy = undefined;
    slot.wz = undefined;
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
    slot.angleRad = undefined;
    slot.intensity = undefined;
    slot.wx = undefined;
    slot.wy = undefined;
    slot.wz = undefined;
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
    slot.angleRad = undefined;
    slot.intensity = undefined;
    slot.wx = undefined;
    slot.wy = undefined;
    slot.wz = undefined;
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
    slot.angleRad = undefined;
    slot.intensity = undefined;
    slot.wx = undefined;
    slot.wy = undefined;
    slot.wz = undefined;
    return true;
  }

  /**
   * Directional damage feedback. The player knows the relative angle; this slot carries it to
   * presentation without gameplay importing the UI store.
   */
  public pushUiDamageArc(angleRad: number, intensity: number): boolean {
    if (this.uiCount >= this.uiCapacity) return false;
    const slot = this.uiSlots[this.uiCount++];
    slot.kind = 'damage_arc';
    slot.angleRad = angleRad;
    slot.intensity = intensity;
    slot.text = undefined;
    slot.durationSec = undefined;
    slot.isHeadshot = undefined;
    slot.isKill = undefined;
    slot.damage = undefined;
    slot.hitKind = undefined;
    slot.killFeedItem = undefined;
    slot.wx = undefined;
    slot.wy = undefined;
    slot.wz = undefined;
    return true;
  }

  /**
   * Floating damage readout. The world projects this once at spawn on the presentation side; the
   * cue carries only the impact position so simulation never touches the camera.
   */
  public pushUiDamageNumber(
    wx: number,
    wy: number,
    wz: number,
    damage: number,
    isHeadshot: boolean
  ): boolean {
    if (this.uiCount >= this.uiCapacity) return false;
    const slot = this.uiSlots[this.uiCount++];
    slot.kind = 'damage_number';
    slot.wx = wx;
    slot.wy = wy;
    slot.wz = wz;
    slot.damage = damage;
    slot.isHeadshot = isHeadshot;
    slot.text = undefined;
    slot.durationSec = undefined;
    slot.isKill = undefined;
    slot.hitKind = undefined;
    slot.killFeedItem = undefined;
    slot.angleRad = undefined;
    slot.intensity = undefined;
    return true;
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
    this.uiCount = 0;
    for (let i = 0; i < this.uiCapacity; i++) {
      this.uiSlots[i].killFeedItem = undefined;
      this.uiSlots[i].text = undefined;
    }
  }

  public get counts(): { ui: number } {
    return {
      ui: this.uiCount,
    };
  }
}
