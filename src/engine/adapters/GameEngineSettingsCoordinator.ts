import { InputManager } from '@/src/engine/input/InputManager';
import { GraphicsAdaptiveCoordinator } from '@/src/engine/adapters/GraphicsAdaptiveCoordinator';
import { AudioManager } from '@/src/audio/AudioManager';
import { SpatialAcousticEngine } from '@/src/audio/SpatialAcousticEngine';
import { GameLoop } from '@/src/engine/GameLoop';
import { ResourceManager } from '@/src/core/ResourceManager';
import { settingsStore } from '@/src/stores/settingsStore';
import { audioSettingsStore } from '@/src/stores/audioSettingsStore';
import { uiStore } from '@/src/stores/uiStore';
import { isDeveloperModeActiveForSetting } from '@/src/data/devMode';

export interface SettingsCoordinatorDeps {
  input: InputManager;
  graphicsCoordinator: GraphicsAdaptiveCoordinator;
  audio: AudioManager;
  spatialAcoustics: SpatialAcousticEngine;
  loop: GameLoop;
  resourceManager: ResourceManager;
  releasePointerLockForDebug: () => void;
  requestPointerLock: () => void;
  pauseMission: () => void;
  /**
   * Port to the camera authority. Settings are presentation input; the engine host forwards this to
   * `SimulationWorld.setBaseFov` so the next fixed tick recaptures the pose. Passing a callback keeps
   * the world out of this adapter.
   */
  onFovChanged: (fov: number) => void;
}

export class GameEngineSettingsCoordinator {
  private readonly unsubscribers: Array<() => void> = [];

  constructor(private readonly deps: SettingsCoordinatorDeps) {}

  public bindReactiveSettings(): void {
    let prevInput = settingsStore.getState().input;
    let prevGraphics = settingsStore.getState().graphics;

    this.unsubscribers.push(
      settingsStore.subscribe((state) => {
        if (state.input !== prevInput) {
          prevInput = state.input;
          this.deps.input.updateSettings(state.input);
        }
        if (state.graphics !== prevGraphics) {
          const previousFov = prevGraphics.fov;
          prevGraphics = state.graphics;
          this.deps.graphicsCoordinator.applyGraphicsSettings(state.graphics, true);
          // The simulation owns the camera FOV, so a live slider move has to reach it explicitly;
          // otherwise it only takes effect on the next mission load.
          if (state.graphics.fov !== previousFov) {
            this.deps.onFovChanged(state.graphics.fov);
          }
        }
      }),
      audioSettingsStore.subscribe((state) => {
        this.deps.audio.applySettings(state);
        this.deps.spatialAcoustics.configure({
          spatialEnabled: state.spatialAudioEnabled,
          reverbEnabled: state.environmentalReverbEnabled,
          dynamicRange: state.dynamicRange,
        });
      }),
      uiStore.subscribe(
        (s) => ({
          open: s.combatDebugOpen,
          collapsed: s.combatDebugCollapsed,
          screen: s.screen,
        }),
        ({ open, collapsed, screen }) => {
          if (screen === 'playing' && open && !collapsed) {
            this.deps.releasePointerLockForDebug();
          }
        },
        {
          equalityFn: (a, b) =>
            a.open === b.open && a.collapsed === b.collapsed && a.screen === b.screen,
        }
      ),
      uiStore.subscribe(
        (s) => s.debugSimPaused,
        (debugSimPaused) => {
          if (uiStore.getState().screen === 'playing') {
            this.deps.loop.setPaused(debugSimPaused);
          }
        }
      )
    );

    // [F3] Performance Diagnostics, [F4] Combat Debug Overlay, and [Tab] Tactical Overview
    this.deps.resourceManager.trackEventListener(
      window,
      'keydown',
      ((e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        const devActive = isDeveloperModeActiveForSetting(
          settingsStore.getState().developer.devModeEnabled
        );
        if (e.code === 'F3') {
          if (!devActive) return;
          e.preventDefault();
          uiStore.getState().toggleDiagnostics();
        } else if (e.code === 'F4') {
          if (!devActive) return;
          e.preventDefault();
          const ui = uiStore.getState();
          if (e.shiftKey) {
            if (!ui.combatDebugOpen) {
              ui.setCombatDebugCollapsed(false);
              ui.setCombatDebugOpen(true);
              this.deps.releasePointerLockForDebug();
            } else {
              ui.toggleCombatDebugCollapsed();
              if (!uiStore.getState().combatDebugCollapsed) {
                this.deps.releasePointerLockForDebug();
              }
            }
          } else if (!ui.combatDebugOpen) {
            ui.setCombatDebugCollapsed(false);
            ui.setCombatDebugOpen(true);
            this.deps.releasePointerLockForDebug();
          } else if (ui.combatDebugCollapsed && this.deps.input.isPointerLocked()) {
            ui.setCombatDebugCollapsed(false);
            this.deps.releasePointerLockForDebug();
          } else {
            ui.setCombatDebugOpen(false);
          }
        } else if (
          (e.code === (settingsStore.getState().input.bindings.tacticalOverview ?? 'Tab') ||
            e.code === 'Tab') &&
          uiStore.getState().screen === 'playing'
        ) {
          e.preventDefault();
          uiStore.getState().toggleTacticalOverview();
          if (this.deps.input.isPointerLocked()) {
            this.deps.releasePointerLockForDebug();
          } else if (!uiStore.getState().tacticalOverviewOpen) {
            this.deps.requestPointerLock();
          }
        }
      }) as EventListener,
      'shared'
    );

    const handleLifecycleHide = () => {
      this.deps.input.exitPointerLock();
      this.deps.input.clearAllInputs();
      this.deps.audio.suspend();
      if (uiStore.getState().screen === 'playing') {
        this.deps.pauseMission();
      }
    };

    this.deps.resourceManager.trackEventListener(
      document,
      'visibilitychange',
      () => {
        if (document.hidden) {
          handleLifecycleHide();
        } else {
          this.deps.audio.resume();
        }
      },
      'shared'
    );

    this.deps.resourceManager.trackEventListener(window, 'pagehide', handleLifecycleHide, 'shared');
    this.deps.resourceManager.trackEventListener(
      window,
      'pageshow',
      () => {
        if (!document.hidden) {
          this.deps.audio.resume();
        }
      },
      'shared'
    );
  }

  public dispose(): void {
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
  }
}
