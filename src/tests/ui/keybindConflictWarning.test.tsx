import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { settingsStore } from '@/src/stores/settingsStore';
import { SettingsPanel } from '@/src/ui/features/settings/SettingsPanel';

function openControlsTab() {
  const controlsTab = screen.getByRole('tab', { name: /Controls & Keys/i });
  fireEvent.mouseDown(controlsTab, { button: 0, ctrlKey: false });
  fireEvent.click(controlsTab);
}

function bindWithoutSwap(action: 'reload' | 'forward', keyCode: string) {
  act(() => {
    settingsStore.getState().updateBinding(action, keyCode, { swapOnConflict: false });
  });
}

describe('Keybind conflict warning', () => {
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

  it('names both actions when two of them share a key', () => {
    bindWithoutSwap('reload', 'KeyW');
    render(<SettingsPanel onBack={() => {}} />);
    openControlsTab();

    const warning = screen.getByTestId('keybind-conflict-warning');
    expect(warning.getAttribute('role')).toBe('status');
    expect(warning.textContent).toContain('Move Forward / Vehicle Gas');
    expect(warning.textContent).toContain('Reload');
    expect(warning.textContent).toContain('KeyW');

    // Warning only: nothing offers to rewrite or discard the user's bindings.
    expect(warning.querySelector('button')).toBeNull();
    expect(settingsStore.getState().input.bindings.forward).toBe('KeyW');
    expect(settingsStore.getState().input.bindings.reload).toBe('KeyW');
  });

  it('renders nothing when every binding is unique', () => {
    render(<SettingsPanel onBack={() => {}} />);
    openControlsTab();

    expect(screen.queryByTestId('keybind-conflict-warning')).toBeNull();

    // Jump and Vehicle Handbrake intentionally share Space (infantry vs vehicle context).
    const bindings = settingsStore.getState().input.bindings;
    expect(bindings.jump).toBe('Space');
    expect(bindings.handbrake).toBe('Space');
  });

  it('appears and clears as bindings change, without a reload', () => {
    render(<SettingsPanel onBack={() => {}} />);
    openControlsTab();
    expect(screen.queryByTestId('keybind-conflict-warning')).toBeNull();

    bindWithoutSwap('reload', 'KeyW');

    const warning = screen.getByTestId('keybind-conflict-warning');
    expect(warning.textContent).toContain('Move Forward / Vehicle Gas');
    expect(warning.textContent).toContain('Reload');

    bindWithoutSwap('reload', 'KeyX');
    expect(screen.queryByTestId('keybind-conflict-warning')).toBeNull();
  });
});
