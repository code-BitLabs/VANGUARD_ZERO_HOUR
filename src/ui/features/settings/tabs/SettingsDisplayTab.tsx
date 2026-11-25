import { Maximize2, Minimize2, Monitor } from 'lucide-react';
import { FpsCapSchema, TargetRefreshRateSchema } from '@/src/schemas/settings.schema';
import { useSettingsStore } from '@/src/stores/settingsStore';
import { useFullscreen } from '@/src/ui/app/fullscreen';
import { Button } from '@/src/ui/primitives/Button';
import { Select, Slider, Switch } from '@/src/ui/primitives/Controls';
import { TabsContent } from '@/src/ui/primitives/Tabs';
import { SettingRow } from '../SettingsComponents';

export function SettingsDisplayTab() {
  const display = useSettingsStore((s) => s.display);
  const graphics = useSettingsStore((s) => s.graphics);
  const updateDisplay = useSettingsStore((s) => s.updateDisplay);
  const updateGraphics = useSettingsStore((s) => s.updateGraphics);
  const { isFullscreen, isSupported, toggleFullscreen } = useFullscreen();

  return (
    <TabsContent value="display" className="space-y-3">
      <SettingRow
        label="Resolution & Presentation"
        hint="Browser viewport scales automatically with hardware pixel ratio caps."
      >
        <div className="inline-flex items-center gap-2 font-mono text-xs text-[var(--vg-text-secondary)]">
          <Monitor className="w-4 h-4 text-[var(--vg-accent-cyan)]" />
          <span>
            {typeof window !== 'undefined'
              ? `${window.innerWidth}×${window.innerHeight} @ ${(window.devicePixelRatio || 1).toFixed(1)}x`
              : 'Adaptive Viewport'}
          </span>
        </div>
      </SettingRow>

      <SettingRow
        label={`Render Scale (${Math.round(graphics.renderScale * 100)}%)`}
        hint="Internal 3D resolution scale (lower improves GPU fill-rate on mobile and integrated GPUs)."
      >
        <div className="w-48 sm:w-52">
          <Slider
            aria-label="Display Render Scale"
            value={graphics.renderScale}
            min={0.5}
            max={1.0}
            step={0.05}
            onValueChange={(renderScale) => updateGraphics({ renderScale })}
          />
        </div>
      </SettingRow>

      <SettingRow
        label={`Max Device Pixel Ratio (${graphics.maxDpr.toFixed(2)}x)`}
        hint="Caps high-DPI supersampling to stabilize frame pacing."
      >
        <div className="w-48 sm:w-52">
          <Slider
            aria-label="Max DPR"
            value={graphics.maxDpr}
            min={1.0}
            max={2.0}
            step={0.25}
            onValueChange={(maxDpr) => updateGraphics({ maxDpr })}
          />
        </div>
      </SettingRow>

      <SettingRow
        label="Frame Rate Cap"
        hint="Limit frame rate to reduce mobile battery drain and thermal throttling."
      >
        <Select
          aria-label="Display Frame Rate Cap"
          value={String(graphics.fpsCap)}
          onValueChange={(v) => updateGraphics({ fpsCap: FpsCapSchema.parse(Number(v)) })}
          options={[
            { value: '30', label: '30 FPS (Battery Saver)' },
            { value: '60', label: '60 FPS (Standard)' },
            { value: '120', label: '120 FPS (High Refresh)' },
            { value: '0', label: 'Uncapped (Display Refresh)' },
          ]}
        />
      </SettingRow>

      <SettingRow
        label="Target Display Refresh Rate"
        hint="Calibrates the Adaptive Rendering Director frame-budget threshold."
      >
        <Select
          aria-label="Target Refresh Rate"
          value={String(graphics.targetRefreshRate)}
          onValueChange={(v) =>
            updateGraphics({ targetRefreshRate: TargetRefreshRateSchema.parse(Number(v)) })
          }
          options={[
            { value: '60', label: '60 Hz (16.7ms Budget)' },
            { value: '90', label: '90 Hz (11.1ms Budget)' },
            { value: '120', label: '120 Hz (8.3ms Budget)' },
          ]}
        />
      </SettingRow>

      {isSupported && (
        <SettingRow
          label="Display Mode"
          hint="Toggle between native browser fullscreen immersion and standard windowed mode."
        >
          <Button
            type="button"
            variant={isFullscreen ? 'primary' : 'outline'}
            size="sm"
            data-testid="settings-toggle-fullscreen"
            onClick={() => void toggleFullscreen()}
            className="min-h-[38px] text-xs uppercase font-mono tracking-wider"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 mr-1.5" /> Fullscreen (Active)
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 mr-1.5" /> Enter Fullscreen
              </>
            )}
          </Button>
        </SettingRow>
      )}

      <SettingRow
        label={`Interface Scale (${Math.round(display.uiScale * 100)}%)`}
        hint="Adjusts menu and HUD layout scaling across monitors and tablets."
      >
        <div className="w-48 sm:w-52">
          <Slider
            aria-label="Interface Scale"
            value={display.uiScale}
            min={0.85}
            max={1.25}
            step={0.05}
            onValueChange={(uiScale) => {
              updateDisplay({ uiScale });
            }}
          />
        </div>
      </SettingRow>

      <SettingRow
        label="Show Compact FPS Counter"
        hint="Displays a subtle, non-intrusive frame rate readout in the HUD corner."
      >
        <Switch
          aria-label="Show FPS Counter"
          checked={display.showFpsCounter}
          onCheckedChange={(showFpsCounter) => updateDisplay({ showFpsCounter })}
        />
      </SettingRow>

      <SettingRow
        label="Show Live Frame-Time & Hardware Telemetry"
        hint="Displays CPU P50/P95/P99 frame times, draw calls, and active adaptive scaling reductions."
      >
        <Switch
          aria-label="Show Performance Telemetry"
          checked={display.showPerformanceTelemetry}
          onCheckedChange={(showPerformanceTelemetry) =>
            updateDisplay({ showPerformanceTelemetry })
          }
        />
      </SettingRow>

      <SettingRow
        label="Menu Artwork Parallax"
        hint="Subtle atmospheric depth motion on Command HQ backdrop (automatically off with Reduced Motion)."
      >
        <Switch
          aria-label="Menu Parallax"
          checked={display.menuParallaxEnabled}
          onCheckedChange={(menuParallaxEnabled) => updateDisplay({ menuParallaxEnabled })}
        />
      </SettingRow>
    </TabsContent>
  );
}
