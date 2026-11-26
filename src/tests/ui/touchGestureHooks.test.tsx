import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InputManager } from '@/src/engine/input/InputManager';
import { useLookGesture } from '@/src/ui/features/touch/useLookGesture';
import { useStickGesture } from '@/src/ui/features/touch/useStickGesture';
import { useVehiclePointerInput } from '@/src/ui/features/touch/useVehiclePointerInput';

function makeInput() {
  const im = {
    addVirtualLookDelta: vi.fn(),
    setVirtualMoveAxes: vi.fn(),
    setVirtualActionState: vi.fn(),
    setVirtualVehicleSteerAxis: vi.fn(),
    setVirtualVehicleSteerButton: vi.fn(),
    setVirtualVehiclePedal: vi.fn(),
    setVirtualVehicleHandbrake: vi.fn(),
  };
  return {
    im,
    ref: { current: im as unknown as InputManager } as React.MutableRefObject<InputManager | null>,
  };
}

describe('useLookGesture', () => {
  it('applies look delta only for the owning pointer', () => {
    const { im, ref } = makeInput();
    const { result } = renderHook(() => useLookGesture(ref));

    act(() => result.current.startLookGesture(1, 0, 0));
    act(() => result.current.moveLookByPointerId(2, 40, 40));
    expect(im.addVirtualLookDelta).not.toHaveBeenCalled();

    act(() => result.current.moveLookByPointerId(1, 10, -5));
    expect(im.addVirtualLookDelta).toHaveBeenCalledWith(10, -5);
  });

  it('does not engage fire-drag look inside the 4px dead zone', () => {
    const { im, ref } = makeInput();
    const { result } = renderHook(() => useLookGesture(ref));

    act(() => result.current.beginFireLook(2, 100, 100));
    act(() => result.current.moveFireLookByPointerId(2, 103, 100));
    expect(result.current.fireLookDragEngaged.current).toBe(false);
    expect(im.addVirtualLookDelta).not.toHaveBeenCalled();

    act(() => result.current.moveFireLookByPointerId(2, 110, 100));
    expect(result.current.fireLookDragEngaged.current).toBe(true);
    expect(im.addVirtualLookDelta).toHaveBeenCalled();
  });

  it('suppresses fire-drag look while the look zone owns a pointer', () => {
    const { im, ref } = makeInput();
    const { result } = renderHook(() => useLookGesture(ref));

    act(() => result.current.startLookGesture(1, 0, 0));
    act(() => result.current.beginFireLook(2, 0, 0));
    act(() => result.current.moveFireLookByPointerId(2, 40, 0));
    expect(im.addVirtualLookDelta).not.toHaveBeenCalled();
  });

  it('clears the fire-drag latch on pointer release', () => {
    const { ref } = makeInput();
    const { result } = renderHook(() => useLookGesture(ref));

    act(() => result.current.beginFireLook(2, 0, 0));
    act(() => result.current.moveFireLookByPointerId(2, 40, 0));
    act(() => result.current.endFireLookByPointerId(2));

    expect(result.current.fireLookPointerId.current).toBeNull();
    expect(result.current.fireLookDragEngaged.current).toBe(false);
  });

  it('releasing look pointers does not throw when nothing is held', () => {
    const { ref } = makeInput();
    const { result } = renderHook(() => useLookGesture(ref));
    expect(() => act(() => result.current.releaseLookPointers())).not.toThrow();
    expect(result.current.lookPointerId.current).toBeNull();
  });
});

describe('useStickGesture', () => {
  it('ignores a release from a pointer that does not own the stick', () => {
    const { im, ref } = makeInput();
    const { result } = renderHook(() =>
      useStickGesture({
        inputManagerRef: ref,
        inVehicleRef: { current: false },
        touchDeadzoneRef: { current: 0.2 },
        autoSprintRef: { current: true },
        autoSprintThresholdRef: { current: 0.9 },
      })
    );

    act(() => {
      result.current.stickPointerId.current = 1;
    });
    act(() => result.current.endStickByPointerId(2));
    expect(result.current.stickPointerId.current).toBe(1);
    expect(im.setVirtualMoveAxes).not.toHaveBeenCalled();

    act(() => result.current.endStickByPointerId(1));
    expect(result.current.stickPointerId.current).toBeNull();
    expect(im.setVirtualMoveAxes).toHaveBeenCalledWith(0, 0);
  });

  it('release clears stick visuals and the sprint latch', () => {
    const { ref } = makeInput();
    const { result } = renderHook(() =>
      useStickGesture({
        inputManagerRef: ref,
        inVehicleRef: { current: false },
        touchDeadzoneRef: { current: 0.2 },
        autoSprintRef: { current: true },
        autoSprintThresholdRef: { current: 0.9 },
      })
    );

    act(() => {
      result.current.stickPointerId.current = 1;
      result.current.setSprintLocked(true);
    });
    act(() => result.current.releaseStick());

    expect(result.current.stickPointerId.current).toBeNull();
    expect(result.current.sprintLocked).toBe(false);
    expect(result.current.sprintLockedRef.current).toBe(false);
    expect(result.current.stickActive).toBe(false);
    expect(result.current.floatingOrigin).toBeNull();
  });
});

describe('useVehiclePointerInput', () => {
  it('resyncs engine steer from the pointer ownership map', () => {
    const { im, ref } = makeInput();
    const wheelDiscRef = { current: null };
    const { result } = renderHook(() => useVehiclePointerInput(ref, wheelDiscRef));

    act(() => {
      result.current.vehSteerPointers.current.set(1, 'left');
      result.current.syncVehicleControlsToEngine();
    });
    expect(im.setVirtualVehicleSteerButton).toHaveBeenCalledWith('left', true);
    expect(result.current.vehUiState.steerLeft).toBe(true);
  });

  it('ignores vehicle pointer release for an unknown pointer', () => {
    const { im, ref } = makeInput();
    const { result } = renderHook(() => useVehiclePointerInput(ref, { current: null }));

    act(() => {
      result.current.vehPedalPointers.current.set(3, 'gas');
      result.current.syncVehicleControlsToEngine();
    });
    im.setVirtualVehicleSteerButton.mockClear();

    act(() => result.current.endVehiclePointerId(99));
    expect(im.setVirtualVehicleSteerButton).not.toHaveBeenCalled();
    expect(result.current.vehPedalPointers.current.has(3)).toBe(true);
  });

  it('only resets the wheel axis when the wheel pointer matches', () => {
    const { im, ref } = makeInput();
    const { result } = renderHook(() => useVehiclePointerInput(ref, { current: null }));

    act(() => {
      result.current.wheelPointerId.current = 5;
    });
    act(() => result.current.endWheelByPointerId(6));
    expect(im.setVirtualVehicleSteerAxis).not.toHaveBeenCalled();

    act(() => result.current.endWheelByPointerId(5));
    expect(im.setVirtualVehicleSteerAxis).toHaveBeenCalledWith(0);
  });

  it('release clears every vehicle pointer and the HUD state', () => {
    const { ref } = makeInput();
    const { result } = renderHook(() => useVehiclePointerInput(ref, { current: null }));

    act(() => {
      result.current.vehSteerPointers.current.set(1, 'right');
      result.current.vehPedalPointers.current.set(2, 'handbrake');
      result.current.wheelPointerId.current = 3;
    });
    act(() => result.current.releaseVehiclePointers());

    expect(result.current.vehSteerPointers.current.size).toBe(0);
    expect(result.current.vehPedalPointers.current.size).toBe(0);
    expect(result.current.wheelPointerId.current).toBeNull();
    expect(result.current.vehUiState).toEqual({
      steerLeft: false,
      steerRight: false,
      gas: false,
      brakeReverse: false,
      handbrake: false,
    });
  });
});
