import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoreApi } from 'zustand/vanilla';
import type { MissionSelectionState } from '@/src/stores/missionSelectionStore';
import type { SettingsStoreState } from '@/src/stores/settingsStore';

const CAMPAIGN_PREF_KEY = 'vanguard_zero_hour_campaign_pref_v1';
const SETTINGS_KEY = 'vanguard_zero_hour_settings_v2';

type SettingsStore = StoreApi<SettingsStoreState>;

// The stores read their persisted state at module init, so each scenario reloads the modules after
// seeding storage / the gameplay setting. That mirrors a fresh browser profile rather than
// mutating store state the module already captured.
async function loadSettingsStore(): Promise<SettingsStore> {
  const mod = await import('@/src/stores/settingsStore');
  return mod.settingsStore;
}

async function loadMissionSelectionStore(): Promise<StoreApi<MissionSelectionState>> {
  const mod = await import('@/src/stores/missionSelectionStore');
  return mod.missionSelectionStore;
}

function seedCampaignPref(pref: Record<string, unknown>): void {
  globalThis.localStorage.setItem(CAMPAIGN_PREF_KEY, JSON.stringify(pref));
}

describe('mission selection default deployment mode', () => {
  beforeEach(() => {
    vi.resetModules();
    globalThis.localStorage.clear();
  });

  it('seeds a fresh profile from the defaultDeploymentMode setting', async () => {
    const settings = await loadSettingsStore();
    settings.getState().updateGameplay({ defaultDeploymentMode: 'solo' });

    const mission = await loadMissionSelectionStore();

    expect(mission.getState().deploymentMode).toBe('solo');
  });

  it('keeps the built-in fireteam default when the setting says fireteam', async () => {
    const settings = await loadSettingsStore();
    settings.getState().updateGameplay({ defaultDeploymentMode: 'fireteam' });

    const mission = await loadMissionSelectionStore();

    expect(mission.getState().deploymentMode).toBe('fireteam');
  });

  it('never overrides an explicitly persisted campaign choice', async () => {
    seedCampaignPref({ deploymentMode: 'solo' });
    const settings = await loadSettingsStore();
    settings.getState().updateGameplay({ defaultDeploymentMode: 'fireteam' });

    const mission = await loadMissionSelectionStore();

    expect(mission.getState().deploymentMode).toBe('solo');
  });

  it('falls back to the setting when a stored pref carries no deployment mode', async () => {
    seedCampaignPref({ selectedMissionId: 2 });
    const settings = await loadSettingsStore();
    settings.getState().updateGameplay({ defaultDeploymentMode: 'solo' });

    const mission = await loadMissionSelectionStore();

    expect(mission.getState().deploymentMode).toBe('solo');
    expect(mission.getState().selectedMissionId).toBe(2);
  });

  it('re-resolves the setting when the campaign prefs are reloaded without a stored mode', async () => {
    const settings = await loadSettingsStore();
    const mission = await loadMissionSelectionStore();
    expect(mission.getState().deploymentMode).toBe('fireteam');

    settings.getState().updateGameplay({ defaultDeploymentMode: 'solo' });
    mission.getState().reloadPersistedPrefs();

    expect(mission.getState().deploymentMode).toBe('solo');
  });

  it('ignores an invalid stored setting and falls back to fireteam without throwing', async () => {
    globalThis.localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({ version: 2, gameplay: { defaultDeploymentMode: 'orbital_drop' } })
    );

    await loadSettingsStore();
    const mission = await loadMissionSelectionStore();

    expect(mission.getState().deploymentMode).toBe('fireteam');
  });
});
