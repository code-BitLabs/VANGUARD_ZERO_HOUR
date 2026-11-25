import { ReactNode, RefObject } from 'react';
import { MonitorCheck, RotateCcw } from 'lucide-react';
import { Button } from '@/src/ui/primitives/Button';

interface DebriefFooterProps {
  onOpenSystemInfo: () => void;
  onReturnMenu: () => void;
  onRetry: () => void;
  retryButtonRef?: RefObject<HTMLButtonElement | null>;
  beforeReplay?: ReactNode;
  afterReplay?: ReactNode;
}

export function DebriefFooter({
  onOpenSystemInfo,
  onReturnMenu,
  onRetry,
  retryButtonRef,
  beforeReplay,
  afterReplay,
}: DebriefFooterProps) {
  return (
    <div className="flex flex-wrap justify-between items-center gap-2.5 pt-2 border-t border-zinc-800">
      <Button variant="ghost" size="sm" className="min-h-[40px]" onClick={onOpenSystemInfo}>
        <MonitorCheck className="w-4 h-4 text-cyan-400" /> System Info
      </Button>
      <div className="flex flex-wrap justify-end gap-2.5">
        <Button variant="outline" className="min-h-[44px]" onClick={onReturnMenu}>
          Campaign HQ
        </Button>
        {beforeReplay}
        <Button
          ref={retryButtonRef}
          variant="secondary"
          className="min-h-[44px]"
          onClick={onRetry}
        >
          <RotateCcw className="w-4 h-4" /> Replay Mission
        </Button>
        {afterReplay}
      </div>
    </div>
  );
}
