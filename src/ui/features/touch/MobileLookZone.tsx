import React from 'react';

/**
 * Right-hand 360° camera look surface. Pointer bookkeeping (capture, pointer ids, look deltas)
 * remains in MobileTouchControls; this is only the hit surface.
 */
export interface MobileLookZoneProps {
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerEnd: (e: React.PointerEvent<HTMLDivElement>) => void;
}

export const MobileLookZone: React.FC<MobileLookZoneProps> = React.memo(function MobileLookZone({
  onPointerDown,
  onPointerMove,
  onPointerEnd,
}) {
  return (
    /* Right Independent 360-Degree Camera Look Surface */
    <div
      data-testid="touch-look-zone"
      aria-label="Touch Aim Look Zone"
      style={{ touchAction: 'none' }}
      className="pointer-events-auto touch-none touch-none-surface fixed top-0 bottom-0 right-0 left-[40%]"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
    />
  );
});
