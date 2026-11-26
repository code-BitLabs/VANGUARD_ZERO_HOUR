import * as THREE from 'three';

/**
 * A lock-on candidate row. An in-flight guided missile keeps a reference to this object as its
 * homing target (`ProjectileManager`), while the candidate list itself is rebuilt every frame.
 * Slot identity must therefore follow the unit id, never the row's index in the filtered list:
 * recycling rows by position retargets a live missile onto whichever unit shifts into that index
 * after an earlier unit dies.
 */
export interface LockSlot {
  id: string;
  alive: boolean;
  position: THREE.Vector3;
  label: string;
}

interface TrackedLockSlot extends LockSlot {
  seenTick: number;
}

/** Per-frame stable lock-slot registry shared by the air and vehicle candidate fillers. */
export class LockSlotPool {
  private readonly slots = new Map<string, TrackedLockSlot>();
  private tick = 0;

  beginFrame(): void {
    this.tick++;
  }

  /** The unit's own slot, created on first sight and refreshed in place afterwards. */
  slotFor(id: string, alive: boolean, position: THREE.Vector3, label: string): LockSlot {
    const existing = this.slots.get(id);
    if (!existing) {
      const created: TrackedLockSlot = { id, alive, position, label, seenTick: this.tick };
      this.slots.set(id, created);
      return created;
    }
    existing.alive = alive;
    existing.position = position;
    existing.label = label;
    existing.seenTick = this.tick;
    return existing;
  }

  /**
   * Retire slots whose unit left the candidate list. The slot is marked dead so a missile still
   * holding it stops homing, then dropped so the pool stays bounded by the live candidate count
   * rather than by every unit ever observed.
   */
  endFrame(): void {
    for (const [id, slot] of this.slots) {
      if (slot.seenTick === this.tick) continue;
      slot.alive = false;
      this.slots.delete(id);
    }
  }

  clear(): void {
    this.slots.clear();
    this.tick = 0;
  }
}
