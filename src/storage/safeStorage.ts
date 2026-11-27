import { ignoreSafely } from '@/src/core/safeIgnore';

const memoryStorageFallback = new Map<string, string>();
const memoryFallbackActiveKeys = new Set<string>();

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

export function safeSetItem(
  key: string,
  value: string
): { ok: boolean; quotaExceeded: boolean; usedMemoryFallback: boolean } {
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

export function safeRemoveItem(key: string): void {
  memoryFallbackActiveKeys.delete(key);
  memoryStorageFallback.delete(key);
  const storage = resolveBrowserLocalStorage();
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch (error) {
    // Restricted environments refuse removal. Callers cannot act on it, but a key that survives a
    // delete is a persistence surprise, so keep it countable instead of discarding it.
    ignoreSafely('storage:remove-item', error);
  }
}

export function clearMemoryStorageFallbackForTests(): void {
  memoryFallbackActiveKeys.clear();
  memoryStorageFallback.clear();
}
