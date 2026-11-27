import { beforeEach, describe, expect, it } from 'vitest';
import { ResourceManager } from '@/src/core/ResourceManager';
import { InputManager } from '@/src/engine/input/InputManager';
import { SettingsBundleSchema } from '@/src/schemas/settings.schema';
import { getIgnoredFailureCount, resetIgnoredFailureTracking } from '@/src/core/safeIgnore';

describe('InputManager virtual reset listeners', () => {
  beforeEach(() => {
    resetIgnoredFailureTracking();
  });

  it('clears input and keeps notifying listeners when one listener throws', () => {
    const input = new InputManager(new ResourceManager(), SettingsBundleSchema.parse({}).input);
    const notified: string[] = [];
    input.onVirtualInputsCleared(() => {
      throw new Error('listener exploded');
    });
    input.onVirtualInputsCleared(() => notified.push('second'));

    expect(() => input.clearAllInputs()).not.toThrow();

    expect(notified).toEqual(['second']);
    expect(getIgnoredFailureCount('input:virtual-reset-listener')).toBe(1);
  });

  it('does not count a clean notification round', () => {
    const input = new InputManager(new ResourceManager(), SettingsBundleSchema.parse({}).input);
    input.onVirtualInputsCleared(() => undefined);

    input.clearAllInputs();

    expect(getIgnoredFailureCount('input:virtual-reset-listener')).toBe(0);
  });
});
