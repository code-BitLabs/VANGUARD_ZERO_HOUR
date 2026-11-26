import React, { useEffect, useRef } from 'react';
import { useGameSessionStore } from '@/src/stores/gameSessionStore';

/**
 * Decorative floating damage readouts. Positions are projected once by
 * `HudSnapshotPublisher.queueDamageNumber`; this layer only animates the rise in CSS so no
 * per-frame projection or store write happens on the tick path.
 *
 * `animationend` is the single removal path. It is delegated from the container because jsdom and
 * some embedded webviews do not expose `AnimationEvent` to React's synthetic event system.
 */
export const HudDamageNumbers = React.memo(function HudDamageNumbers() {
  const damageNumbers = useGameSessionStore((s) => s.damageNumbers);
  const removeDamageNumber = useGameSessionStore((s) => s.removeDamageNumber);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onAnimationEnd = (event: Event): void => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const rawId = target.dataset.damageNumberId;
      if (!rawId) return;
      const id = Number(rawId);
      if (Number.isFinite(id)) removeDamageNumber(id);
    };
    container.addEventListener('animationend', onAnimationEnd);
    return () => container.removeEventListener('animationend', onAnimationEnd);
  }, [removeDamageNumber]);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 pointer-events-none overflow-hidden"
      aria-hidden="true"
    >
      {damageNumbers.map((entry) => (
        <div
          key={entry.id}
          data-testid="hud-damage-number"
          data-damage-number-id={entry.id}
          data-headshot={entry.isHeadshot ? 'true' : 'false'}
          aria-hidden="true"
          className="vg-damage-number absolute font-mono font-bold tabular-nums select-none whitespace-nowrap drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]"
          style={{
            left: `${entry.xPct * 100}%`,
            top: `${entry.yPct * 100}%`,
            fontSize: entry.isHeadshot ? 18 : 15,
            color: entry.isHeadshot ? '#fbbf24' : '#f4f4f5',
          }}
        >
          {Math.round(entry.damage)}
        </div>
      ))}
    </div>
  );
});
