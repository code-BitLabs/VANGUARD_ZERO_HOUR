import { describe, expect, it } from 'vitest';
import { NavSurfaceRegistry } from '@/src/workers/navigation/NavSurfaceRegistry';

function makeRegistry() {
  const registry = new NavSurfaceRegistry();
  registry.initGround(64, 64, 2, 0, 0, new Uint8Array(64 * 64));
  return registry;
}

describe('NavSurfaceRegistry', () => {
  it('rejects cell updates for unregistered surfaces', () => {
    const registry = makeRegistry();
    expect(registry.applyCellUpdates(new Uint16Array([10, 1]), 99)).toBe(0);
    expect(registry.rejectedCellUpdates).toBe(1);
  });

  it('prefers the nearest elevation when ground and deck overlap', () => {
    const registry = makeRegistry();
    registry.addElevatedSurfaces([
      {
        surfaceId: 1,
        name: 'deck',
        width: 32,
        height: 32,
        cellSize: 2,
        originX: -8,
        originZ: -8,
        elevationY: 6,
        minY: 5.4,
        maxY: 7.4,
        blocked: new Uint8Array(32 * 32),
      },
    ]);

    expect(registry.resolveSurfaceId(0, 1.6, 0)).toBe(0);
    expect(registry.resolveSurfaceId(0, 6.0, 0)).toBe(1);
  });

  it('tracks ground and elevated memory footprint', () => {
    const registry = makeRegistry();
    registry.addElevatedSurfaces([
      {
        surfaceId: 1,
        name: 'deck',
        width: 8,
        height: 8,
        cellSize: 2,
        originX: 0,
        originZ: 0,
        elevationY: 6,
        minY: 5.4,
        maxY: 7.4,
        blocked: new Uint8Array(64),
      },
    ]);
    expect(registry.getSurfaceCount()).toBe(2);
    expect(registry.elevatedSurfaceCount).toBe(1);
  });
});
