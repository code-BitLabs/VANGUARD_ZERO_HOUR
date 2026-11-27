/**
 * Best-effort failure bookkeeping.
 *
 * Marks a best-effort operation whose failure is genuinely non-fatal, while still making it observable.
 * Never use this where the caller could act on the error - handle those explicitly.
 *
 * Guarantees relied on by every call site:
 * - it never throws, including for hostile error objects and a broken console;
 * - it never allocates after the first call for a given scope (only the first call allocates one record);
 * - it logs at most once per scope, and only in a dev build or when `globalThis.__VANGUARD_DEBUG__` is true,
 *   so a normal production session stays silent while the counters remain available for diagnostics.
 */

/** Hard cap so a typo in a scope name cannot turn the counter map into an unbounded leak. */
const MAX_TRACKED_SCOPES = 64;

interface ScopeRecord {
  count: number;
  reported: boolean;
}

const scopeRecords = new Map<string, ScopeRecord>();

interface DebugGlobal {
  __VANGUARD_DEBUG__?: unknown;
}

function debugLoggingEnabled(): boolean {
  if ((globalThis as unknown as DebugGlobal).__VANGUARD_DEBUG__ === true) return true;
  // Statically folded to `false` in a production build, so a shipped session never logs.
  return import.meta.env.DEV === true;
}

function trackFailure(scope: string, error: unknown): void {
  let record = scopeRecords.get(scope);
  if (record === undefined) {
    if (scopeRecords.size >= MAX_TRACKED_SCOPES) return;
    record = { count: 0, reported: false };
    scopeRecords.set(scope, record);
  }
  if (record.count < Number.MAX_SAFE_INTEGER) record.count += 1;
  if (record.reported || !debugLoggingEnabled()) return;
  record.reported = true;
  console.warn(`[vanguard] ignored non-fatal failure: ${scope}`, error);
}

export function ignoreSafely(scope: string, error: unknown): void {
  try {
    trackFailure(scope, error);
  } catch {
    // Bookkeeping a non-fatal failure must never escalate into a new failure path.
    return;
  }
}

/** How many failures `scope` has recorded since load or the last reset. Diagnostic/test surface. */
export function getIgnoredFailureCount(scope: string): number {
  return scopeRecords.get(scope)?.count ?? 0;
}

/** Every scope that has recorded a failure, sorted so assertions and reports are stable. */
export function listIgnoredScopes(): string[] {
  return [...scopeRecords.keys()].sort();
}

/** Clears all counters so a test can assert one scope independently of its neighbours. */
export function resetIgnoredFailureTracking(): void {
  scopeRecords.clear();
}
