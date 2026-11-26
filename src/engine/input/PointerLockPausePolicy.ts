export interface PointerLockUiPort {
  readonly pointerLocked: boolean;
  readonly screen: string;
  readonly tacticalOverviewOpen: boolean;
  readonly combatDebugOpen: boolean;
  setPointerLocked(locked: boolean): void;
}

export interface PointerLockPausePolicyDeps {
  ui: PointerLockUiPort;
  pause(): void;
  resume(): void;
  now(): number;
}

const TOGGLE_DEBOUNCE_MS = 200;

/**
 * Pointer-lock to pause/resume policy.
 *
 * Extracted because the two implicit flags it owns (`suppressAutoPauseOnUnlock`, last unlock
 * timestamp) were spread across the engine: they encoded "was this unlock intentional?" as
 * mutable state that any method could flip. One owner makes the rule auditable and unit-testable
 * without a DOM.
 */
export class PointerLockPausePolicy {
  private suppressNextAutoPause = false;
  private lastUnlockPauseMs = 0;

  constructor(private readonly deps: PointerLockPausePolicyDeps) {}

  onLockChange(locked: boolean): void {
    const { ui } = this.deps;
    const wasLocked = ui.pointerLocked;
    ui.setPointerLocked(locked);
    if (locked) {
      this.suppressNextAutoPause = false;
      return;
    }
    if (wasLocked && ui.screen === 'playing') {
      if (this.suppressNextAutoPause) {
        this.suppressNextAutoPause = false;
      } else {
        this.lastUnlockPauseMs = this.deps.now();
        this.deps.pause();
      }
    }
  }

  onToggleRequest(): void {
    if (this.deps.now() - this.lastUnlockPauseMs < TOGGLE_DEBOUNCE_MS) return;
    const screen = this.deps.ui.screen;
    if (screen === 'playing') this.deps.pause();
    else if (screen === 'paused') this.deps.resume();
  }

  canControlPlayer(): boolean {
    const ui = this.deps.ui;
    return ui.screen === 'playing' && !ui.tacticalOverviewOpen && !ui.combatDebugOpen;
  }

  setSuppressNextAutoPause(suppress: boolean): void {
    this.suppressNextAutoPause = suppress;
  }
}
