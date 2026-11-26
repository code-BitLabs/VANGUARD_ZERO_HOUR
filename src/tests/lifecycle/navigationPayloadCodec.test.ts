import { describe, expect, it } from 'vitest';
import {
  decodeResultFloats,
  decodeResultInts,
  isAlignedCellUpdateBuffer,
  readResultCount,
} from '@/src/workers/bridge/NavigationPayloadCodec';

describe('NavigationPayloadCodec', () => {
  it('rejects non-buffer, empty, misaligned and short float payloads', () => {
    expect(decodeResultFloats(undefined, 3, 1)).toBeNull();
    expect(decodeResultFloats(new ArrayBuffer(0), 3, 0)).toBeNull();
    expect(decodeResultFloats(new ArrayBuffer(6), 3, 1)).toBeNull();
    expect(decodeResultFloats(new ArrayBuffer(8), 3, 1)).toBeNull();
  });

  it('decodes exactly count * stride floats', () => {
    const buffer = new Float32Array([1, 2, 3, 4, 5, 6, 7]).buffer;
    const view = decodeResultFloats(buffer, 3, 2);
    expect(view).not.toBeNull();
    expect(Array.from(view!)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('decodes int payloads with the same guards', () => {
    const buffer = new Int32Array([7, 8, 9, 10]).buffer;
    expect(Array.from(decodeResultInts(buffer, 2, 2)!)).toEqual([7, 8, 9, 10]);
    expect(decodeResultInts(new ArrayBuffer(6), 2, 1)).toBeNull();
  });

  it('rejects invalid result counts', () => {
    expect(readResultCount({ resultCount: -1 })).toBeNull();
    expect(readResultCount({ resultCount: 1.5 })).toBeNull();
    expect(readResultCount({ resultCount: '2' })).toBeNull();
    expect(readResultCount({ resultCount: 0 })).toBe(0);
  });

  it('accepts only even non-empty cell-update byte lengths', () => {
    expect(isAlignedCellUpdateBuffer(new ArrayBuffer(0))).toBe(false);
    expect(isAlignedCellUpdateBuffer(new ArrayBuffer(3))).toBe(false);
    expect(isAlignedCellUpdateBuffer(new ArrayBuffer(4))).toBe(true);
  });
});
