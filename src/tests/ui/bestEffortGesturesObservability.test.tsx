import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MobileSquadCommandStrip } from '@/src/ui/features/hud/MobileSquadCommandStrip';
import { HardwareQaModal } from '@/src/ui/features/settings/HardwareQaModal';
import { gameSessionStore } from '@/src/stores/gameSessionStore';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

function squadHud() {
  const hud = gameSessionStore.getState().hud;
  return {
    ...hud,
    squad: {
      activeOrderLabel: 'FOLLOW',
      activeFormation: 'WEDGE' as const,
      squadMedCharges: 2,
      downedCount: 0,
      nearestDownedOperatorId: null,
      nearestDownedDistanceM: 0,
      playerRevivingOperatorId: null,
      playerReviveProgress: 0,
      operators: [
        {
          id: 'op_1',
          callsign: 'REAPER-1',
          role: 'assault' as const,
          roleBadge: 'ASL',
          health: 100,
          maxHealth: 100,
          armor: 50,
          maxArmor: 50,
          state: 'COMBAT',
          morale: 'STEADY' as const,
          suppressionLevel: 0,
          reasonTag: 'ENGAGING',
          bleedoutRemainingSec: 0,
          reviveProgress: 0,
          reviveChargesRemaining: 1,
          inVehicleId: null,
          isReserve: false,
          distanceToPlayerM: 8,
        },
      ],
    },
  };
}

const STRIP_RECT = {
  left: 610,
  top: 69,
  right: 656,
  bottom: 115,
  width: 46,
  height: 46,
  buttonSizePx: 46,
  overlapsAnyControl: false,
  stickyViewportRatio: 0.12,
};

describe('UI best-effort pointer and clipboard handling', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
    vi.unstubAllGlobals();
  });

  it('keeps the squad strip usable when pointer capture is unsupported', () => {
    Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
      configurable: true,
      value: () => {
        throw new Error('capture unsupported');
      },
    });
    const onIssueCommand = vi.fn();
    render(
      <MobileSquadCommandStrip
        hud={squadHud()}
        stripRect={STRIP_RECT}
        onIssueCommand={onIssueCommand}
      />
    );

    fireEvent.pointerDown(screen.getByTestId('mobile-squad-ping-btn'), { pointerId: 1 });

    expect(getIgnoredFailureCount('squad-strip:capture-pointer')).toBe(1);
  });

  it('still issues the tap order when releasing a pointer capture throws', () => {
    Object.defineProperty(HTMLElement.prototype, 'hasPointerCapture', {
      configurable: true,
      value: () => true,
    });
    Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', {
      configurable: true,
      value: () => {
        throw new Error('capture already gone');
      },
    });
    const onIssueCommand = vi.fn();
    render(
      <MobileSquadCommandStrip
        hud={squadHud()}
        stripRect={STRIP_RECT}
        onIssueCommand={onIssueCommand}
      />
    );
    const button = screen.getByTestId('mobile-squad-ping-btn');

    fireEvent.pointerDown(button, { pointerId: 1 });
    fireEvent.pointerUp(button, { pointerId: 1 });

    expect(getIgnoredFailureCount('squad-strip:release-pointer')).toBe(1);
    // The release failure must not swallow the tap: a zero-distance tap still issues MOVE.
    expect(onIssueCommand).toHaveBeenCalledWith('MOVE', 'mobile_context_ping');
  });

  it('records a blocked clipboard export without breaking the modal', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: {
        writeText: () => Promise.reject(new Error('clipboard blocked')),
      },
    });
    render(<HardwareQaModal open onClose={() => undefined} />);

    fireEvent.click(screen.getByText('Copy JSON'));
    await Promise.resolve();
    await Promise.resolve();

    expect(getIgnoredFailureCount('hardware-qa:clipboard')).toBe(1);
  });
});
