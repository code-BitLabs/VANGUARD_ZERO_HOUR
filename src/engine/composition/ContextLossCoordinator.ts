export interface ContextLossLoopPort {
  isPaused(): boolean;
  setPaused(paused: boolean): void;
  start(): void;
  stop(): void;
}

export interface ContextLossParticipants {
  loop: ContextLossLoopPort;
  input: { clearAllInputs(): void };
  audio: { suspend(): void; resume(): void };
  ui: { readonly screen: string; setContextLost(lost: boolean): void };
  markTexturesNeedUpdate(): void;
}

/**
 * Owns WebGL context loss/restore policy.
 *
 * Created before `EngineRenderer` (which needs the callbacks) and bound afterwards, once the
 * loop, input and audio exist. Without this the renderer captured closures over fields that were
 * still unassigned, so correctness depended on an implicit "these callbacks never fire
 * synchronously" contract. Binding makes the order explicit and the pre-bind window inert.
 */
export class ContextLossCoordinator {
  private participants: ContextLossParticipants | null = null;
  private pausedByLoss = false;

  bind(participants: ContextLossParticipants): void {
    this.participants = participants;
  }

  handleLost(): void {
    const p = this.participants;
    if (!p) return;
    this.pausedByLoss = !p.loop.isPaused();
    p.loop.setPaused(true);
    p.loop.stop();
    p.input.clearAllInputs();
    p.audio.suspend();
    p.ui.setContextLost(true);
  }

  handleRestored(): void {
    const p = this.participants;
    if (!p) return;
    p.markTexturesNeedUpdate();
    p.ui.setContextLost(false);
    p.audio.resume();
    p.loop.start();
    if (this.pausedByLoss && p.ui.screen === 'playing') {
      p.loop.setPaused(false);
    }
    this.pausedByLoss = false;
  }
}
