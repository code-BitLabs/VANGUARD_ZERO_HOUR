import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { progressionStore } from '@/src/stores/progressionStore';
import { AttachmentWorkbenchDrawer } from '@/src/ui/features/campaign/AttachmentWorkbenchDrawer';
import { PauseOverlay } from '@/src/ui/features/overlays/Overlays';
import { Switch } from '@/src/ui/primitives/Controls';

function PauseHarness({ onResume }: { onResume: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open Pause
      </button>
      {open && (
        <PauseOverlay
          onResume={() => {
            onResume();
            setOpen(false);
          }}
          onRestartCheckpoint={vi.fn()}
          onAbort={vi.fn()}
        />
      )}
    </>
  );
}

describe('Custom dialog accessibility — focus trap, Escape and focus restore', () => {
  afterEach(() => {
    cleanup();
    progressionStore.getState().resetAllProgress();
  });

  it('PauseOverlay focuses the primary action, traps Tab, resumes on Escape and restores focus to the launcher', () => {
    const onResume = vi.fn();
    render(<PauseHarness onResume={onResume} />);

    const launcher = screen.getByRole('button', { name: /Open Pause/i });
    launcher.focus();
    fireEvent.click(launcher);

    const dialog = screen.getByRole('dialog', { name: /Mission Paused/i });
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    const resumeButton = screen.getByRole('button', { name: /Resume Combat/i });
    expect(document.activeElement).toBe(resumeButton);

    // Shift+Tab from the first focusable element wraps to the last one inside the dialog
    fireEvent.keyDown(resumeButton, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Abort to HQ/i }));

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onResume).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: /Mission Paused/i })).toBeNull();
    expect(document.activeElement).toBe(launcher);
  });

  it('AttachmentWorkbenchDrawer guards unsaved drafts on Escape and closes cleanly once applied', () => {
    progressionStore.getState().resetAllProgress();
    progressionStore.setState((prev) => ({
      save: { ...prev.save, requisitionPoints: 1200 },
    }));
    const onClose = vi.fn();
    const onOpenFullArmory = vi.fn();

    render(
      <AttachmentWorkbenchDrawer
        open
        weaponId="assault_rifle"
        slotLabel="Primary Weapon"
        onClose={onClose}
        onOpenFullArmory={onOpenFullArmory}
        onUiClick={vi.fn()}
      />
    );

    expect(screen.getByRole('dialog', { name: /Attachment Workbench/i })).toBeTruthy();

    // Unlocking stages the attachment so the draft guard activates
    fireEvent.click(screen.getByTestId('workbench-unlock-optic_reflex_micro'));
    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.getByTestId('workbench-discard-confirm')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();

    // Discarding the draft closes the drawer
    fireEvent.click(screen.getByTestId('workbench-confirm-discard'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('commits staged attachments before handing off to the Full Armory screen', () => {
    progressionStore.getState().resetAllProgress();
    progressionStore.setState((prev) => ({
      save: { ...prev.save, requisitionPoints: 1200 },
    }));
    const onOpenFullArmory = vi.fn();

    render(
      <AttachmentWorkbenchDrawer
        open
        weaponId="assault_rifle"
        slotLabel="Primary Weapon"
        onClose={vi.fn()}
        onOpenFullArmory={onOpenFullArmory}
        onUiClick={vi.fn()}
      />
    );

    fireEvent.click(screen.getByTestId('workbench-unlock-optic_reflex_micro'));
    fireEvent.click(screen.getByTestId('workbench-open-armory-btn'));

    expect(onOpenFullArmory).toHaveBeenCalledTimes(1);
    expect(
      progressionStore.getState().save.weaponAttachments.assault_rifle.optic
    ).toBe('optic_reflex_micro');
  });

  it('Switch forwards aria-label and aria-describedby to the switch role', () => {
    render(
      <>
        <span id="hint-recoil">Reduces camera kick.</span>
        <Switch
          checked
          aria-label="Recoil mitigation"
          aria-describedby="hint-recoil"
          onCheckedChange={vi.fn()}
        />
      </>
    );

    const control = screen.getByRole('switch', { name: 'Recoil mitigation' });
    expect(control.getAttribute('aria-describedby')).toBe('hint-recoil');
    expect(control.getAttribute('aria-checked')).toBe('true');
  });
});
