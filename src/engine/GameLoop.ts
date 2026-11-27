import { ignoreSafely } from '@/src/core/safeIgnore';

export interface GameLoopCallbacks {
  sampleInput: () => void;
  fixedStep: (fixedDt: number) => void;
  scheduleAI?: (fixedDt: number) => void;
  /** Consumes the one-shot input edges of one fixed substep. Called after every `fixedStep`. */
  endSubstep?: () => void;
  endSubsteps?: () => void;
  updateAnimationAndVfx: (dt: number, alpha: number) => void;
  updateAudio: (dt: number) => void;
  render: (dt: number, alpha: number) => void;
  publishUiSnapshot: () => void;
  onFrameMeasured: (frameMs: number, rawDt: number) => void;
  /** Owned by the composition root: no global. Receives caught frame errors. */
  onFrameError?: (error: unknown) => void;
}

export class GameLoop {
  private readonly fixedDt = 1 / 60;
  private readonly maxRawDt = 0.05;
  private readonly maxSubsteps = 4;

  private running = false;
  private paused = false;
  /** Set by `stop()`; consumed by the substep loop so a stop mid-frame ends the frame's steps. */
  private stopRequested = false;
  private rafId = 0;
  private paceTimeoutId = 0;
  private softwareGlPacing = false;
  private softwareGlCtx: WebGL2RenderingContext | null = null;
  private pendingSync: WebGLSync | null = null;
  private lastTimeMs = 0;
  private lastRenderTickMs = 0;
  private fpsCap: 0 | 30 | 60 | 120 = 0;
  private accumulator = 0;
  private uiAccumulator = 0;
  private readonly uiInterval = 1 / 18; // ~18 Hz throttled HUD telemetry
  /** Reports the first frame error immediately, then at most one report per second while it persists. */
  private readonly frameErrorReportIntervalMs = 1000;
  private frameErrorCount = 0;
  private lastFrameErrorReportMs = 0;

  constructor(private readonly callbacks: GameLoopCallbacks) {}

  setFpsCap(fpsCap: 0 | 30 | 60 | 120): void {
    this.fpsCap = fpsCap;
  }

  setSoftwareGlPacing(enabled: boolean): void {
    this.softwareGlPacing = enabled;
    if (!enabled) {
      this.clearPendingSync();
    }
  }

  /**
   * Optional WebGL2 context hook for non-blocking fenceSync GPU-completion pacing on SwiftShader/llvmpipe.
   */
  setSoftwareGlSyncContext(gl: WebGLRenderingContext | WebGL2RenderingContext | null): void {
    this.clearPendingSync();
    if (
      gl &&
      'fenceSync' in gl &&
      typeof gl.fenceSync === 'function' &&
      'clientWaitSync' in gl &&
      typeof gl.clientWaitSync === 'function'
    ) {
      this.softwareGlCtx = gl as WebGL2RenderingContext;
    } else {
      this.softwareGlCtx = null;
    }
  }

  private clearPendingSync(): void {
    if (this.pendingSync && this.softwareGlCtx) {
      try {
        this.softwareGlCtx.deleteSync(this.pendingSync);
      } catch (error) {
        // A lost context cannot delete its fences; the pacing path must still release the handle.
        ignoreSafely('gameloop:delete-sync', error);
      }
    }
    this.pendingSync = null;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTimeMs = performance.now();
    this.lastRenderTickMs = 0;
    this.accumulator = 0;
    this.frameErrorCount = 0;
    this.lastFrameErrorReportMs = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    this.stopRequested = true;
    this.clearPendingSync();
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.paceTimeoutId) {
      window.clearTimeout(this.paceTimeoutId);
      this.paceTimeoutId = 0;
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) {
      this.lastTimeMs = performance.now();
      this.accumulator = 0;
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  private scheduleNext(): void {
    if (!this.running) return;
    if (!this.softwareGlPacing) {
      this.rafId = requestAnimationFrame(this.tick);
      return;
    }

    const gl = this.softwareGlCtx;
    if (gl && !gl.isContextLost()) {
      this.clearPendingSync();
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (sync) {
        gl.flush();
        this.pendingSync = sync;
        const waitStart = performance.now();
        const pollSync = (): void => {
          if (!this.running || this.pendingSync !== sync) return;
          if (gl.isContextLost()) {
            this.clearPendingSync();
            this.rafId = requestAnimationFrame(this.tick);
            return;
          }
          let status: number = gl.WAIT_FAILED;
          try {
            status = gl.clientWaitSync(sync, 0, 0);
          } catch {
            status = gl.WAIT_FAILED;
          }
          const timedOut = performance.now() - waitStart >= 80;
          if (
            status === gl.ALREADY_SIGNALED ||
            status === gl.CONDITION_SATISFIED ||
            status === gl.WAIT_FAILED ||
            timedOut
          ) {
            this.clearPendingSync();
            this.rafId = requestAnimationFrame(this.tick);
            return;
          }
          this.paceTimeoutId = window.setTimeout(() => {
            this.paceTimeoutId = 0;
            pollSync();
          }, 8);
        };
        this.paceTimeoutId = window.setTimeout(() => {
          this.paceTimeoutId = 0;
          pollSync();
        }, 8);
        return;
      }
    }

    this.paceTimeoutId = window.setTimeout(() => {
      this.paceTimeoutId = 0;
      if (this.running) {
        this.rafId = requestAnimationFrame(this.tick);
      }
    }, 28);
  }

  /**
   * Unified single-frame execution pipeline shared by live rAF and automated test steps.
   */
  private executeFrame(rawDtSec: number, simulatedWorkMs?: number): void {
    const rawDt = Math.min(Math.max(rawDtSec, 0), this.maxRawDt);
    // A stop() from the previous frame must not abort this one. `stepFrameForTest` drives frames
    // without a live loop, so the flag is the frame-local record of an in-frame stop request.
    this.stopRequested = false;
    let alpha = 1;
    if (!this.paused) {
      this.accumulator += rawDt;
      let substeps = 0;
      while (this.accumulator >= this.fixedDt && substeps < this.maxSubsteps) {
        this.callbacks.sampleInput();
        this.callbacks.fixedStep(this.fixedDt);
        this.callbacks.endSubstep?.();
        if (this.callbacks.scheduleAI) {
          this.callbacks.scheduleAI(this.fixedDt);
        }
        this.accumulator -= this.fixedDt;
        substeps++;
        // `stop()` can be issued from inside a fixed step (mission end, unload, defeat). The
        // remaining substeps belong to a world that is being torn down, so they must not run, and
        // the unspent accumulator must not be carried into the next start.
        if (this.stopRequested) {
          this.accumulator = 0;
          break;
        }
      }
      if (substeps === this.maxSubsteps) {
        this.accumulator = 0;
      }
      if (substeps > 0 && this.callbacks.endSubsteps) {
        this.callbacks.endSubsteps();
      }

      alpha = this.accumulator / this.fixedDt;
      this.callbacks.updateAnimationAndVfx(rawDt, alpha);
      this.callbacks.updateAudio(rawDt);

      this.uiAccumulator += rawDt;
      if (this.uiAccumulator >= this.uiInterval) {
        this.uiAccumulator = 0;
        this.callbacks.publishUiSnapshot();
      }
    }

    this.callbacks.render(rawDt, alpha);
    if (simulatedWorkMs !== undefined) {
      this.callbacks.onFrameMeasured(simulatedWorkMs, rawDt);
    }
  }

  /**
   * Executes one deterministic frame tick. Exposed for automated 30/60/120/144Hz parity tests.
   */
  public stepFrameForTest(rawDtSec: number, simulatedWorkMs = 0): void {
    this.executeFrame(rawDtSec, simulatedWorkMs);
  }

  private tick = (nowMs: number): void => {
    if (!this.running) return;
    if (!this.softwareGlPacing) {
      this.rafId = requestAnimationFrame(this.tick);
    }

    if (this.fpsCap > 0 && this.lastRenderTickMs > 0) {
      const minIntervalMs = 1000 / this.fpsCap - 1.2;
      if (nowMs - this.lastRenderTickMs < minIntervalMs) {
        if (this.softwareGlPacing) this.scheduleNext();
        return;
      }
    }
    this.lastRenderTickMs = nowMs;

    const frameStart = performance.now();
    const rawDt = Math.min(Math.max((nowMs - this.lastTimeMs) * 0.001, 0), this.maxRawDt);
    this.lastTimeMs = nowMs;

    try {
      this.executeFrame(rawDt);
      const elapsedMs = performance.now() - frameStart;
      this.callbacks.onFrameMeasured(elapsedMs, rawDt);
    } catch (error) {
      this.reportFrameError(error);
    } finally {
      if (this.softwareGlPacing && this.running) {
        this.scheduleNext();
      }
    }
  };

  /**
   * Surfaces a caught frame error without dropping the loop. The first occurrence is always reported;
   * a fault that throws every frame is then rate-limited so it cannot flood the sink and bury its own
   * cause. The frame itself stays lost — the loop cannot resume mid-frame — but the next one runs.
   */
  private reportFrameError(error: unknown): void {
    this.frameErrorCount++;
    const nowMs = performance.now();
    if (
      this.frameErrorCount > 1 &&
      nowMs - this.lastFrameErrorReportMs < this.frameErrorReportIntervalMs
    ) {
      return;
    }
    this.lastFrameErrorReportMs = nowMs;
    try {
      this.callbacks.onFrameError?.(error);
    } catch (sinkError) {
      // A throwing sink must not become the uncaught rAF error this catch exists to prevent.
      ignoreSafely('gameloop:frame-error-sink', sinkError);
    }
  }
}
