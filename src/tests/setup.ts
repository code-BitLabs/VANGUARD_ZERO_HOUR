import { afterEach, vi } from 'vitest';

// Provide deterministic in-memory Storage in pure Node workers so tests exercising
// SaveManager / SettingsManager / stores don't require jsdom or emit Node --localstorage warnings.
if (typeof globalThis.localStorage === 'undefined') {
  const backing = new Map<string, string>();
  const memoryStorage: Storage = {
    get length() {
      return backing.size;
    },
    clear() {
      backing.clear();
    },
    getItem(key: string) {
      return backing.has(key) ? backing.get(key)! : null;
    },
    key(index: number) {
      return Array.from(backing.keys())[index] ?? null;
    },
    removeItem(key: string) {
      backing.delete(key);
    },
    setItem(key: string, value: string) {
      backing.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: memoryStorage,
    configurable: true,
    writable: true,
  });
}

import { setDevModeEnvOverrideForTests } from '@/src/data/devMode';
import { clearMemoryStorageFallbackForTests } from '@/src/storage/safeStorage';
import { audioSettingsStore } from '@/src/stores/audioSettingsStore';
import { gameSessionStore } from '@/src/stores/gameSessionStore';
import { missionSelectionStore } from '@/src/stores/missionSelectionStore';
import { progressionStore } from '@/src/stores/progressionStore';
import { settingsStore } from '@/src/stores/settingsStore';
import { uiStore } from '@/src/stores/uiStore';

afterEach(() => {
  vi.unstubAllGlobals();
  setDevModeEnvOverrideForTests(null);
  clearMemoryStorageFallbackForTests();
  try {
    globalThis.localStorage?.clear();
  } catch {
    // ignore
  }

  gameSessionStore.getState().resetSession();
  audioSettingsStore.getState().resetAudio();
  settingsStore.getState().resetDefaults();
  progressionStore.getState().resetAllProgress();
  missionSelectionStore.getState().resetDismissedHints();
  missionSelectionStore.setState({
    selectedMissionId: 1,
    difficulty: 'normal',
    replayMode: 'canonical',
    deploymentMode: 'solo',
    missionDeploymentModes: {},
    hasConfirmedDeploymentMode: false,
    hasSeenCampaignBriefing: false,
    seenMissionBriefings: {},
  });
  uiStore.setState({
    screen: 'title',
    previousMenuScreen: 'title',
    pointerLocked: false,
    diagnosticsOpen: false,
    combatDebugOpen: false,
    combatDebugCollapsed: false,
    debugSimPaused: false,
    contextLost: false,
    isPortraitBlocked: false,
    touchHudOverride: null,
    tacticalOverviewOpen: false,
    tacticalKitOpen: false,
    toast: null,
  });
});
