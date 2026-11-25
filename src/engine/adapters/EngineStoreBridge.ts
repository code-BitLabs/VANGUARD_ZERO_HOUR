import { audioSettingsStore } from '@/src/stores/audioSettingsStore';
import { gameSessionStore } from '@/src/stores/gameSessionStore';
import { missionSelectionStore } from '@/src/stores/missionSelectionStore';
import { progressionStore } from '@/src/stores/progressionStore';
import { settingsStore } from '@/src/stores/settingsStore';
import { uiStore } from '@/src/stores/uiStore';

/**
 * The single adapter between the engine host and reactive Zustand stores.
 *
 * `GameEngine` and other non-adapter engine modules read stores only through this
 * bridge, so the architecture gate can keep engine -> stores edges forbidden.
 *
 * Settings and audio settings are snapshotted and refreshed by subscription because
 * they are read from the fixed-step hot path. Zustand action functions are stable
 * across state updates, so calling an action from a snapshot is safe.
 */
export class EngineStoreBridge {
  private settingsSnapshot = settingsStore.getState();
  private audioSnapshot = audioSettingsStore.getState();
  private readonly unsubscribers: Array<() => void> = [];

  constructor() {
    this.unsubscribers.push(
      settingsStore.subscribe((state) => {
        this.settingsSnapshot = state;
      }),
      audioSettingsStore.subscribe((state) => {
        this.audioSnapshot = state;
      })
    );
  }

  public get settings() {
    return this.settingsSnapshot;
  }

  public get audioSettings() {
    return this.audioSnapshot;
  }

  public get ui() {
    return uiStore.getState();
  }

  public get progression() {
    return progressionStore.getState();
  }

  public get mission() {
    return missionSelectionStore.getState();
  }

  public get session() {
    return gameSessionStore.getState();
  }

  public dispose(): void {
    for (let i = 0; i < this.unsubscribers.length; i++) {
      this.unsubscribers[i]();
    }
    this.unsubscribers.length = 0;
  }
}
