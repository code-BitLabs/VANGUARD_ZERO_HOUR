import type { ReactNode } from 'react';
import { Switch } from '@/src/ui/primitives/Controls';

export function SettingRow({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col min-[480px]:flex-row min-[480px]:items-center justify-between gap-2 min-[480px]:gap-3 bg-[var(--vg-bg-recessed)]/85 border border-[var(--vg-border-subtle)] px-3 sm:px-4 py-2 sm:py-2.5 rounded-sm">
      <div className="min-w-0 pr-2">
        <div className="text-xs sm:text-sm font-medium text-[var(--vg-text-primary)]">{label}</div>
        {hint && <div className="text-[11px] sm:text-xs text-[var(--vg-text-muted)] mt-0.5 leading-snug">{hint}</div>}
      </div>
      <div className="w-full min-[480px]:w-auto min-[480px]:shrink-0 max-w-full flex items-center justify-end">{children}</div>
    </div>
  );
}

export function ToggleCard({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between bg-[var(--vg-bg-recessed)] border border-[var(--vg-border-subtle)] px-3.5 py-2.5 rounded-sm">
      <span className="text-xs font-medium text-[var(--vg-text-primary)]">{label}</span>
      <Switch aria-label={label} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

export function TelemetryMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-[var(--vg-bg-panel)] border border-[var(--vg-border-subtle)] px-2.5 py-1.5 rounded-sm">
      <div className="text-[9px] uppercase text-[var(--vg-text-muted)]">{label}</div>
      <div className="text-xs font-bold text-[var(--vg-text-primary)] truncate mt-0.5">
        {value}
      </div>
    </div>
  );
}

export function CrosshairPreview({
  style,
  color,
  thickness,
  gap,
}: {
  style: string;
  color: string;
  thickness: number;
  gap: number;
}) {
  const g = Math.max(2, Math.min(10, Math.round(gap * 0.6)));
  const t = Math.max(1, Math.min(4, thickness));
  if (style === 'dot') {
    return (
      <span
        className="rounded-full"
        style={{ width: t + 3, height: t + 3, backgroundColor: color }}
      />
    );
  }
  if (style === 'chevron') {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <polyline
          points="7,15 12,10 17,15"
          fill="none"
          stroke={color}
          strokeWidth={t}
          strokeLinecap="square"
        />
      </svg>
    );
  }
  return (
    <div className="relative w-12 h-12 flex items-center justify-center">
      <span
        className="absolute"
        style={{ width: t, height: 8, backgroundColor: color, transform: `translateY(-${g + 5}px)` }}
      />
      <span
        className="absolute"
        style={{ width: t, height: 8, backgroundColor: color, transform: `translateY(${g + 5}px)` }}
      />
      <span
        className="absolute"
        style={{ width: 8, height: t, backgroundColor: color, transform: `translateX(-${g + 5}px)` }}
      />
      <span
        className="absolute"
        style={{ width: 8, height: t, backgroundColor: color, transform: `translateX(${g + 5}px)` }}
      />
      {style === 'tactical' && (
        <span
          className="rounded-full"
          style={{ width: Math.max(2, t), height: Math.max(2, t), backgroundColor: color }}
        />
      )}
    </div>
  );
}
