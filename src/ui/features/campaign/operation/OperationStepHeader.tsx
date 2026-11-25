import { ReactNode } from 'react';
import {
  BookOpen,
  Gamepad2,
  Sliders,
  Trophy,
} from 'lucide-react';
import { DeploymentMode, ReplayMode } from '@/src/schemas/campaign.schema';
import { SecondaryDrawerTab } from '@/src/ui/features/campaign/CampaignSecondaryDrawers';
import { DIFFICULTY_LABELS } from './operationConfig';

interface OperationStepHeaderProps {
  missionCodeName: string;
  deploymentMode: DeploymentMode;
  difficulty: string;
  replayMode: ReplayMode;
  activeModifiersCount: number;
  isCompactLandscape: boolean;
  onUiClick: () => void;
  onOpenSecondaryDrawer: (tab: SecondaryDrawerTab) => void;
}

export function OperationStepHeader({
  missionCodeName,
  deploymentMode,
  difficulty,
  replayMode,
  activeModifiersCount,
  isCompactLandscape,
  onUiClick,
  onOpenSecondaryDrawer,
}: OperationStepHeaderProps) {
  return (
    <div
      className={
        isCompactLandscape
          ? 'flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 border-b border-zinc-800 pb-2'
          : 'flex flex-col lg:flex-row lg:items-end justify-between gap-3 border-b border-zinc-800 pb-3'
      }
    >
      <div>
        <div className="font-mono text-[9px] sm:text-[10px] uppercase tracking-[0.2em] text-amber-400">
          Step 3 of 4 · {missionCodeName} ·{' '}
          {deploymentMode === 'solo' ? 'Solo Operator' : 'Fireteam Squad'}
        </div>
        <h2
          className={
            isCompactLandscape
              ? 'font-display text-sm sm:text-base font-bold uppercase text-white mt-0.5'
              : 'font-display text-xl sm:text-2xl [@media(max-height:480px)]:text-base font-bold uppercase text-white mt-0.5'
          }
        >
          {deploymentMode === 'solo'
            ? 'Configure Solo Loadout & Preparation'
            : 'Configure Fireteam & Commander Loadout'}
        </h2>
      </div>

      <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
        <DrawerButton
          testId="open-drawer-rules"
          icon={<Sliders className="w-3 h-3 text-amber-400" />}
          textClassName="text-zinc-200"
          isCompactLandscape={isCompactLandscape}
          onClick={() => {
            onUiClick();
            onOpenSecondaryDrawer('rules');
          }}
        >
          Rules: {DIFFICULTY_LABELS[difficulty] ?? difficulty}
          {replayMode !== 'canonical' ? ` · ${replayMode === 'clean_replay' ? 'Clean' : 'Replay'}` : ''}
          {activeModifiersCount > 0 ? ` · +${activeModifiersCount}` : ''}
        </DrawerButton>

        <DrawerButton
          testId="open-drawer-intel"
          icon={<BookOpen className="w-3 h-3 text-cyan-400" />}
          textClassName="text-zinc-300"
          isCompactLandscape={isCompactLandscape}
          onClick={() => {
            onUiClick();
            onOpenSecondaryDrawer('intel');
          }}
        >
          Intel
        </DrawerButton>

        <DrawerButton
          testId="open-drawer-performance"
          icon={<Trophy className="w-3 h-3 text-amber-400" />}
          textClassName="text-zinc-300"
          isCompactLandscape={isCompactLandscape}
          onClick={() => {
            onUiClick();
            onOpenSecondaryDrawer('performance');
          }}
        >
          Performance
        </DrawerButton>

        <DrawerButton
          testId="open-drawer-controls"
          icon={<Gamepad2 className="w-3 h-3 text-zinc-400" />}
          textClassName="text-zinc-300"
          isCompactLandscape={isCompactLandscape}
          onClick={() => {
            onUiClick();
            onOpenSecondaryDrawer('controls');
          }}
        >
          Controls
        </DrawerButton>
      </div>
    </div>
  );
}

function DrawerButton({
  testId,
  icon,
  textClassName,
  isCompactLandscape,
  onClick,
  children,
}: {
  testId: string;
  icon: ReactNode;
  textClassName: string;
  isCompactLandscape: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const sizeClassName = isCompactLandscape
    ? 'min-h-[30px] sm:min-h-[32px] px-2 py-0.5 rounded-xs bg-[#141920] border border-zinc-800 hover:border-zinc-600 font-mono text-[9.5px] uppercase inline-flex items-center gap-1 cursor-pointer'
    : 'min-h-[44px] sm:min-h-[36px] [@media(max-height:480px)]:min-h-[32px] px-2.5 py-1.5 [@media(max-height:480px)]:py-1 rounded-xs bg-[#141920] border border-zinc-800 hover:border-zinc-600 font-mono text-[10.5px] uppercase inline-flex items-center gap-1.5 cursor-pointer';

  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={`${sizeClassName} ${textClassName}`}
    >
      {icon}
      {children}
    </button>
  );
}
