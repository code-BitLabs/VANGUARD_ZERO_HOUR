import { ProgressionSave } from '@/src/schemas/save.schema';
import { SaveFailureReason, SaveManager, SaveResult } from '@/src/storage/SaveManager';
import { uiStore } from './uiStore';

/**
 * Single funnel for player-visible progression mutations.
 *
 * Every write here is already live in the in-memory store, so a failed commit is silent
 * data loss at the next reload. This layer is the coordinating owner of that outcome: it
 * persists, and it tells the player once when persistence starts failing. The failure state
 * lives here rather than in `SaveManager` so storage stays a pure boundary with no UI handle.
 */

let failureSurfaced = false;

const FAILURE_COPY: Record<SaveFailureReason, string> = {
  quota:
    'Browser storage is full, so this progress was not written to disk. It will be lost when this session ends.',
  unavailable:
    'Browser storage is unavailable, so this progress was not written to disk. It will be lost when this session ends.',
  invalid_payload:
    'This progress did not pass save validation, so it was not written to disk. Reloading may lose it.',
  exception:
    'Saving progress failed because of an unexpected storage error. Recent progress may be lost on reload.',
};

export function persistProgressionSave(save: ProgressionSave): SaveResult {
  const result = SaveManager.saveProgression(save);
  if (result.ok) {
    failureSurfaced = false;
    return result;
  }
  if (!failureSurfaced) {
    failureSurfaced = true;
    uiStore.getState().showToast('Progression Not Saved', FAILURE_COPY[result.reason], 'warning');
  }
  return result;
}
