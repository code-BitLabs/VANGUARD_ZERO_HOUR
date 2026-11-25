import { HeartPulse, Package, Shield, User } from 'lucide-react';
import { SoloMissionPreparationSummary } from '@/src/campaign/DeploymentConfigValidator';

interface SoloPreparationSectionProps {
  missionTitle: string;
  preparation: SoloMissionPreparationSummary;
  isCompactLandscape: boolean;
}

export function SoloPreparationSection({
  missionTitle,
  preparation,
  isCompactLandscape,
}: SoloPreparationSectionProps) {
  return (
    <section
      data-testid="solo-preparation-section"
      aria-label="Solo Tactical Preparation"
      className={
        isCompactLandscape
          ? 'bg-[#11161D] border border-amber-500/35 rounded-sm p-2.5 space-y-2'
          : 'bg-[#11161D] border border-amber-500/35 rounded-sm p-4 space-y-3'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-2">
        <div className="flex items-center gap-2">
          <User className="w-4 h-4 text-amber-400 shrink-0" />
          <div>
            <h3 className="font-display text-sm sm:text-base font-bold uppercase text-white leading-tight">
              Solo Tactical Preparation
            </h3>
            <p className="font-mono text-[9.5px] sm:text-[10.5px] text-zinc-400">
              Adaptive Solo Encounter Director active · Full enemy lethality preserved.
            </p>
          </div>
        </div>
        <span className="font-mono text-[9.5px] uppercase text-amber-300">
          Single-Player · Zero AI Companions
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 sm:gap-3">
        <div className="bg-[#0B0E11] border border-zinc-800 rounded-xs p-2 sm:p-3 space-y-0.5">
          <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase text-amber-400">
            <HeartPulse className="w-3.5 h-3.5" />
            Emergency Self-Recovery
          </div>
          <div className="text-[11px] text-zinc-200 leading-snug">
            {preparation.traumaCharges} Trauma Self-Revive charge per operation ([F] while downed, 45s cooldown).
          </div>
        </div>

        <div className="bg-[#0B0E11] border border-zinc-800 rounded-xs p-2 sm:p-3 space-y-0.5">
          <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase text-amber-400">
            <Package className="w-3.5 h-3.5" />
            Finite Cover Caches
          </div>
          <div className="text-[11px] text-zinc-200 leading-snug">
            {preparation.soloBonusCaches} finite Solo resupply caches staged along flanking lanes for {missionTitle}.
          </div>
        </div>

        <div className="bg-[#0B0E11] border border-zinc-800 rounded-xs p-2 sm:p-3 space-y-0.5">
          <div className="flex items-center gap-1.5 font-mono text-[9.5px] uppercase text-amber-400">
            <Shield className="w-3.5 h-3.5" />
            Encounter Pacing
          </div>
          <div className="text-[11px] text-zinc-200 leading-snug">{preparation.pacingSummary}</div>
        </div>
      </div>
    </section>
  );
}
