import { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  type ControlBindings,
  detectAllKeybindConflicts,
} from '@/src/schemas/settings.schema';
import { keybindLabel } from './keybindLabels';

/**
 * Non-blocking keybind conflict notice.
 * Duplicate bindings stay valid - this only makes the situation visible.
 * Renders nothing when every binding is unique.
 */
export function KeybindConflictWarning({ bindings }: { bindings: ControlBindings }) {
  const conflicts = useMemo(() => detectAllKeybindConflicts(bindings), [bindings]);

  if (conflicts.length === 0) return null;

  return (
    <div
      role="status"
      aria-atomic="true"
      data-testid="keybind-conflict-warning"
      className="mb-2 flex items-start gap-2 bg-[var(--vg-accent-amber)]/10 border border-[var(--vg-accent-amber)]/60 px-3 py-2 rounded-sm"
    >
      <AlertTriangle
        aria-hidden="true"
        className="w-4 h-4 shrink-0 mt-0.5 text-[var(--vg-accent-amber)]"
      />
      <div className="min-w-0 space-y-1">
        <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--vg-accent-amber)]">
          Key binding conflict
        </p>
        <ul className="space-y-0.5">
          {conflicts.map((conflict) => (
            <li
              key={`${conflict.action}:${conflict.conflictingAction}`}
              className="text-xs leading-snug text-[var(--vg-text-primary)]"
            >
              {keybindLabel(conflict.action)} and {keybindLabel(conflict.conflictingAction)} are
              both bound to <span className="font-mono">{conflict.keyCode}</span>. You can keep
              this, but one of them may not respond.
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
