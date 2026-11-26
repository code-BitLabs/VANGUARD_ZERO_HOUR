/**
 * Pure decoding/validation for navigation worker payloads.
 *
 * Every function returns `null`/`false` instead of throwing so the bridge can reject
 * malformed payloads and keep its diagnostics counters authoritative.
 */

export function decodeResultFloats(
  buffer: unknown,
  strideFloats: number,
  count: number
): Float32Array | null {
  if (!(buffer instanceof ArrayBuffer)) return null;
  const bytesPerElement = Float32Array.BYTES_PER_ELEMENT;
  if (buffer.byteLength === 0 || buffer.byteLength % bytesPerElement !== 0) return null;
  if (buffer.byteLength < count * strideFloats * bytesPerElement) return null;
  return new Float32Array(buffer, 0, count * strideFloats);
}

export function decodeResultInts(
  buffer: unknown,
  strideInts: number,
  count: number
): Int32Array | null {
  if (!(buffer instanceof ArrayBuffer)) return null;
  const bytesPerElement = Int32Array.BYTES_PER_ELEMENT;
  if (buffer.byteLength === 0 || buffer.byteLength % bytesPerElement !== 0) return null;
  if (buffer.byteLength < count * strideInts * bytesPerElement) return null;
  return new Int32Array(buffer, 0, count * strideInts);
}

export function readResultCount(raw: { resultCount?: unknown }): number | null {
  const count = raw.resultCount;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) return null;
  return count;
}

export function isAlignedCellUpdateBuffer(buffer: ArrayBuffer): boolean {
  return buffer.byteLength > 0 && buffer.byteLength % (2 * Uint16Array.BYTES_PER_ELEMENT) === 0;
}
