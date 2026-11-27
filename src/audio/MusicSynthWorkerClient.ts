import { MusicTrackMetadata, synthesizeMusicTrackPcm } from './MusicCatalog';
import type { AudioSynthWorkerResponse } from '@/src/workers/audioSynth.worker';
import { ignoreSafely } from '@/src/core/safeIgnore';

interface PendingSynthJob {
  timerId: ReturnType<typeof setTimeout>;
  track: MusicTrackMetadata;
  sampleRate: number;
  resolve: (result: { left: Float32Array; right: Float32Array; sampleRate: number }) => void;
  reject: (err: Error) => void;
}

/**
 * Off-thread procedural music synthesizer client.
 * - Lazily spawns `audioSynth.worker.ts` in browser runtimes so 32s stereo DSP never blocks combat frames.
 * - Transfers Float32Array PCM buffers with O(1) zero-copy ownership transfer.
 * - Falls back cleanly to deterministic synchronous synthesis in headless/Node environments or upon worker failure.
 */
export class MusicSynthWorkerClient {
  private worker: Worker | null = null;
  private workerFailed = false;
  private nextRequestId = 1;
  private readonly pending = new Map<number, PendingSynthJob>();

  public async synthesizeTrackBuffer(
    ctx: Pick<AudioContext, 'createBuffer' | 'sampleRate'>,
    track: MusicTrackMetadata
  ): Promise<AudioBuffer> {
    const targetRate = ctx.sampleRate || 22050;
    const pcm = await this.synthesizePcm(track, targetRate);
    const buffer = ctx.createBuffer(2, pcm.left.length, pcm.sampleRate);
    buffer.getChannelData(0).set(pcm.left);
    buffer.getChannelData(1).set(pcm.right);
    return buffer;
  }

  public async synthesizePcm(
    track: MusicTrackMetadata,
    sampleRate = 22050
  ): Promise<{ left: Float32Array; right: Float32Array; sampleRate: number }> {
    const worker = this.ensureWorker();
    if (!worker) {
      const pcm = synthesizeMusicTrackPcm(track, sampleRate);
      return { left: pcm.left, right: pcm.right, sampleRate: pcm.sampleRate };
    }

    const requestId = this.nextRequestId++;
    return new Promise((resolve, reject) => {
      const timerId = setTimeout(() => {
        const job = this.pending.get(requestId);
        if (!job) return;
        this.pending.delete(requestId);
        this.workerFailed = true;
        this.terminateWorker();
        try {
          const pcm = synthesizeMusicTrackPcm(track, sampleRate);
          resolve({ left: pcm.left, right: pcm.right, sampleRate: pcm.sampleRate });
        } catch (e) {
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      }, 3500);

      this.pending.set(requestId, { timerId, track, sampleRate, resolve, reject });
      try {
        worker.postMessage({ requestId, track, sampleRate });
      } catch {
        clearTimeout(timerId);
        this.pending.delete(requestId);
        this.workerFailed = true;
        this.terminateWorker();
        const pcm = synthesizeMusicTrackPcm(track, sampleRate);
        resolve({ left: pcm.left, right: pcm.right, sampleRate: pcm.sampleRate });
      }
    });
  }

  private ensureWorker(): Worker | null {
    if (this.workerFailed) return null;
    if (this.worker) return this.worker;
    if (typeof Worker === 'undefined') return null;

    try {
      const w = new Worker(new URL('../workers/audioSynth.worker.ts', import.meta.url), {
        type: 'module',
      });
      w.onmessage = (ev: MessageEvent<AudioSynthWorkerResponse>) => {
        const msg = ev.data;
        if (!msg || typeof msg !== 'object') return;
        const job = this.pending.get(msg.requestId);
        if (!job) return;
        clearTimeout(job.timerId);
        this.pending.delete(msg.requestId);

        if (
          msg.error ||
          !(msg.left instanceof Float32Array) ||
          !(msg.right instanceof Float32Array) ||
          msg.left.length === 0 ||
          msg.left.length !== msg.right.length ||
          typeof msg.sampleRate !== 'number'
        ) {
          try {
            const pcm = synthesizeMusicTrackPcm(job.track, job.sampleRate);
            job.resolve({ left: pcm.left, right: pcm.right, sampleRate: pcm.sampleRate });
          } catch (err) {
            job.reject(new Error(msg.error ?? 'Invalid worker audio buffer'));
          }
        } else {
          job.resolve({ left: msg.left, right: msg.right, sampleRate: msg.sampleRate });
        }
      };
      w.onerror = () => {
        this.workerFailed = true;
        this.fallbackAllPendingToSync();
        this.terminateWorker();
      };
      this.worker = w;
      return w;
    } catch {
      this.workerFailed = true;
      return null;
    }
  }

  private fallbackAllPendingToSync(): void {
    for (const job of this.pending.values()) {
      clearTimeout(job.timerId);
      try {
        const pcm = synthesizeMusicTrackPcm(job.track, job.sampleRate);
        job.resolve({ left: pcm.left, right: pcm.right, sampleRate: pcm.sampleRate });
      } catch (err) {
        job.reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
    this.pending.clear();
  }

  private rejectAllPending(reason: Error): void {
    for (const job of this.pending.values()) {
      clearTimeout(job.timerId);
      job.reject(reason);
    }
    this.pending.clear();
  }

  public dispose(): void {
    this.terminateWorker();
    this.rejectAllPending(new DOMException('Synth worker client disposed', 'AbortError'));
  }

  private terminateWorker(): void {
    if (!this.worker) return;
    try {
      this.worker.terminate();
    } catch (error) {
      // Terminating a worker that is already gone must not fail disposal.
      ignoreSafely('music:worker-terminate', error);
    }
    this.worker = null;
  }
}
