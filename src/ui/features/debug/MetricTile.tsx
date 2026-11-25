export function MetricTile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="bg-[#141920]/90 border border-zinc-800 p-2">
      <div className="text-[9px] uppercase tracking-wider text-zinc-400">{label}</div>
      <div className="text-xs font-bold text-zinc-100 mt-0.5 truncate">{value}</div>
      <div className="text-[9px] text-zinc-400 truncate mt-0.5">{sub}</div>
    </div>
  );
}
