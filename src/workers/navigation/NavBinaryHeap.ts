export interface NavHeapState {
  nodes: Int32Array;
  pos: Int32Array;
  gen: Uint32Array;
  g: Float32Array;
  f: Float32Array;
  size: number;
  generation: number;
  capacity: number;
}

export interface NavHeapInspection {
  size: number;
  nodes: number[];
  heapPosMatches: boolean;
  hasDuplicates: boolean;
}

export class NavBinaryHeap {
  constructor(private readonly state: NavHeapState) {}

  get size(): number {
    return this.state.size;
  }

  reset(): void {
    this.state.size = 0;
  }

  update(nodeIdx: number): void {
    const pos = this.state.pos[nodeIdx];
    if (pos > 0) this.siftUp(pos);
  }

  setGeneration(generation: number): void {
    this.state.generation = generation;
  }

  isOpen(nodeIdx: number): boolean {
    return (
      this.state.gen[nodeIdx] === this.state.generation && this.state.pos[nodeIdx] > 0
    );
  }

  push(nodeIdx: number): void {
    const state = this.state;
    if (state.size >= state.capacity) return;
    const pos = ++state.size;
    state.nodes[pos] = nodeIdx;
    state.gen[nodeIdx] = state.generation;
    state.pos[nodeIdx] = pos;
    this.siftUp(pos);
  }

  pop(): number {
    const state = this.state;
    const top = state.nodes[1];
    state.pos[top] = 0;
    state.gen[top] = 0;
    const last = state.nodes[state.size--];
    if (state.size > 0) {
      state.nodes[1] = last;
      state.pos[last] = 1;
      this.siftDown(1);
    }
    return top;
  }

  inspect(): NavHeapInspection {
    const state = this.state;
    const nodes: number[] = [];
    const seen = new Set<number>();
    let heapPosMatches = true;
    let hasDuplicates = false;
    for (let i = 1; i <= state.size; i++) {
      const n = state.nodes[i];
      nodes.push(n);
      if (seen.has(n)) hasDuplicates = true;
      seen.add(n);
      if (state.pos[n] !== i || state.gen[n] !== state.generation) {
        heapPosMatches = false;
      }
    }
    return { size: state.size, nodes, heapPosMatches, hasDuplicates };
  }

  private isHigherPriority(nodeA: number, nodeB: number): boolean {
    const state = this.state;
    const diffF = state.f[nodeA] - state.f[nodeB];
    if (Math.abs(diffF) > 1e-5) return diffF < 0;
    const diffG = state.g[nodeA] - state.g[nodeB];
    if (Math.abs(diffG) > 1e-5) return diffG > 0;
    return nodeA < nodeB;
  }

  private swap(i: number, j: number): void {
    const state = this.state;
    const nodeI = state.nodes[i];
    const nodeJ = state.nodes[j];
    state.nodes[i] = nodeJ;
    state.nodes[j] = nodeI;
    state.pos[nodeJ] = i;
    state.pos[nodeI] = j;
  }

  private siftUp(pos: number): void {
    const state = this.state;
    let idx = pos;
    while (idx > 1) {
      const parentPos = idx >>> 1;
      if (this.isHigherPriority(state.nodes[idx], state.nodes[parentPos])) {
        this.swap(idx, parentPos);
        idx = parentPos;
      } else {
        break;
      }
    }
  }

  private siftDown(pos: number): void {
    const state = this.state;
    let idx = pos;
    const size = state.size;
    while (true) {
      const left = idx << 1;
      if (left > size) break;
      const right = left + 1;
      let bestChild = left;
      if (right <= size && this.isHigherPriority(state.nodes[right], state.nodes[left])) {
        bestChild = right;
      }
      if (this.isHigherPriority(state.nodes[bestChild], state.nodes[idx])) {
        this.swap(idx, bestChild);
        idx = bestChild;
      } else {
        break;
      }
    }
  }
}
