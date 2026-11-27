import { useCallback, useRef, useState } from 'react';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { ExtendedInputAction } from '@/src/engine/input/InputManager';

export interface FiringSides {
  left: boolean;
  right: boolean;
}

export interface HeldVirtualActionsDeps {
  inputManagerRef: React.MutableRefObject<InputManager | null>;
  /** Mirrors the ADS latch so a latched aim is never cleared by another button's release. */
  adsToggledRef: React.MutableRefObject<boolean>;
  endFireLookByPointerId(pointerId: number): void;
}

/**
 * Per-pointer ownership of held virtual actions (FIRE / ADS / CROUCH / JUMP) plus the HUD mirror.
 *
 * Ownership is keyed by pointerId so a second finger pressing the same action does not release it
 * when the first lifts. Refs carry the authoritative ownership for synchronous window-level
 * handlers; the React state only mirrors it for rendering.
 */
export interface HeldVirtualActions {
  heldButtonPointers: React.MutableRefObject<Map<number, ExtendedInputAction[]>>;
  heldFireSides: React.MutableRefObject<Map<number, 'left' | 'right'>>;
  heldActionsUi: Set<ExtendedInputAction>;
  firingSidesUi: FiringSides;
  /** Rebuilds the rendered held-action set and fire sides from the ownership maps. */
  syncUiHeldSet(): void;
  /** Releases everything one pointer held, leaving actions still owned by other pointers. */
  endHoldByPointerId(pointerId: number): void;
  /** Drops every held pointer and the rendered mirror without touching InputManager. */
  clearHeldActions(): void;
}

export function useHeldVirtualActions(deps: HeldVirtualActionsDeps): HeldVirtualActions {
  const { inputManagerRef, adsToggledRef, endFireLookByPointerId } = deps;

  const heldButtonPointers = useRef<Map<number, ExtendedInputAction[]>>(new Map());
  const heldFireSides = useRef<Map<number, 'left' | 'right'>>(new Map());
  const [heldActionsUi, setHeldActionsUi] = useState<Set<ExtendedInputAction>>(new Set());
  const [firingSidesUi, setFiringSidesUi] = useState<FiringSides>({ left: false, right: false });

  const syncUiHeldSet = useCallback(() => {
    const next = new Set<ExtendedInputAction>();
    for (const actions of heldButtonPointers.current.values()) {
      for (const a of actions) next.add(a);
    }
    setHeldActionsUi(next);

    let left = false;
    let right = false;
    for (const side of heldFireSides.current.values()) {
      if (side === 'left') left = true;
      if (side === 'right') right = true;
    }
    setFiringSidesUi({ left, right });
  }, []);

  const clearHeldActions = useCallback(() => {
    heldButtonPointers.current.clear();
    heldFireSides.current.clear();
    setHeldActionsUi(new Set());
    setFiringSidesUi({ left: false, right: false });
  }, []);

  const endHoldByPointerId = useCallback(
    (pointerId: number) => {
      endFireLookByPointerId(pointerId);
      const actions = heldButtonPointers.current.get(pointerId);
      heldFireSides.current.delete(pointerId);
      if (!actions) {
        syncUiHeldSet();
        return;
      }
      heldButtonPointers.current.delete(pointerId);
      const im = inputManagerRef.current;
      for (const a of actions) {
        // A latched ADS stays on until the latch itself is toggled off.
        if (a === 'ads' && adsToggledRef.current) continue;
        const stillHeldByAnotherPointer = Array.from(heldButtonPointers.current.values()).some(
          (arr) => arr.includes(a)
        );
        if (!stillHeldByAnotherPointer) {
          im?.setVirtualActionState(a, false);
        }
      }
      syncUiHeldSet();
    },
    [adsToggledRef, endFireLookByPointerId, inputManagerRef, syncUiHeldSet]
  );

  return {
    heldButtonPointers,
    heldFireSides,
    heldActionsUi,
    firingSidesUi,
    syncUiHeldSet,
    endHoldByPointerId,
    clearHeldActions,
  };
}
