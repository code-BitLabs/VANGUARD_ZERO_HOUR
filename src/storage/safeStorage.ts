import { ignoreSafely } from '@/src/core/safeIgnore';

const memoryStorageFallback = new Map<string, string>();
const memoryFallbackActiveKeys = new Set<string>();

/**
 * Outcome of a best-effort mutation. `ok: false` means the persistent store still holds the previous
 * value: the caller's change is live in memory only and will not survive a reload. `usedMemoryFallback`
 * means no persistent store was writable at that moment, so the mutation was satisfied in RAM.
 */
export interface StorageWriteResult {
  readonly ok: boolean;
  readonly quotaExceeded: boolean;
  readonly usedMemoryFallback: boolean;
}

function resolveBrowserLocalStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch (error) {
    // Restricted iframe / sandboxed privacy mode throws SecurityError accessing window.localStorage.
    ignoreSafely('storage:resolve-local-storage', error);
  }
  return null;
}

function isStorageQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; code?: number };
  return (
    e.name === 'QuotaExceededError' ||
    e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e.code === 22 ||
    e.code === 1014
  );
}

export function safeGetItem(key: string): string | null {
  // If this key is actively routed to RAM fallback, read from memory to ensure coherent read-after-write
  if (memoryFallbackActiveKeys.has(key)) {
    return memoryStorageFallback.get(key) ?? null;
  }
  const storage = resolveBrowserLocalStorage();
  if (storage) {
    try {
      return storage.getItem(key);
    } catch {
      return memoryStorageFallback.get(key) ?? null;
    }
  }
  return memoryStorageFallback.get(key) ?? null;
}

export function safeSetItem(key: string, value: string): StorageWriteResult {
  const storage = resolveBrowserLocalStorage();
  if (!storage) {
    memoryFallbackActiveKeys.add(key);
    memoryStorageFallback.set(key, value);
    return { ok: true, quotaExceeded: false, usedMemoryFallback: true };
  }
  try {
    storage.setItem(key, value);
    memoryFallbackActiveKeys.delete(key);
    memoryStorageFallback.delete(key);
    return { ok: true, quotaExceeded: false, usedMemoryFallback: false };
  } catch (err) {
    if (isStorageQuotaError(err)) {
      // Do not cache failed quota writes into memory as valid state
      return {
        ok: false,
        quotaExceeded: true,
        usedMemoryFallback: false,
      };
    }
    // SecurityError / private browsing restriction: keep session alive via in-memory store
    memoryFallbackActiveKeys.add(key);
    memoryStorageFallback.set(key, value);
    return {
      ok: true,
      quotaExceeded: false,
      usedMemoryFallback: true,
    };
  }
}

export function safeRemoveItem(key: string): StorageWriteResult {
  memoryFallbackActiveKeys.delete(key);
  memoryStorageFallback.delete(key);
  const storage = resolveBrowserLocalStorage();
  if (!storage) {
    // No persistent slot exists for this key; the RAM mirror was the only copy and it is now cleared.
    return { ok: true, quotaExceeded: false, usedMemoryFallback: true };
  }
  try {
    storage.removeItem(key);
    return { ok: true, quotaExceeded: false, usedMemoryFallback: false };
  } catch (error) {
    // Reported here even though the result is now inspectable: most callers only clean up a key that may
    // not exist and deliberately ignore the result, and a key that survives a delete is a persistence
    // surprise worth counting for them. Callers that own a wipe path additionally report the failure under
    // their own semantic scope.
    ignoreSafely('storage:remove-item', error);
    return { ok: false, quotaExceeded: isStorageQuotaError(error), usedMemoryFallback: false };
  }
}

export function clearMemoryStorageFallbackForTests(): void {
  memoryFallbackActiveKeys.clear();
  memoryStorageFallback.clear();
}
