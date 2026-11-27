import { useEffect, useRef } from 'react';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { InputSettings } from '@/src/schemas/settings.schema';
import { useSettingsStore } from '@/src/stores/settingsStore';
import { useViewportMode } from '@/src/ui/app/useViewportMode';
import type { ViewportMetrics } from '@/src/ui/app/useViewportMode';

export interface TouchControlEnvironment {
  /** Current touch/input settings; also the layout engine's input. */
  inputSettings: InputSettings;
  viewport: ViewportMetrics;
  /** Root surface, used for the TouchEvent fallback listeners. */
  rootRef: React.MutableRefObject<HTMLDivElement | null>;
  stickBaseRef: React.MutableRefObject<HTMLDivElement | null>;
  wheelDiscRef: React.MutableRefObject<HTMLDivElement | null>;
  /** Set by element-level move handlers so the window bridge never applies a move twice. */
  lastHandledMoveEvent: React.MutableRefObject<Event | null>;
  inputManagerRef: React.MutableRefObject<InputManager | null>;
  inVehicleRef: React.MutableRefObject<boolean>;
  touchDeadzoneRef: React.MutableRefObject<number>;
  autoSprintRef: React.MutableRefObject<boolean>;
  autoSprintThresholdRef: React.MutableRefObject<number>;
}

/**
 * Runtime environment of the touch layer: reactive settings and viewport metrics, plus the refs
 * the window-level listeners read.
 *
 * The listeners cannot use React state — a pointermove must see the setting that is current right
 * now, not the one from the last render — so each reactive value is mirrored into a ref. The
 * mirroring effect runs before any gesture hook so the refs are correct on the first gesture.
 */
export function useTouchControlEnvironment(
  inputManager: InputManager | null,
  inVehicle: boolean
): TouchControlEnvironment {
  const inputSettings = useSettingsStore((s) => s.input);
  const viewport = useViewportMode();

  const rootRef = useRef<HTMLDivElement | null>(null);
  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const wheelDiscRef = useRef<HTMLDivElement | null>(null);
  const lastHandledMoveEvent = useRef<Event | null>(null);

  const inputManagerRef = useRef<InputManager | null>(inputManager);
  const inVehicleRef = useRef<boolean>(inVehicle);
  const touchDeadzoneRef = useRef<number>(inputSettings.touchDeadzone);
  const autoSprintRef = useRef<boolean>(inputSettings.autoSprint);
  const autoSprintThresholdRef = useRef<number>(inputSettings.touchAutoSprintThreshold);

  const { touchDeadzone, autoSprint, touchAutoSprintThreshold } = inputSettings;

  useEffect(() => {
    inputManagerRef.current = inputManager;
    inVehicleRef.current = inVehicle;
    touchDeadzoneRef.current = touchDeadzone;
    autoSprintRef.current = autoSprint;
    autoSprintThresholdRef.current = touchAutoSprintThreshold;
  }, [inputManager, inVehicle, touchDeadzone, autoSprint, touchAutoSprintThreshold]);

  return {
    inputSettings,
    viewport,
    rootRef,
    stickBaseRef,
    wheelDiscRef,
    lastHandledMoveEvent,
    inputManagerRef,
    inVehicleRef,
    touchDeadzoneRef,
    autoSprintRef,
    autoSprintThresholdRef,
  };
}
