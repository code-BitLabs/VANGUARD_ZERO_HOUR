import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WEAPON_BY_ID } from '@/src/data/weapons';
import { progressionStore } from '@/src/stores/progressionStore';
import { AttachmentBenchPanel } from '@/src/ui/features/armory/AttachmentBenchPanel';
import { AttachmentWorkbenchDrawer } from '@/src/ui/features/campaign/AttachmentWorkbenchDrawer';

describe('Shared attachment bench model — armory panel and campaign workbench agree on unlock gating', () => {
  beforeEach(() => {
    window.localStorage.clear();
    progressionStore.getState().resetAllProgress();
    progressionStore.setState((prev) => ({
      save: {
        ...prev.save,
        requisitionPoints: 1200,
        unlockedAttachments: ['assault_rifle:optic_reflex_micro'],
      },
    }));
  });

  afterEach(() => {
    cleanup();
  });

  it('treats scoped weapon unlocks as equipped in both surfaces', () => {
    render(<AttachmentBenchPanel weapon={WEAPON_BY_ID.assault_rifle} onUiClick={vi.fn()} />);
    const panelItem = screen.getByTestId('attachment-item-optic_reflex_micro');
    expect(within(panelItem).getByRole('button', { name: /EQUIP/i })).toBeTruthy();
    expect(within(panelItem).queryByRole('button', { name: /UNLOCK/i })).toBeNull();
    cleanup();

    render(
      <AttachmentWorkbenchDrawer
        open
        weaponId="assault_rifle"
        slotLabel="Primary Weapon"
        onClose={vi.fn()}
        onOpenFullArmory={vi.fn()}
        onUiClick={vi.fn()}
      />
    );
    const workbenchRow = screen.getByTestId('workbench-att-optic_reflex_micro');
    expect(within(workbenchRow).getByTestId('workbench-equip-optic_reflex_micro')).toBeTruthy();
    expect(screen.queryByTestId('workbench-unlock-optic_reflex_micro')).toBeNull();
  });

  it('disables unlocking in both surfaces when mastery kills are below the attachment requirement', () => {
    render(<AttachmentBenchPanel weapon={WEAPON_BY_ID.assault_rifle} onUiClick={vi.fn()} />);
    const panelUnlock = within(screen.getByTestId('attachment-item-optic_acog_3x')).getByRole(
      'button',
      { name: /KILLS/i }
    );
    expect(panelUnlock.hasAttribute('disabled')).toBe(true);
    cleanup();

    render(
      <AttachmentWorkbenchDrawer
        open
        weaponId="assault_rifle"
        slotLabel="Primary Weapon"
        onClose={vi.fn()}
        onOpenFullArmory={vi.fn()}
        onUiClick={vi.fn()}
      />
    );
    const drawerUnlock = screen.getByTestId('workbench-unlock-optic_acog_3x');
    expect(drawerUnlock.hasAttribute('disabled')).toBe(true);
  });

  it('keeps the workbench draft guard while its staged stat deltas come from the shared model', () => {
    progressionStore.setState((prev) => ({
      save: { ...prev.save, unlockedAttachments: [] },
    }));
    render(
      <AttachmentWorkbenchDrawer
        open
        weaponId="assault_rifle"
        slotLabel="Primary Weapon"
        onClose={vi.fn()}
        onOpenFullArmory={vi.fn()}
        onUiClick={vi.fn()}
      />
    );

    expect(screen.getByText(/0\/5 Slots Active/i)).toBeTruthy();
    fireEvent.click(screen.getByTestId('workbench-unlock-optic_reflex_micro'));
    expect(screen.queryByTestId('workbench-discard-confirm')).toBeNull();
    expect(screen.getByText(/1\/5 Slots Active/i)).toBeTruthy();
    fireEvent.click(screen.getByTestId('workbench-close-btn'));
    expect(screen.getByTestId('workbench-discard-confirm')).toBeTruthy();
  });
});
