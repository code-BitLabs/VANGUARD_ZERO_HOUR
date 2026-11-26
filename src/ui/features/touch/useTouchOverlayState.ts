import { useCallback, useEffect, useRef, useState } from 'react';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { TouchAdsMode } from '@/src/schemas/settings.schema';
import { uiStore } from '@/src/stores/uiStore';

/**
 * Tactical-kit overlay state, mirrored into the UI store.
 *
 * The store write is queued in a microtask so React's state updater stays pure and the store never
 * observes a half-applied transition. Extracted from MobileTouchControls so the component owns
 * gestures rather than store plumbing.
 */
export function useTacticalOverlay(tacticalOverviewOpen: boolean): {
  tacticalOpen: boolean;
  setTacticalOpen: (nextOrUpdater: boolean | ((prev: boolean) => boolean)) => void;
} {
  const [tacticalOpen, setTacticalOpenState] = useState(false);

  const setTacticalOpen = useCallback((nextOrUpdater: boolean | ((prev: boolean) => boolean)) => {
    setTacticalOpenState((prev) => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
      queueMicrotask(() => {
        uiStore.getState().setTacticalKitOpen(next);
      });
      return next;
    });
  }, []);

  useEffect(() => {
    if (tacticalOverviewOpen) {
      setTacticalOpenState(false);
    }
  }, [tacticalOverviewOpen]);

  useEffect(() => {
    return () => {
      uiStore.getState().setTacticalKitOpen(false);
    };
  }, []);

  return { tacticalOpen, setTacticalOpen };
}

/**
 * ADS latch for toggle-mode touch aiming.
 *
 * The ref mirrors the state so window-level pointer handlers never read a stale latch. Switching
 * back to hold-mode releases a latched ADS immediately.
 */
export function useTouchAdsToggle(
  touchAdsMode: TouchAdsMode,
  inputManagerRef: React.MutableRefObject<InputManager | null>
): {
  adsToggled: boolean;
  setAdsToggled: React.Dispatch<React.SetStateAction<boolean>>;
  adsToggledRef: React.MutableRefObject<boolean>;
} {
  const [adsToggled, setAdsToggled] = useState(false);
  const adsToggledRef = useRef(false);

  useEffect(() => {
    adsToggledRef.current = adsToggled;
  }, [adsToggled]);

  useEffect(() => {
    if (touchAdsMode === 'toggle') return;
    if (!adsToggledRef.current) return;
    adsToggledRef.current = false;
    setAdsToggled(false);
    inputManagerRef.current?.setVirtualActionState('ads', false);
  }, [touchAdsMode, inputManagerRef]);

  return { adsToggled, setAdsToggled, adsToggledRef };
}
