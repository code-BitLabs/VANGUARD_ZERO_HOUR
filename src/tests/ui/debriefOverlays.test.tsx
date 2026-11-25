import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gameSessionStore } from '@/src/stores/gameSessionStore';
import { missionSelectionStore } from '@/src/stores/missionSelectionStore';
import { DebriefScreen } from '@/src/ui/features/overlays/Overlays';

const BASE_RESULT = {
  difficulty: 'normal' as const,
  score: 1800,
  grade: 'S' as const,
  xpEarned: 240,
  requisitionEarned: 120,
  kills: 24,
  headshots: 9,
  airKills: 0,
  durationSec: 372,
  accuracyPct: 58,
  deploymentMode: 'fireteam' as const,
  replayMode: 'canonical' as const,
};

function renderDebrief(overrides: Record<string, unknown> = {}) {
  gameSessionStore.getState().setDebrief({
    ...BASE_RESULT,
    missionId: 2,
    victory: true,
    newAchievements: [],
    canRestartCheckpoint: false,
    ...overrides,
  });
  const callbacks = {
    onRetry: vi.fn(),
    onChangeDifficulty: vi.fn(),
    onNextMission: vi.fn(),
    onReturnMenu: vi.fn(),
  };
  render(<DebriefScreen {...callbacks} />);
  return callbacks;
}

describe('Debrief overlays — dedicated victory/defeat dialogs behind one shell', () => {
  beforeEach(() => {
    missionSelectionStore.setState({ selectedMissionId: 2, difficulty: 'normal' });
  });

  afterEach(() => {
    cleanup();
    gameSessionStore.getState().setDebrief(null);
  });

  it('renders the victory dialog with grade, squad context and a Next Operation action', () => {
    const callbacks = renderDebrief();

    const dialog = screen.getByRole('dialog', { name: /Operation Accomplished/i });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByTestId('debrief-grade-badge').textContent).toBe('S');
    expect(screen.getByTestId('debrief-deployment-mode').textContent).toMatch(/FIRETEAM SQUAD/i);

    // Victory never shows the defeat-only difficulty redeploy control
    expect(screen.queryByTestId('debrief-difficulty-easy')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Next Operation/i }));
    expect(callbacks.onNextMission).toHaveBeenCalledWith(3);
  });

  it('omits Next Operation after the final operation while keeping replay available', () => {
    const callbacks = renderDebrief({ missionId: 5 });

    expect(screen.queryByRole('button', { name: /Next Operation/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Replay Mission/i }));
    expect(callbacks.onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders the defeat dialog with fatal telemetry, difficulty switching and Escape-to-HQ', () => {
    const callbacks = renderDebrief({
      victory: false,
      grade: 'F',
      canRestartCheckpoint: true,
      fatalSource: {
        unitId: 'enemy_7',
        squadId: 'squad_bravo',
        domain: 'ground',
        weaponClass: 'enemy_sniper',
        hitZone: 'head',
        timestampSec: 42,
        attackerArchetype: 'Marksman',
        attackerName: 'Viper 2',
        weaponLabel: 'SVD Dragunov',
        distanceMeters: 84,
        rawDamage: 145,
        healthLost: 100,
        armorAbsorbed: 45,
        inVehicle: false,
        incomingAngleRad: 0.4,
      },
    });

    expect(screen.getByRole('dialog', { name: /Mission Failed/i })).toBeTruthy();
    expect(screen.getByTestId('debrief-fatal-breakdown').textContent).toMatch(/Viper 2/);
    expect(screen.getByTestId('debrief-grade-badge').textContent).toBe('F');

    fireEvent.click(screen.getByTestId('debrief-difficulty-hard'));
    expect(callbacks.onChangeDifficulty).toHaveBeenCalledWith('hard');
    expect(missionSelectionStore.getState().difficulty).toBe('hard');
    expect(callbacks.onRetry).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(callbacks.onReturnMenu).toHaveBeenCalledTimes(1);
  });
});
