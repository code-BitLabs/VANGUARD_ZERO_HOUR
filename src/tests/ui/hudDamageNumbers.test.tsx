import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gameSessionStore } from '@/src/stores/gameSessionStore';
import { HudDamageNumbers } from '@/src/ui/features/hud/slices/HudDamageNumbers';

describe('HUD floating damage numbers', () => {
  beforeEach(() => {
    gameSessionStore.getState().resetSession();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders a damage number and removes it when the rise animation ends', () => {
    gameSessionStore.getState().pushDamageNumber({
      xPct: 0.5,
      yPct: 0.5,
      damage: 37,
      isHeadshot: true,
    });

    render(<HudDamageNumbers />);

    const number = screen.getByText('37');
    const entry = number.closest('[data-testid="hud-damage-number"]');
    expect(entry).not.toBeNull();
    expect(entry?.getAttribute('aria-hidden')).toBe('true');

    fireEvent(entry as Element, new Event('animationend', { bubbles: true }));

    expect(gameSessionStore.getState().damageNumbers).toHaveLength(0);
    expect(screen.queryByText('37')).toBeNull();
  });
});
