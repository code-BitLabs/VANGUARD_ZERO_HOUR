import { describe, expect, it, vi } from 'vitest';
import { MissionOptionalObjectiveReporter } from '@/src/engine/missions/MissionOptionalObjectiveReporter';

function makeReporter(overrides: Record<string, unknown> = {}) {
  const defaultEncounter = {
    markSearchlightDestroyed: vi.fn(() => true),
    areAllSearchlightsDisabled: vi.fn(() => false),
    recordOptionalObjectiveCompleted: vi.fn(() => true),
  };
  const addScore = vi.fn();
  const showAlert = vi.fn();
  const showSubtitle = vi.fn();
  const encounter = (overrides.encounter as typeof defaultEncounter) ?? defaultEncounter;
  const reporter = new MissionOptionalObjectiveReporter({
    getActiveMissionId: () => 3,
    encounter,
    addScore,
    showAlert,
    showSubtitle,
    ...overrides,
  });
  return { reporter, addScore, showAlert, showSubtitle, encounter };
}

describe('MissionOptionalObjectiveReporter', () => {
  it('awards 150 for a single searchlight and announces it', () => {
    const f = makeReporter();
    f.reporter.onNonObjectiveDestructibleDestroyed('tower_a', 'searchlight_tower');

    expect(f.encounter.markSearchlightDestroyed).toHaveBeenCalledWith('tower_a');
    expect(f.addScore).toHaveBeenCalledWith(150);
    expect(f.showAlert).toHaveBeenCalledWith('SEARCHLIGHT TOWER DESTROYED (+150)', 2.0);
    expect(f.showSubtitle).not.toHaveBeenCalled();
  });

  it('awards the blackout bonus once both towers are down', () => {
    const f = makeReporter({
      encounter: {
        markSearchlightDestroyed: vi.fn(() => true),
        areAllSearchlightsDisabled: vi.fn(() => true),
        recordOptionalObjectiveCompleted: vi.fn(() => true),
      },
    });
    f.reporter.onNonObjectiveDestructibleDestroyed('tower_b', 'searchlight_tower');

    expect(f.addScore).toHaveBeenNthCalledWith(1, 150);
    expect(f.addScore).toHaveBeenNthCalledWith(2, 350);
    expect(f.encounter.recordOptionalObjectiveCompleted).toHaveBeenCalledWith(
      'm3_blackout_searchlights'
    );
    expect(f.showSubtitle).toHaveBeenCalledTimes(1);
  });

  it('ignores unrelated destructibles and repeat searchlight reports', () => {
    const f = makeReporter({ encounter: { markSearchlightDestroyed: () => false } });
    f.reporter.onNonObjectiveDestructibleDestroyed('crate', 'prop');
    expect(f.addScore).not.toHaveBeenCalled();

    f.reporter.onNonObjectiveDestructibleDestroyed('tower_a', 'searchlight_tower');
    expect(f.addScore).not.toHaveBeenCalled();
  });

  it('awards the urban technical objective on mission 1 only', () => {
    const mission1 = makeReporter({ getActiveMissionId: () => 1 });
    mission1.reporter.onHostileVehicleDestroyed({ id: 'v1', isConvoyTarget: false });
    expect(mission1.encounter.recordOptionalObjectiveCompleted).toHaveBeenCalledWith(
      'm1_urban_technical'
    );
    expect(mission1.addScore).toHaveBeenCalledWith(300);

    const mission5 = makeReporter({ getActiveMissionId: () => 5 });
    mission5.reporter.onHostileVehicleDestroyed({ id: 'v1', isConvoyTarget: false });
    expect(mission5.addScore).toHaveBeenCalledWith(350);
  });

  it('does not award objective points for convoy targets or unhandled missions', () => {
    const convoy = makeReporter({ getActiveMissionId: () => 1 });
    convoy.reporter.onHostileVehicleDestroyed({ id: 'v1', isConvoyTarget: true });
    expect(convoy.addScore).not.toHaveBeenCalled();

    const other = makeReporter({ getActiveMissionId: () => 2 });
    other.reporter.onHostileVehicleDestroyed({ id: 'v1', isConvoyTarget: false });
    expect(other.addScore).not.toHaveBeenCalled();
  });

  it('is inert without an active mission', () => {
    const f = makeReporter({ getActiveMissionId: () => null });
    f.reporter.onHostileVehicleDestroyed({ id: 'v1', isConvoyTarget: false });
    expect(f.addScore).not.toHaveBeenCalled();
  });
});
