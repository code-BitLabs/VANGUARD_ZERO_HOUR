import { useRef, useState } from 'react';
import {
  BookOpen,
  Maximize2,
  Minimize2,
  MonitorCheck,
  Play,
  RotateCcw,
  Settings,
} from 'lucide-react';
import { useGameSessionStore } from '@/src/stores/gameSessionStore';
import { uiStore } from '@/src/stores/uiStore';
import { useFullscreen } from '@/src/ui/app/fullscreen';
import { HardwareQaModal } from '@/src/ui/features/settings/HardwareQaModal';
import { Button } from '@/src/ui/primitives/Button';
import { Card, CardContent } from '@/src/ui/primitives/Card';
import { DialogShell } from '@/src/ui/primitives/DialogShell';

export interface PauseOverlayProps {
  onResume: () => void;
  onRestartCheckpoint: () => void;
  onRestartMission?: () => void;
  onAbort: () => void;
  gpuRenderer?: string;
}

export function PauseOverlay({
  onResume,
  onRestartCheckpoint,
  onRestartMission,
  onAbort,
  gpuRenderer,
}: PauseOverlayProps) {
  const hud = useGameSessionStore((s) => s.hud);
  const [qaOpen, setQaOpen] = useState(false);
  const resumeButtonRef = useRef<HTMLButtonElement | null>(null);
  const { isFullscreen, isSupported, toggleFullscreen } = useFullscreen();
  const activeObj = hud.objectives.find((o) => !o.completed && o.status === 'active') ?? hud.objectives[0];

  return (
    <DialogShell
      ariaLabel="Mission Paused"
      className="fixed inset-0 z-30 bg-black/82 flex items-center justify-center overflow-y-auto"
      style={{
        paddingTop: 'max(10px, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(10px, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(14px, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(14px, env(safe-area-inset-right, 0px))',
      }}
      onEscape={qaOpen ? undefined : onResume}
      trapFocus={!qaOpen}
      initialFocusRef={resumeButtonRef}
    >
      <Card className="max-w-md [@media(max-height:460px)]:max-w-lg w-full my-auto max-h-[94dvh] overflow-y-auto">
        <CardContent className="space-y-2.5 [@media(max-height:460px)]:space-y-1.5 p-4 sm:p-5 [@media(max-height:460px)]:p-3">
          <div className="border-b border-zinc-800 pb-2.5 [@media(max-height:460px)]:pb-1.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-amber-500">
              Operation Suspended // Stage {hud.activeStageIndex}/{hud.totalStages}
            </p>
            <h2 className="font-display text-xl sm:text-2xl [@media(max-height:460px)]:text-lg font-bold uppercase text-white">
              Mission Paused
            </h2>
            {activeObj && (
              <div className="mt-1.5 [@media(max-height:460px)]:mt-1 bg-[#0B0E11] border border-zinc-800 px-2.5 py-1.5 [@media(max-height:460px)]:py-1 rounded-sm">
                <div className="font-mono text-[10px] text-cyan-400 uppercase">{activeObj.stageTitle}</div>
                <div className="text-xs font-bold text-zinc-100 mt-0.5">
                  {activeObj.title} ({activeObj.current}/{activeObj.target})
                </div>
                {activeObj.description && (
                  <div className="text-[11px] text-zinc-400 mt-0.5 leading-snug [@media(max-height:460px)]:line-clamp-1">
                    {activeObj.description}
                  </div>
                )}
              </div>
            )}
          </div>

          <Button
            ref={resumeButtonRef}
            className="w-full min-h-[44px] [@media(max-height:460px)]:min-h-[38px]"
            size="lg"
            onClick={onResume}
          >
            <Play className="w-4 h-4 fill-current" /> Resume Combat
          </Button>

          <div className="grid grid-cols-1 sm:grid-cols-2 [@media(max-height:460px)]:grid-cols-3 gap-2 [@media(max-height:460px)]:gap-1.5">
            <Button className="w-full min-h-[44px] [@media(max-height:460px)]:min-h-[38px] [@media(max-height:460px)]:px-2 [@media(max-height:460px)]:text-xs" variant="secondary" onClick={onRestartCheckpoint}>
              <RotateCcw className="w-4 h-4 shrink-0" /> Restart Checkpoint
            </Button>
            {onRestartMission && (
              <Button className="w-full min-h-[44px] [@media(max-height:460px)]:min-h-[38px] [@media(max-height:460px)]:px-2 [@media(max-height:460px)]:text-xs" variant="outline" onClick={onRestartMission}>
                <RotateCcw className="w-4 h-4 shrink-0" /> Restart Mission
              </Button>
            )}
            {isSupported && (
              <Button
                className="w-full min-h-[44px] [@media(max-height:460px)]:min-h-[38px] [@media(max-height:460px)]:px-2 [@media(max-height:460px)]:text-xs"
                variant="outline"
                data-testid="pause-toggle-fullscreen"
                onClick={() => void toggleFullscreen()}
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-4 h-4 shrink-0 text-amber-400" />
                    <span>Exit Fullscreen</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-4 h-4 shrink-0 text-cyan-400" />
                    <span>Fullscreen</span>
                  </>
                )}
              </Button>
            )}
            <Button
              className="w-full min-h-[44px] [@media(max-height:460px)]:min-h-[38px] [@media(max-height:460px)]:px-2 [@media(max-height:460px)]:text-xs"
              variant="outline"
              onClick={() => uiStore.getState().openHowToPlayFrom('paused')}
            >
              <BookOpen className="w-4 h-4 shrink-0" /> Field Manual &amp; Controls
            </Button>
            <Button
              className="w-full min-h-[44px] [@media(max-height:460px)]:min-h-[38px] [@media(max-height:460px)]:px-2 [@media(max-height:460px)]:text-xs"
              variant="outline"
              onClick={() => uiStore.getState().openSettingsFrom('paused')}
            >
              <Settings className="w-4 h-4 shrink-0" /> Settings
            </Button>
            <Button
              className="w-full min-h-[44px] [@media(max-height:460px)]:min-h-[38px] [@media(max-height:460px)]:px-2 [@media(max-height:460px)]:text-xs"
              variant="outline"
              onClick={() => setQaOpen(true)}
            >
              <MonitorCheck className="w-4 h-4 shrink-0" /> System Info
            </Button>
            <Button className="w-full min-h-[44px] [@media(max-height:460px)]:min-h-[38px] [@media(max-height:460px)]:px-2 [@media(max-height:460px)]:text-xs" variant="danger" onClick={onAbort}>
              Abort to HQ
            </Button>
          </div>
        </CardContent>
      </Card>
      <HardwareQaModal open={qaOpen} onClose={() => setQaOpen(false)} gpuRenderer={gpuRenderer} />
    </DialogShell>
  );
}
