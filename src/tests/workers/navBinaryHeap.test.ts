import { describe, expect, it } from 'vitest';
import { NavBinaryHeap, type NavHeapState } from '@/src/workers/navigation/NavBinaryHeap';

function makeState(capacity = 16): NavHeapState {
  return {
    nodes: new Int32Array(capacity + 1),
    pos: new Int32Array(capacity),
    gen: new Uint32Array(capacity),
    g: new Float32Array(capacity),
    f: new Float32Array(capacity),
    size: 0,
    generation: 1,
    capacity,
  };
}

describe('NavBinaryHeap', () => {
  it('pops in ascending f order and reports open nodes', () => {
    const state = makeState();
    const heap = new NavBinaryHeap(state);
    heap.reset();
    for (const [node, f] of [[3, 9], [1, 2], [2, 5]] as const) {
      state.f[node] = f;
      heap.push(node);
    }
    expect(heap.isOpen(2)).toBe(true);
    expect(heap.inspect().size).toBe(3);
    expect(heap.pop()).toBe(1);
    expect(heap.pop()).toBe(2);
    expect(heap.pop()).toBe(3);
    expect(heap.inspect().size).toBe(0);
  });

  it('keeps heap positions consistent through generation wraparound', () => {
    const state = makeState();
    const heap = new NavBinaryHeap(state);
    state.generation = 0xffffffff;
    heap.reset();
    heap.push(4);
    heap.push(7);
    const inspection = heap.inspect();
    expect(inspection.size).toBe(2);
    expect(inspection.hasDuplicates).toBe(false);
    expect(inspection.heapPosMatches).toBe(true);
  });

  it('ignores pushes past capacity', () => {
    const state = makeState(2);
    const heap = new NavBinaryHeap(state);
    heap.reset();
    heap.push(0);
    heap.push(1);
    heap.push(2);
    expect(heap.inspect().size).toBe(2);
  });
});
