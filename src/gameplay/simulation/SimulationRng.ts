/**
 * SimulationRng: Deterministic Mulberry32 PRNG for reproducible combat,
 * recoil spread, AI reaction, and procedural variation.
 */
export class SimulationRng {
  private _state: number;

  constructor(seed = 1337) {
    this._state = seed >>> 0;
  }

  public setSeed(seed: number): void {
    this._state = seed >>> 0;
  }

  public getState(): number {
    return this._state;
  }

  public setState(state: number): void {
    this._state = state >>> 0;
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
    return min + this.next() * (max - min);
  }

  public nextInt(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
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
}
