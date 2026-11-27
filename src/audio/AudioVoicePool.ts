import {
  ORDNANCE_SOUNDS,
  RELOAD_FOLEY_SOUNDS,
  type SoundId,
  WEAPON_SHOT_SOUNDS,
} from './SfxSynthesizer';
import { ignoreSafely } from '@/src/core/safeIgnore';

export type VoiceCategory =
  | 'weapon_player'
  | 'reload_foley'
  | 'combat_spatial'
  | 'ordnance'
  | 'movement'
  | 'ui_hud';

export interface ActiveVoice {
  readonly id: string;
  readonly soundId: SoundId;
  readonly category: VoiceCategory;
  readonly priority: number;
  readonly startedAt: number;
  readonly seq: number;
  readonly stop: () => void;
}

export function classifySoundCategory(id: SoundId, spatial: boolean): VoiceCategory {
  if (RELOAD_FOLEY_SOUNDS.has(id)) return 'reload_foley';
  if (ORDNANCE_SOUNDS.has(id)) return 'ordnance';
  if (WEAPON_SHOT_SOUNDS.has(id)) return spatial ? 'combat_spatial' : 'weapon_player';
  if (id === 'footstep' || id === 'jump' || id === 'engine') return 'movement';
  return spatial ? 'combat_spatial' : 'ui_hud';
}

export function getCategoryConcurrencyLimit(category: VoiceCategory): number {
  switch (category) {
    case 'combat_spatial':
      return 8;
    case 'movement':
      return 4;
    case 'reload_foley':
      return 2;
    case 'ui_hud':
      return 6;
    case 'weapon_player':
      return 10;
    case 'ordnance':
      return 10;
  }
}

export class AudioVoicePool {
  private voices: ActiveVoice[] = [];
  private readonly maxVoices = 32;

  public getVoices(): readonly ActiveVoice[] {
    return this.voices;
  }

  public getActiveVoiceCount(): number {
    return this.voices.length;
  }

  public getMaxVoiceCapacity(): number {
    return this.maxVoices;
  }

  public addVoice(voice: ActiveVoice): void {
    this.voices.push(voice);
  }

  public removeVoice(voiceId: string): void {
    const idx = this.voices.findIndex((v) => v.id === voiceId);
    if (idx !== -1) {
      this.voices.splice(idx, 1);
    }
  }

  /**
   * Deterministic priority & category-cap admission control for the 32-voice pool.
   */
  public ensureVoiceSlot(category: VoiceCategory, priority: number): boolean {
    // 1. Enforce per-category concurrency cap first
    const catCap = getCategoryConcurrencyLimit(category);
    let catCount = 0;
    let weakestCatIdx = -1;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      if (v.category === category) {
        catCount++;
        if (
          weakestCatIdx === -1 ||
          v.priority < this.voices[weakestCatIdx].priority ||
          (v.priority === this.voices[weakestCatIdx].priority &&
            v.seq < this.voices[weakestCatIdx].seq)
        ) {
          weakestCatIdx = i;
        }
      }
    }
    if (catCount >= catCap && weakestCatIdx !== -1) {
      const weakestCat = this.voices[weakestCatIdx];
      if (priority < weakestCat.priority) {
        return false;
      }
      weakestCat.stop();
      this.voices.splice(weakestCatIdx, 1);
    }

    // 2. Enforce global 32-voice pool cap with deterministic tie-breaking (lowest priority, then oldest seq)
    if (this.voices.length >= this.maxVoices) {
      let evictIdx = 0;
      for (let i = 1; i < this.voices.length; i++) {
        const cur = this.voices[i];
        const best = this.voices[evictIdx];
        if (
          cur.priority < best.priority ||
          (cur.priority === best.priority && cur.seq < best.seq)
        ) {
          evictIdx = i;
        }
      }
      const candidate = this.voices[evictIdx];
      if (priority < candidate.priority) {
        return false;
      }
      candidate.stop();
      this.voices.splice(evictIdx, 1);
    }

    return true;
  }

  public cancelCategory(category: VoiceCategory): number {
    let cancelled = 0;
    for (let i = this.voices.length - 1; i >= 0; i--) {
      if (this.voices[i].category === category) {
        this.voices[i].stop();
        this.voices.splice(i, 1);
        cancelled++;
      }
    }
    return cancelled;
  }

  public clear(): void {
    for (let i = 0; i < this.voices.length; i++) {
      try {
        this.voices[i].stop();
      } catch (error) {
        // Teardown must reach every voice even when one node is already dead.
        ignoreSafely('audio:voice-stop-teardown', error);
      }
    }
    this.voices.length = 0;
  }
}
