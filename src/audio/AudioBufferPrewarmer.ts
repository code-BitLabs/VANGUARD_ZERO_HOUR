import type { SoundId } from './SfxSynthesizer';

export interface AudioBufferPrewarmerDeps {
  isReady(): boolean;
  hasBuffer(id: SoundId): boolean;
  buildBuffer(id: SoundId): void;
}

/**
 * Time-sliced buffer prewarming queue.
 *
 * Owns the pending queue and the slice timer. Buffer construction and cache
 * lookup stay with the audio engine through injected callbacks, so this class
 * has no Web Audio dependency and can be tested in isolation.
 */
export class AudioBufferPrewarmer {
  private queue: SoundId[] = [];
  private timerId: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly deps: AudioBufferPrewarmerDeps) {}

  public schedule(prioritySounds: readonly SoundId[]): void {
    if (!this.deps.isReady()) return;
    const queued = new Set(this.queue);
    for (let i = 0; i < prioritySounds.length; i++) {
      const id = prioritySounds[i];
      if (!this.deps.hasBuffer(id) && !queued.has(id)) {
        this.queue.push(id);
        queued.add(id);
      }
    }
    if (this.queue.length === 0 || this.timerId !== null) return;
    this.timerId = globalThis.setTimeout(this.runSlice, 16);
  }

  public prewarmSync(ids: readonly SoundId[]): number {
    if (!this.deps.isReady()) return 0;
    let built = 0;
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      if (!this.deps.hasBuffer(id)) {
        this.deps.buildBuffer(id);
        built++;
      }
    }
    return built;
  }

  public cancel(): void {
    if (this.timerId !== null) {
      globalThis.clearTimeout(this.timerId);
    }
    this.timerId = null;
    this.queue.length = 0;
  }

  public getPendingCount(): number {
    return this.queue.length;
  }

  private readonly runSlice = (): void => {
    this.timerId = null;
    if (!this.deps.isReady() || this.queue.length === 0) return;
    this.pumpSlice(3.5);
    if (this.queue.length > 0) {
      this.timerId = globalThis.setTimeout(this.runSlice, 16);
    }
  };

  private pumpSlice(budgetMs: number): void {
    if (!this.deps.isReady()) {
      this.queue.length = 0;
      return;
    }
    const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    while (this.queue.length > 0) {
      const id = this.queue.shift()!;
      if (!this.deps.hasBuffer(id)) {
        this.deps.buildBuffer(id);
      }
      const elapsed = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs;
      if (elapsed >= budgetMs) break;
    }
  }
}
