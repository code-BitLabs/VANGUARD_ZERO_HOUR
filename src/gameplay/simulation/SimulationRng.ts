import type { SimulationRngStreamProvider } from '../contracts/SimulationContracts';

/**
 * SimulationRng: Deterministic Mulberry32 PRNG for reproducible combat,
 * recoil spread, AI reaction, and procedural variation.
 */
export class SimulationRng implements SimulationRngStreamProvider {
  private _state: number;
  private readonly _initialSeed: number;

  constructor(seed = 1337) {
    this._initialSeed = SimulationRng.normalizeSeed(seed);
    this._state = this._initialSeed;
  }

  private static normalizeSeed(seed: number): number {
    return (Number.isFinite(seed) ? Math.floor(seed) : 1337) >>> 0;
  }

  public setSeed(seed: number): void {
    this._state = SimulationRng.normalizeSeed(seed);
  }

  /**
   * Returns the stream to the seed it was constructed with.
   *
   * Managers that own a stream are application-lifetime; a mission teardown must not let the next
   * mission inherit the previous mission's draw position.
   */
  public resetToInitialSeed(): void {
    this._state = this._initialSeed;
  }

  public getState(): number {
    return this._state;
  }

  public setState(state: number): void {
    this._state = (Number.isFinite(state) ? Math.floor(state) : 0) >>> 0;
  }

  /**
   * Mulberry32 algorithm yielding [0, 1) float.
   */
  public next(): number {
    let t = (this._state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  public range(min: number, max: number): number {
    const validMin = Number.isFinite(min) ? min : 0;
    const validMax = Number.isFinite(max) ? max : validMin;
    return validMin + this.next() * (validMax - validMin);
  }

  public nextInt(min: number, max: number): number {
    const validMin = Number.isFinite(min) ? Math.floor(min) : 0;
    const validMax = Number.isFinite(max) ? Math.floor(max) : validMin;
    return Math.floor(this.range(validMin, validMax + 1));
  }

  /**
   * Irwin-Hall 3-sample centered approximation in [-1, 1].
   */
  public gaussianApprox(): number {
    return (this.next() + this.next() + this.next()) / 1.5 - 1.0;
  }

  /**
   * Derives a deterministic 32-bit sub-seed from a salt string combined with current RNG state.
   */
  public deriveSubSeed(salt: string): number {
    let hash = (this._state ^ 0x811c9dc5) >>> 0;
    for (let i = 0; i < salt.length; i++) {
      hash ^= salt.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash;
  }

  /**
   * Creates a deterministic independent child PRNG stream.
   * Advances the parent PRNG state to maintain stream independence.
   */
  public createChildStream(salt: string): SimulationRng {
    const subSeed = this.deriveSubSeed(salt);
    // Advance self to prevent parent-child collinearity
    this.next();
    return new SimulationRng(subSeed);
  }
}
