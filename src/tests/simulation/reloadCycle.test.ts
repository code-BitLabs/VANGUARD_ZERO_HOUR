import { describe, expect, it } from 'vitest';
import { WEAPON_CATALOG } from '@/src/data/weapons';
import { ReloadCycle } from '@/src/gameplay/weapons/ReloadCycle';

function config(id: 'assault_rifle' | 'shotgun' | 'grenade_launcher') {
  const cfg = WEAPON_CATALOG.find((c) => c.id === id);
  if (!cfg) throw new Error(`missing weapon config ${id}`);
  return cfg;
}

describe('ReloadCycle', () => {
  it('runs a tactical reload faster than an empty reload of the same weapon', () => {
    const cfg = config('assault_rifle');
    const tactical = new ReloadCycle();
    expect(tactical.begin(cfg, 10, 30, 90, 0)).toBe(true);
    expect(tactical.isTactical).toBe(true);

    const empty = new ReloadCycle();
    expect(empty.begin(cfg, 0, 30, 90, 0)).toBe(true);
    expect(empty.isTactical).toBe(false);

    const steps = 0.05;
    let tacticalSec = 0;
    let emptySec = 0;
    while (tactical.isReloading && tacticalSec < 5) {
      tactical.tick(steps, cfg.id, 10, 30, 90);
      tacticalSec += steps;
    }
    while (empty.isReloading && emptySec < 5) {
      empty.tick(steps, cfg.id, 0, 30, 90);
      emptySec += steps;
    }
    expect(tacticalSec).toBeLessThan(emptySec);
    expect(emptySec).toBeCloseTo(cfg.reloadTimeSec * 1.05, 1);
  });

  it('transfers the full magazine on completion and reports progress', () => {
    const cfg = config('assault_rifle');
    const cycle = new ReloadCycle();
    cycle.begin(cfg, 0, 30, 12, 0);
    expect(cycle.progress(cfg.reloadTimeSec)).toBe(0);

    let ammo = 0;
    let reserve = 12;
    let completed = false;
    for (let i = 0; i < 400 && !completed; i++) {
      const tick = cycle.tick(0.02, cfg.id, ammo, 30, reserve);
      ammo = tick.ammoInMag;
      reserve = tick.reserveAmmo;
      completed = tick.completed;
    }
    expect(completed).toBe(true);
    expect(ammo).toBe(12);
    expect(reserve).toBe(0);
    expect(cycle.isReloading).toBe(false);
    expect(cycle.stage()).toBe('READY');
  });

  it('feeds shotgun shells incrementally so an interrupted reload keeps loaded shells', () => {
    const cfg = config('shotgun');
    const cycle = new ReloadCycle();
    cycle.begin(cfg, 0, cfg.magazineSize, cfg.magazineSize * 2, 0);

    let ammo = 0;
    const reserve = cfg.magazineSize * 2;
    const stageSeen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const tick = cycle.tick(
        0.2,
        cfg.id,
        ammo,
        cfg.magazineSize,
        reserve,
        { onStageChanged: (stage) => stageSeen.push(stage) }
      );
      ammo = tick.ammoInMag;
    }
    expect(ammo).toBeGreaterThan(0);
    expect(ammo).toBeLessThan(cfg.magazineSize);

    const interruptedStage = cycle.interrupt();
    expect(interruptedStage).not.toBe('READY');
    expect(cycle.isReloading).toBe(false);
    expect(cycle.hasActiveReload).toBe(false);
  });

  it('refuses to start while equipping, full, or without reserve', () => {
    const cfg = config('assault_rifle');
    const cycle = new ReloadCycle();
    expect(cycle.begin(cfg, 0, 30, 10, 0.2)).toBe(false);
    expect(cycle.begin(cfg, 30, 30, 10, 0)).toBe(false);
    expect(cycle.begin(cfg, 5, 30, 0, 0)).toBe(false);
    expect(cycle.begin(cfg, 5, 30, 10, 0)).toBe(true);
  });
});
