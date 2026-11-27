import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { InputManager } from '@/src/engine/input/InputManager';
import type { ExtendedInputAction } from '@/src/engine/input/InputManager';
import { useHeldVirtualActions } from '@/src/ui/features/touch/useHeldVirtualActions';
import { useVirtualInputRelease } from '@/src/ui/features/touch/useVirtualInputRelease';

function makeInput() {
  const im = {
    setVirtualActionState: vi.fn(),
    setVirtualMoveAxes: vi.fn(),
    clearVirtualVehicleInputs: vi.fn(),
    triggerVirtualActionPress: vi.fn(),
  };
  return {
    im,
    ref: { current: im as unknown as InputManager } as React.MutableRefObject<InputManager | null>,
    adsRef: { current: false } as React.MutableRefObject<boolean>,
    setAds: vi.fn(),
  };
}

function deps(
  input: ReturnType<typeof makeInput>,
  endFireLookByPointerId = vi.fn()
): Parameters<typeof useHeldVirtualActions>[0] {
  return {
    inputManagerRef: input.ref,
    adsToggledRef: input.adsRef,
    endFireLookByPointerId,
  };
}

function hold(
  hook: { heldButtonPointers: { current: Map<number, ExtendedInputAction[]> } },
  pointerId: number,
  actions: ExtendedInputAction[]
) {
  hook.heldButtonPointers.current.set(pointerId, actions);
}

describe('useHeldVirtualActions', () => {
  it('keeps an action held until the last pointer owning it lifts', () => {
    const input = makeInput();
    const { result } = renderHook(() => useHeldVirtualActions(deps(input)));

    act(() => {
      hold(result.current, 1, ['crouch']);
      hold(result.current, 2, ['crouch']);
      result.current.syncUiHeldSet();
    });
    expect(result.current.heldActionsUi.has('crouch')).toBe(true);

    act(() => result.current.endHoldByPointerId(1));
    expect(input.im.setVirtualActionState).not.toHaveBeenCalledWith('crouch', false);
    expect(result.current.heldActionsUi.has('crouch')).toBe(true);

    act(() => result.current.endHoldByPointerId(2));
    expect(input.im.setVirtualActionState).toHaveBeenCalledWith('crouch', false);
    expect(result.current.heldActionsUi.has('crouch')).toBe(false);
  });

  it('releases the fire side for the lifted pointer only', () => {
    const input = makeInput();
    const { result } = renderHook(() => useHeldVirtualActions(deps(input)));

    act(() => {
      hold(result.current, 3, ['fire']);
      hold(result.current, 4, ['fire']);
      result.current.heldFireSides.current.set(3, 'left');
      result.current.heldFireSides.current.set(4, 'right');
      result.current.syncUiHeldSet();
    });
    expect(result.current.firingSidesUi).toEqual({ left: true, right: true });

    act(() => result.current.endHoldByPointerId(3));
    expect(result.current.firingSidesUi).toEqual({ left: false, right: true });
    expect(result.current.heldFireSides.current.has(4)).toBe(true);
  });

  it('never clears a latched ADS when an ADS-holding pointer lifts', () => {
    const input = makeInput();
    input.adsRef.current = true;
    const { result } = renderHook(() => useHeldVirtualActions(deps(input)));

    act(() => {
      hold(result.current, 5, ['ads']);
      result.current.syncUiHeldSet();
    });
    act(() => result.current.endHoldByPointerId(5));
    expect(input.im.setVirtualActionState).not.toHaveBeenCalledWith('ads', false);
    expect(result.current.heldActionsUi.has('ads')).toBe(false);
  });

  it('ends the fire-drag look gesture when its pointer lifts', () => {
    const input = makeInput();
    const endFireLook = vi.fn();
    const { result } = renderHook(() => useHeldVirtualActions(deps(input, endFireLook)));

    act(() => result.current.endHoldByPointerId(7));
    expect(endFireLook).toHaveBeenCalledWith(7);
  });

  it('clearHeldActions drops ownership and the rendered mirror without touching the engine', () => {
    const input = makeInput();
    const { result } = renderHook(() => useHeldVirtualActions(deps(input)));

    act(() => {
      hold(result.current, 1, ['jump']);
      result.current.heldFireSides.current.set(1, 'right');
      result.current.syncUiHeldSet();
    });
    act(() => result.current.clearHeldActions());

    expect(result.current.heldButtonPointers.current.size).toBe(0);
    expect(result.current.heldFireSides.current.size).toBe(0);
    expect(result.current.heldActionsUi.size).toBe(0);
    expect(result.current.firingSidesUi).toEqual({ left: false, right: false });
    expect(input.im.setVirtualActionState).not.toHaveBeenCalled();
  });
});

describe('useVirtualInputRelease', () => {
  function releaseDeps(input: ReturnType<typeof makeInput>) {
    const clearHeldActions = vi.fn();
    const releaseStick = vi.fn();
    const releaseLookPointers = vi.fn();
    const releaseVehiclePointers = vi.fn();
    return {
      clearHeldActions,
      releaseStick,
      releaseLookPointers,
      releaseVehiclePointers,
      deps: {
        inputManagerRef: input.ref,
        adsToggledRef: input.adsRef,
        setAdsToggled: input.setAds,
        clearHeldActions,
        releaseStick,
        releaseLookPointers,
        releaseVehiclePointers,
      },
    };
  }

  it('resets every gesture family, the ADS latch and the HUD mirror', () => {
    const input = makeInput();
    input.adsRef.current = true;
    const { deps: releaseArgs, ...spies } = releaseDeps(input);
    const { result } = renderHook(() => useVirtualInputRelease(releaseArgs));

    act(() => result.current.resetLocalTouchState());

    expect(spies.releaseStick).toHaveBeenCalledTimes(1);
    expect(spies.releaseLookPointers).toHaveBeenCalledTimes(1);
    expect(spies.releaseVehiclePointers).toHaveBeenCalledTimes(1);
    expect(spies.clearHeldActions).toHaveBeenCalledTimes(1);
    expect(input.setAds).toHaveBeenCalledWith(false);
    expect(input.adsRef.current).toBe(false);
    // Local reset assumes InputManager already cleared its own virtual inputs.
    expect(input.im.setVirtualActionState).not.toHaveBeenCalled();
  });

  it('releaseAllVirtual additionally zeroes every virtual channel', () => {
    const input = makeInput();
    const { deps: releaseArgs, ...spies } = releaseDeps(input);
    const { result } = renderHook(() => useVirtualInputRelease(releaseArgs));

    act(() => result.current.releaseAllVirtual());

    expect(spies.releaseStick).toHaveBeenCalledTimes(1);
    expect(input.im.setVirtualMoveAxes).toHaveBeenCalledWith(0, 0);
    expect(input.im.clearVirtualVehicleInputs).toHaveBeenCalledTimes(1);
    for (const action of ['sprint', 'fire', 'ads', 'jump', 'crouch'] as const) {
      expect(input.im.setVirtualActionState).toHaveBeenCalledWith(action, false);
    }
  });

  it('is safe to call when no InputManager is attached', () => {
    const input = makeInput();
    const { deps: releaseArgs } = releaseDeps(input);
    const { result } = renderHook(() =>
      useVirtualInputRelease({ ...releaseArgs, inputManagerRef: { current: null } })
    );

    expect(() => act(() => result.current.releaseAllVirtual())).not.toThrow();
  });
});
