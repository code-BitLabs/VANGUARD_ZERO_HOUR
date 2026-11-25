import { SettingsBundle } from '@/src/schemas/settings.schema';
import { SettingsManager } from './SettingsManager';

/**
 * SettingsDraftBuffer: Trailing-edge debounce buffer for settings persistence.
 * Coalesces high-frequency slider, touch-drag, and HUD-editor adjustments to prevent
 * synchronous localStorage I/O thrashing during active interactions, while guaranteeing
 * immediate flush on unmount or lifecycle teardown.
 *
 * Concurrency Safety: Accumulates category patches and merges them against the latest
 * loaded/cached settings state on flush, preventing clobbering of synchronous audio or
 * external category updates.
 */
export class SettingsDraftBuffer {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pendingBundle: SettingsBundle | null = null;
  private pendingPatches: Partial<Omit<SettingsBundle, 'version'>> | null = null;
  private readonly debounceDelayMs: number;

  constructor(debounceDelayMs = 180) {
    this.debounceDelayMs = debounceDelayMs;
  }

  public hasPendingDraft(): boolean {
    return this.pendingBundle !== null || this.pendingPatches !== null || this.timer !== null;
  }

  public scheduleSave(bundle: SettingsBundle): void {
    this.pendingBundle = bundle;
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.flushNow();
    }, this.debounceDelayMs);
  }

  public schedulePatch(patch: Partial<Omit<SettingsBundle, 'version'>>): void {
    if (!this.pendingPatches) {
      this.pendingPatches = {};
    }
    for (const [key, val] of Object.entries(patch)) {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        const existing = (this.pendingPatches as Record<string, unknown>)[key];
        (this.pendingPatches as Record<string, unknown>)[key] = {
          ...(typeof existing === 'object' && existing !== null ? existing : {}),
          ...val,
        };
      } else if (val !== undefined) {
        (this.pendingPatches as Record<string, unknown>)[key] = val;
      }
    }
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.flushNow();
    }, this.debounceDelayMs);
  }

  public flushNow(): boolean {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const latest = SettingsManager.getCachedOrLoad();
    let changed = false;
    let nextBundle: SettingsBundle = { ...latest };

    if (this.pendingBundle) {
      const bundle = this.pendingBundle;
      this.pendingBundle = null;
      // Preserve live audio settings if they were modified independently
      nextBundle = {
        ...nextBundle,
        ...bundle,
        audio: latest.audio,
        version: 2,
      };
      changed = true;
    }

    if (this.pendingPatches) {
      const patches = this.pendingPatches;
      this.pendingPatches = null;
      nextBundle = {
        ...nextBundle,
        ...patches,
        version: 2,
      };
      changed = true;
    }

    if (changed) {
      return SettingsManager.save(nextBundle);
    }
    return true;
  }

  public cancel(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pendingBundle = null;
    this.pendingPatches = null;
  }
}

export const defaultSettingsDraftBuffer = new SettingsDraftBuffer(180);
