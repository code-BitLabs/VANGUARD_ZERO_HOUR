import type { SimulationClockPort } from '../contracts/SimulationContracts';
import type { IResettable } from '@/src/core/contracts/IResettable';

/**
 * SimulationClock: Authoritative tick-based simulation clock.
 * Disconnects gameplay simulation logic, weapon firing acoustics, and event timestamps
 * from arbitrary wall-clock or browser uptime (performance.now() / Date.now()).
 */
export class SimulationClock implements SimulationClockPort, IResettable {
  public readonly fixedDt: number;
  private _tickIndex: number;
  private _sequenceCounter: number;

  constructor(fixedDt = 1 / 60, initialTick = 0) {
    // Prevent zero, negative, or non-finite fixedDt (e.g. inverted args SimulationClock(0, 1/60))
    this.fixedDt = Number.isFinite(fixedDt) && fixedDt > 0 ? fixedDt : 1 / 60;
    this._tickIndex = Math.max(0, Math.floor(initialTick));
    this._sequenceCounter = 0;
  }

  public get tickIndex(): number {
    return this._tickIndex;
  }

  public get elapsedSec(): number {
    return this._tickIndex * this.fixedDt;
  }

  public advanceTick(): void {
    this._tickIndex++;
  }

  public reset(tickIndex = 0): void {
    this._tickIndex = Math.max(0, Math.floor(tickIndex));
    this._sequenceCounter = 0;
  }

  /**
   * Generates a deterministic sequence identifier monotonic within this simulation run.
   */
  public nextSequenceId(prefix = 'sim'): string {
    this._sequenceCounter++;
    return `${prefix}_${this._tickIndex}_${this._sequenceCounter}`;
  }

  public captureState(): { tickIndex: number; sequenceCounter: number } {
    return {
      tickIndex: this._tickIndex,
      sequenceCounter: this._sequenceCounter,
    };
  }

  public restoreState(state: { tickIndex: number; sequenceCounter: number }): void {
    this._tickIndex = Math.max(0, Math.floor(state.tickIndex));
    this._sequenceCounter = Math.max(0, Math.floor(state.sequenceCounter));
  }
}
