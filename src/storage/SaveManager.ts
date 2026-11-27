import { get, set, del } from 'idb-keyval';
import { computeDeterministicHash } from '@/src/core/hashing/deterministicHash';
import {
  createDefaultProgressionSave,
  DEFAULT_PROGRESSION_SAVE,
} from '@/src/data/defaultProgressionSave';
import {
  CombatLogEntry,
  CombatLogEntrySchema,
  ProgressionSave,
  ProgressionSaveSchema,
} from '@/src/schemas/save.schema';
import { migrateProgressionSave } from './migrations/saveMigrationPipeline';
import { safeGetItem, safeRemoveItem, safeSetItem } from './safeStorage';
import { ignoreSafely } from '@/src/core/safeIgnore';

export const SAVE_KEY = 'vanguard_zero_hour_progression_v2';
export const STAGING_KEY = 'vanguard_zero_hour_progression_staging';
export const BACKUP_KEY = 'vanguard_zero_hour_progression_backup';
const COMBAT_LOGS_IDB_KEY = 'vanguard_combat_logs_v1';
const BENCHMARK_LOGS_IDB_KEY = 'vanguard_benchmark_logs_v1';

interface AtomicSaveEnvelope {
  envelopeVersion: 1;
  checksum: string;
  payloadJson: string;
}

export interface SaveLoadResult {
  save: ProgressionSave;
  recoveredFromCorruption: boolean;
  recoveredFromStaging?: boolean;
}

export type SaveFailureReason = 'invalid_payload' | 'quota' | 'unavailable' | 'exception';

/**
 * Discriminated commit outcome. Callers that do not care may ignore the value; callers that
 * own a player-visible mutation must inspect it, because `ok: false` means the mutation is
 * live in memory but will not survive a reload.
 */
export type SaveResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: SaveFailureReason };

function failureReason(quotaExceeded: boolean): SaveFailureReason {
  return quotaExceeded ? 'quota' : 'unavailable';
}

function tryDecodeStoredSlot(rawStr: string | null): {
  parsed: unknown;
  validEnvelope: boolean;
} | null {
  if (!rawStr) return null;
  try {
    const outer = JSON.parse(rawStr) as Partial<AtomicSaveEnvelope>;
    if (
      outer &&
      typeof outer === 'object' &&
      outer.envelopeVersion === 1 &&
      typeof outer.checksum === 'string' &&
      typeof outer.payloadJson === 'string'
    ) {
      const expected = computeDeterministicHash(outer.payloadJson);
      if (expected !== outer.checksum) {
        return { parsed: null, validEnvelope: false };
      }
      return { parsed: JSON.parse(outer.payloadJson), validEnvelope: true };
    }
    return { parsed: null, validEnvelope: false };
  } catch {
    return { parsed: null, validEnvelope: false };
  }
}

function encodeEnvelope(save: ProgressionSave): string {
  const payloadJson = JSON.stringify(save);
  const envelope: AtomicSaveEnvelope = {
    envelopeVersion: 1,
    checksum: computeDeterministicHash(payloadJson),
    payloadJson,
  };
  return JSON.stringify(envelope);
}

export class SaveManager {
  private static idbQueue: Promise<void> = Promise.resolve();
  private static lastStorageWarning: string | null = null;

  public static getLastStorageWarning(): string | null {
    return SaveManager.lastStorageWarning;
  }

  private static recordWarning(message: string, err?: unknown): void {
    SaveManager.lastStorageWarning = message;
    if (typeof console !== 'undefined' && console.warn) {
      console.warn(`[SaveManager] ${message}`, err ?? '');
    }
  }

  private static enqueueIdbOp<T>(op: () => Promise<T>): Promise<T> {
    const run = SaveManager.idbQueue.then(op, op);
    SaveManager.idbQueue = run.then(() => {}, () => {});
    return run;
  }

  static loadProgression(): SaveLoadResult {
    const primaryStr = safeGetItem(SAVE_KEY);
    const stagingStr = safeGetItem(STAGING_KEY);
    const backupStr = safeGetItem(BACKUP_KEY);

    // 1. Primary slot check
    const primaryDecoded = tryDecodeStoredSlot(primaryStr);
    if (primaryDecoded && primaryDecoded.validEnvelope && primaryDecoded.parsed) {
      const result = migrateProgressionSave(primaryDecoded.parsed);
      if (!result.recoveredFromCorruption) {
        // Clear any stale staging residue if primary is healthy
        if (stagingStr) {
          safeRemoveItem(STAGING_KEY);
        }
        return result;
      }
    }

    // 2. Fresh profile when no persisted slots exist
    if (!primaryStr && !stagingStr && !backupStr) {
      return {
        save: createDefaultProgressionSave(),
        recoveredFromCorruption: false,
      };
    }

    // 3. Interrupted-commit recovery: prefer verified STAGING_KEY if primary was corrupted/missing
    const stagingDecoded = tryDecodeStoredSlot(stagingStr);
    if (stagingDecoded && stagingDecoded.validEnvelope && stagingDecoded.parsed) {
      const stagingRes = migrateProgressionSave(stagingDecoded.parsed);
      if (!stagingRes.recoveredFromCorruption) {
        this.saveProgression(stagingRes.save);
        return {
          save: stagingRes.save,
          recoveredFromCorruption: true,
          recoveredFromStaging: true,
        };
      }
    }

    // 4. Verified BACKUP_KEY fallback
    const backupDecoded = tryDecodeStoredSlot(backupStr);
    if (backupDecoded && backupDecoded.validEnvelope && backupDecoded.parsed) {
      const backupRes = migrateProgressionSave(backupDecoded.parsed);
      if (!backupRes.recoveredFromCorruption) {
        this.saveProgression(backupRes.save);
        return {
          save: backupRes.save,
          recoveredFromCorruption: true,
        };
      }
    }

    // 5. All slots corrupted: deterministic reset to clean defaults
    const fresh = createDefaultProgressionSave();
    this.saveProgression(fresh);
    return {
      save: fresh ?? { ...DEFAULT_PROGRESSION_SAVE },
      recoveredFromCorruption: true,
    };
  }

  /**
   * Two-phase atomic commit:
   * 1. Validate with Zod & wrap in FNV-1a checksum envelope.
   * 2. Write to STAGING_KEY.
   * 3. Copy previous verified SAVE_KEY to BACKUP_KEY.
   * 4. Promote envelope to SAVE_KEY and remove STAGING_KEY.
   */
  static saveProgression(save: ProgressionSave): SaveResult {
    const validated = ProgressionSaveSchema.safeParse({ ...save, updatedAt: Date.now() });
    if (!validated.success) return { ok: false, reason: 'invalid_payload' };
    try {
      const encoded = encodeEnvelope(validated.data);
      // Phase 1: Stage new snapshot
      const staged = safeSetItem(STAGING_KEY, encoded);
      if (!staged.ok && staged.quotaExceeded) {
        // Shed optional backup/staging slots to recover disk budget for primary save. A shed that fails
        // does not change the recovery attempt, so the results stay ignored; the primitive already counts
        // the failure under `storage:remove-item`.
        safeRemoveItem(BACKUP_KEY);
        safeRemoveItem(STAGING_KEY);
        const directRetry = safeSetItem(SAVE_KEY, encoded);
        return directRetry.ok
          ? { ok: true }
          : { ok: false, reason: failureReason(directRetry.quotaExceeded) };
      }

      // Phase 2: Preserve previous verified primary in backup (non-fatal if backup quota is tight)
      const prev = safeGetItem(SAVE_KEY);
      if (prev) {
        const prevCheck = tryDecodeStoredSlot(prev);
        if (prevCheck && prevCheck.validEnvelope && prevCheck.parsed) {
          const backupRes = safeSetItem(BACKUP_KEY, prev);
          if (!backupRes.ok && backupRes.quotaExceeded) {
            // Cleanup of a backup that never landed: nothing downstream depends on the removal result.
            safeRemoveItem(BACKUP_KEY);
          }
        }
      }

      // Phase 3: Promote staged payload to primary & clean staging
      let primaryRes = safeSetItem(SAVE_KEY, encoded);
      if (!primaryRes.ok && primaryRes.quotaExceeded) {
        safeRemoveItem(BACKUP_KEY);
        safeRemoveItem(STAGING_KEY);
        primaryRes = safeSetItem(SAVE_KEY, encoded);
      } else {
        // Staging residue is ignored by loadProgression whenever the primary decodes cleanly, so a failed
        // cleanup here is harmless and the primitive counts it.
        safeRemoveItem(STAGING_KEY);
      }
      return primaryRes.ok
        ? { ok: true }
        : { ok: false, reason: failureReason(primaryRes.quotaExceeded) };
    } catch (err) {
      SaveManager.recordWarning('Failed to commit progression save', err);
      return { ok: false, reason: 'exception' };
    }
  }

  static resetProgression(): ProgressionSave {
    const fresh = createDefaultProgressionSave();
    const survivors: string[] = [];
    for (const key of [SAVE_KEY, STAGING_KEY, BACKUP_KEY]) {
      if (!safeRemoveItem(key).ok) survivors.push(key);
    }
    if (survivors.length > 0) {
      // This is the wipe path: a slot that survives the delete is reloaded next session, so the reset
      // silently failing to stick must be diagnosable rather than discarded. The caller still receives a
      // clean in-memory profile - blocking the reset on a storage permission is a product decision that
      // has not been taken.
      ignoreSafely(
        'storage:reset-progression',
        new Error(`progression reset could not remove: ${survivors.join(', ')}`)
      );
    }
    return fresh;
  }

  static async appendCombatLog(entry: CombatLogEntry): Promise<void> {
    const valid = CombatLogEntrySchema.safeParse(entry);
    if (!valid.success) return;
    return SaveManager.enqueueIdbOp(async () => {
      try {
        const existing = (await get<CombatLogEntry[]>(COMBAT_LOGS_IDB_KEY)) ?? [];
        const next = [valid.data, ...existing].slice(0, 50);
        await set(COMBAT_LOGS_IDB_KEY, next);
      } catch (err) {
        SaveManager.recordWarning('IndexedDB appendCombatLog failed (e.g. private browsing)', err);
      }
    });
  }

  static async getCombatLogs(): Promise<CombatLogEntry[]> {
    return SaveManager.enqueueIdbOp(async () => {
      try {
        const raw = (await get<unknown[]>(COMBAT_LOGS_IDB_KEY)) ?? [];
        const valid: CombatLogEntry[] = [];
        for (const item of raw) {
          const parsed = CombatLogEntrySchema.safeParse(item);
          if (parsed.success) valid.push(parsed.data);
        }
        return valid;
      } catch (err) {
        SaveManager.recordWarning('IndexedDB getCombatLogs failed', err);
        return [];
      }
    });
  }

  static async saveBenchmarkSnapshot(snapshot: Record<string, unknown>): Promise<void> {
    return SaveManager.enqueueIdbOp(async () => {
      try {
        const serialized = JSON.stringify(snapshot);
        if (new TextEncoder().encode(serialized).length > 64 * 1024) {
          SaveManager.recordWarning('Benchmark snapshot exceeded maximum size limit of 64KB');
          return;
        }
        const existing = (await get<Record<string, unknown>[]>(BENCHMARK_LOGS_IDB_KEY)) ?? [];
        await set(BENCHMARK_LOGS_IDB_KEY, [snapshot, ...existing].slice(0, 20));
      } catch (err) {
        SaveManager.recordWarning('IndexedDB saveBenchmarkSnapshot failed', err);
      }
    });
  }

  static async clearIndexedDbLogs(): Promise<void> {
    return SaveManager.enqueueIdbOp(async () => {
      try {
        await del(COMBAT_LOGS_IDB_KEY);
        await del(BENCHMARK_LOGS_IDB_KEY);
      } catch (err) {
        SaveManager.recordWarning('IndexedDB clearIndexedDbLogs failed', err);
      }
    });
  }
}
