import type { EnemyUnit } from '@/src/gameplay/ai/EnemyTypes';
import type { PathWaypoint3D } from '@/src/workers/WorkerBridge';

export interface NavPathInboxItem {
  unitId: string;
  wp: PathWaypoint3D;
}

/**
 * Owns the off-thread navigation delivery channel for the enemy registry.
 *
 * Worker path queries resolve asynchronously, so a response can outlive the unit registry it was
 * issued for (mission restart, checkpoint restore, death cleanup). `reset()` bumps the epoch and
 * drops buffered items; `acceptResolved` discards any response whose epoch is no longer current.
 */
export class NavPathInbox {
  private readonly _items: NavPathInboxItem[] = [];
  private readonly _itemPool: NavPathInboxItem[] = [];
  private _epoch = 0;

  /** Live inbox buffer. Consumers read it directly; no per-tick copy is allocated. */
  get items(): NavPathInboxItem[] {
    return this._items;
  }

  /** Monotonic registry epoch; increments on every `reset()`. */
  get epoch(): number {
    return this._epoch;
  }

  /**
   * Invalidates every in-flight path request issued before this call and empties the inbox.
   * Deliberately does not touch the owning registry: callers reset units separately.
   */
  reset(): void {
    this._epoch++;
    const items = this._items;
    for (let i = 0; i < items.length; i++) {
      this._itemPool.push(items[i]);
    }
    items.length = 0;
  }

  /**
   * Buffers resolved waypoints only when the response belongs to the current registry epoch.
   * Waypoints for units that no longer exist are harmless: `flush` resolves them by id.
   */
  acceptResolved(
    requestEpoch: number,
    unitIds: readonly string[],
    waypoints: readonly (PathWaypoint3D | null | undefined)[]
  ): void {
    if (requestEpoch !== this._epoch) return;
    const count = Math.min(unitIds.length, waypoints.length);
    for (let i = 0; i < count; i++) {
      const wp = waypoints[i];
      if (!wp) continue;
      const item = this._itemPool.pop();
      if (item) {
        item.unitId = unitIds[i];
        item.wp = wp;
        this._items.push(item);
      } else {
        this._items.push({ unitId: unitIds[i], wp });
      }
    }
  }

  /** Applies buffered waypoints to live units, then recycles the buffer entries. */
  flush(enemyById: Map<string, EnemyUnit>): void {
    const items = this._items;
    if (items.length === 0) return;
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const unit = enemyById.get(item.unitId);
      if (unit && unit.alive && !unit.isRidingLift) {
        unit.waypoint.set(item.wp.wx, item.wp.wy, item.wp.wz);
        unit.hasValidWaypoint = true;
        unit.activePortalId = item.wp.portalId;
        unit.activePortalKind = item.wp.portalKind;
        unit.targetLiftId = item.wp.liftId;
        unit.targetFloorIndex = item.wp.targetFloorIndex;
      }
      this._itemPool.push(item);
    }
    items.length = 0;
  }
}
