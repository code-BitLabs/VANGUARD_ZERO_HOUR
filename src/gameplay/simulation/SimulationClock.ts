/**
 * SimulationClock: Authoritative tick-based simulation clock.
 * Disconnects gameplay simulation logic, weapon firing acoustics, and event timestamps
 * from arbitrary wall-clock or browser uptime (performance.now() / Date.now()).
 */
export class SimulationClock {
  public readonly fixedDt: number;
  private _tickIndex: number;
  private _sequenceCounter: number;

  constructor(fixedDt = 1 / 60, initialTick = 0) {
    this.fixedDt = fixedDt;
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
}
