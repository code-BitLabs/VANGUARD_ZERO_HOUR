import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { missionSelectionStore } from '@/src/stores/missionSelectionStore';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

describe('campaign preference persistence', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the in-memory preference when serialization throws, and counts the failure', () => {
    // The store module is created by the test setup, so the failure is injected at the JSON boundary the
    // production try/catch actually guards rather than by re-importing a mocked storage module.
    vi.spyOn(JSON, 'stringify').mockImplementationOnce(() => {
      throw new Error('serialization exploded');
    });

    missionSelectionStore.getState().setSelectedMission(3);

    // The store is authoritative for the session even though the write never landed.
    expect(missionSelectionStore.getState().selectedMissionId).toBe(3);
    expect(getIgnoredFailureCount('prefs:persist-campaign')).toBe(1);
  });

  it('does not count a healthy persistence write', () => {
    missionSelectionStore.getState().setSelectedMission(3);

    expect(missionSelectionStore.getState().selectedMissionId).toBe(3);
    expect(getIgnoredFailureCount('prefs:persist-campaign')).toBe(0);
  });
});
