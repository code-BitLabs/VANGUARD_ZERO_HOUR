import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { missionSelectionStore } from '@/src/stores/missionSelectionStore';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

/** Persistent storage that refuses every write the way a full disk does, without touching RAM fallback. */
function installQuotaRejectingStorage(): void {
  const quotaError = new Error('quota exceeded');
  quotaError.name = 'QuotaExceededError';
  const storage: Storage = {
    length: 0,
    clear() {},
    getItem: () => null,
    key: () => null,
    removeItem() {},
    setItem() {
      throw quotaError;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: storage,
  });
}

describe('campaign preference persistence', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalLocalStorage) {
      Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
    }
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

  it('counts a rejected write and still applies the selection in memory', () => {
    installQuotaRejectingStorage();

    missionSelectionStore.getState().setSelectedMission(4);

    // The session keeps working on the in-memory selection; only reload durability is lost.
    expect(missionSelectionStore.getState().selectedMissionId).toBe(4);
    expect(getIgnoredFailureCount('missionSelection:persist')).toBe(1);
    // Serialization succeeded, so the distinct serialization scope must stay silent.
    expect(getIgnoredFailureCount('prefs:persist-campaign')).toBe(0);
  });

  it('does not count a healthy persistence write', () => {
    missionSelectionStore.getState().setSelectedMission(3);

    expect(missionSelectionStore.getState().selectedMissionId).toBe(3);
    expect(getIgnoredFailureCount('missionSelection:persist')).toBe(0);
    expect(getIgnoredFailureCount('prefs:persist-campaign')).toBe(0);
  });
});
