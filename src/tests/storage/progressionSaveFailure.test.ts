import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProgressionSaveSchema } from '@/src/schemas/save.schema';
import { SAVE_KEY, SaveManager } from '@/src/storage/SaveManager';

const backing = new Map<string, string>();
let quotaMode = false;

const quotaThrowingStorage: Storage = {
  getItem: (key) => backing.get(key) ?? null,
  setItem: (key, value) => {
    if (quotaMode) throw new DOMException('Quota exceeded', 'QuotaExceededError');
    backing.set(key, value);
  },
  removeItem: (key) => {
    backing.delete(key);
  },
  clear: () => {
    backing.clear();
  },
  key: (index) => Array.from(backing.keys())[index] ?? null,
  get length() {
    return backing.size;
  },
};

/** Fresh reporter + uiStore per test so the ok -> !ok dedupe latch starts closed. */
async function loadPersistence() {
  const { uiStore } = await import('@/src/stores/uiStore');
  const { persistProgressionSave } = await import('@/src/stores/progressionPersistence');
  return { uiStore, persistProgressionSave };
}

describe('SaveManager.saveProgression commit outcome', () => {
  beforeEach(() => {
    vi.resetModules();
    backing.clear();
    quotaMode = false;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: quotaThrowingStorage,
    });
  });

  it('reports a quota failure as a typed reason instead of a bare false', () => {
    quotaMode = true;
    const save = ProgressionSaveSchema.parse({});

    expect(SaveManager.saveProgression(save)).toEqual({ ok: false, reason: 'quota' });
  });

  it('reports success and raises no toast', async () => {
    const { uiStore, persistProgressionSave } = await loadPersistence();
    const save = ProgressionSaveSchema.parse({});

    expect(persistProgressionSave(save)).toEqual({ ok: true });
    expect(backing.has(SAVE_KEY)).toBe(true);
    expect(uiStore.getState().toast).toBeNull();
  });

  it('warns the player once when repeated saves fail', async () => {
    quotaMode = true;
    const { uiStore, persistProgressionSave } = await loadPersistence();
    const showToast = vi.spyOn(uiStore.getState(), 'showToast');
    const save = ProgressionSaveSchema.parse({});

    const results = [
      persistProgressionSave(save),
      persistProgressionSave(save),
      persistProgressionSave(save),
    ];

    expect(results.every((result) => !result.ok)).toBe(true);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(uiStore.getState().toast?.variant).toBe('warning');
    expect(uiStore.getState().toast?.title).toBe('Progression Not Saved');
  });

  it('warns again after a successful save resets the failure latch', async () => {
    const { uiStore, persistProgressionSave } = await loadPersistence();
    const showToast = vi.spyOn(uiStore.getState(), 'showToast');
    const save = ProgressionSaveSchema.parse({});

    quotaMode = true;
    persistProgressionSave(save);
    quotaMode = false;
    expect(persistProgressionSave(save)).toEqual({ ok: true });
    quotaMode = true;
    persistProgressionSave(save);

    expect(showToast).toHaveBeenCalledTimes(2);
  });
});
