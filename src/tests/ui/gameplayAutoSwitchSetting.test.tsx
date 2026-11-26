import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { settingsStore } from '@/src/stores/settingsStore';
import { SettingsPanel } from '@/src/ui/features/settings/SettingsPanel';

/**
 * `autoSwitchOnEmpty` was honoured by the weapon system before any control existed in the settings UI,
 * which made the setting unreachable. This asserts the control exists, is wired to the store, and reflects
 * the stored value.
 */
function openGameplayTab() {
  const gameplayTab = screen.getByRole('tab', { name: /^Gameplay$/i });
  fireEvent.mouseDown(gameplayTab, { button: 0, ctrlKey: false });
  fireEvent.click(gameplayTab);
}

describe('Gameplay settings — auto-switch on empty', () => {
  beforeEach(() => {
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof globalThis.ResizeObserver;
    }
    settingsStore.getState().resetDefaults();
  });

  afterEach(() => {
    cleanup();
  });

  it('exposes a switch that writes the setting', () => {
    render(<SettingsPanel onBack={() => {}} />);
    openGameplayTab();

    const toggle = screen.getByRole('switch', { name: /Auto Switch When Dry/i });
    expect(settingsStore.getState().gameplay.autoSwitchOnEmpty).toBe(false);

    act(() => {
      fireEvent.click(toggle);
    });

    expect(settingsStore.getState().gameplay.autoSwitchOnEmpty).toBe(true);
  });

  it('reflects a stored value when the panel opens', () => {
    act(() => {
      settingsStore.getState().updateGameplay({ autoSwitchOnEmpty: true });
    });

    render(<SettingsPanel onBack={() => {}} />);
    openGameplayTab();

    const toggle = screen.getByRole('switch', { name: /Auto Switch When Dry/i });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });
});
