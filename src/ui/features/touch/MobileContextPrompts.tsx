import React from 'react';
import { Hand } from 'lucide-react';

/**
 * Center-screen contextual prompts (strategic strike authorization and world interact).
 * Tap dispatch stays in MobileTouchControls via the on* press callbacks.
 */
export interface MobileContextPromptsProps {
  bottomPx: number;
  nukePendingConfirmSec: number;
  interactPrompt: string | null;
  onConfirmNuke: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onCancelNuke: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onInteract: (e: React.PointerEvent<HTMLButtonElement>) => void;
}

export const MobileContextPrompts: React.FC<MobileContextPromptsProps> = React.memo(
  function MobileContextPrompts({
    bottomPx,
    nukePendingConfirmSec,
    interactPrompt,
    onConfirmNuke,
    onCancelNuke,
    onInteract,
  }) {
    return (
      /* Center Contextual Prompts (Interact / Nuke Auth) */
      <div
        className="pointer-events-none fixed left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 z-30"
        style={{ bottom: `${bottomPx}px` }}
      >
        {nukePendingConfirmSec > 0 && (
          <div className="pointer-events-auto flex items-center gap-2 bg-[#1b1010]/95 border border-red-500 p-1.5 rounded-sm">
            <button
              type="button"
              data-testid="touch-btn-confirm-nuke"
              style={{ touchAction: 'none' }}
              onPointerDown={onConfirmNuke}
              className="touch-none touch-none-surface min-w-[44px] min-h-[44px] px-3 bg-red-600 text-white font-mono text-[11px] font-bold uppercase rounded-sm"
            >
              Confirm Strike
            </button>
            <button
              type="button"
              data-testid="touch-btn-cancel-nuke"
              style={{ touchAction: 'none' }}
              onPointerDown={onCancelNuke}
              className="touch-none touch-none-surface min-w-[44px] min-h-[44px] px-3 bg-zinc-800 text-zinc-200 font-mono text-[11px] uppercase rounded-sm"
            >
              Cancel
            </button>
          </div>
        )}

        {interactPrompt && (
          <button
            type="button"
            data-testid="touch-btn-interact"
            aria-label={interactPrompt}
            style={{ touchAction: 'none' }}
            onPointerDown={onInteract}
            className="pointer-events-auto touch-none touch-none-surface min-w-[48px] min-h-[44px] px-4 bg-[#0B0E11]/90 border-2 border-amber-400 text-amber-300 font-mono text-xs font-bold uppercase rounded-full flex items-center gap-1.5 shadow-lg"
          >
            <Hand className="w-4 h-4 shrink-0" />
            <span>{interactPrompt.replace('[E] ', '')}</span>
          </button>
        )}
      </div>
    );
  }
);
