import { Crosshair } from 'lucide-react';
import {
  CrosshairColor,
  CrosshairStyleSchema,
  HudPresetSchema,
} from '@/src/schemas/settings.schema';
import { useSettingsStore } from '@/src/stores/settingsStore';
import { Select, Slider } from '@/src/ui/primitives/Controls';
import { TabsContent } from '@/src/ui/primitives/Tabs';
import { CrosshairPreview, SettingRow, ToggleCard } from '../SettingsComponents';

export const CROSSHAIR_SWATCHES: CrosshairColor[] = [
  '#F59E0B',
  '#38BDF8',
  '#FFFFFF',
  '#10B981',
  '#EF4444',
];

export function SettingsHudTab() {
  const hud = useSettingsStore((s) => s.hud);
  const updateHud = useSettingsStore((s) => s.updateHud);

  return (
    <TabsContent value="hud" className="space-y-3">
      <SettingRow
        label="Tactical HUD Preset"
        hint="Minimal Diegetic attenuates non-critical chrome during combat while preserving threat clarity."
      >
        <Select
          aria-label="HUD Preset"
          value={hud.preset}
          onValueChange={(v) => updateHud({ preset: HudPresetSchema.parse(v) })}
          options={[
            { value: 'minimal_diegetic', label: 'Minimal Diegetic (Recommended)' },
            { value: 'immersive', label: 'Immersive Low-Chrome' },
            { value: 'full_tactical', label: 'Full Tactical Telemetry' },
          ]}
        />
      </SettingRow>

      <SettingRow label={`HUD Master Opacity (${Math.round(hud.opacity * 100)}%)`}>
        <div className="w-48 sm:w-52">
          <Slider
            aria-label="HUD Master Opacity"
            value={hud.opacity}
            min={0.45}
            max={1.0}
            step={0.05}
            onValueChange={(opacity) => updateHud({ opacity })}
          />
        </div>
      </SettingRow>

      <SettingRow label={`HUD Scale (${Math.round(hud.scale * 100)}%)`}>
        <div className="w-48 sm:w-52">
          <Slider
            aria-label="HUD Scale Slider"
            value={hud.scale}
            min={0.85}
            max={1.25}
            step={0.05}
            onValueChange={(scale) => updateHud({ scale })}
          />
        </div>
      </SettingRow>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <ToggleCard
          label="Top Compass Strip"
          checked={hud.showCompass}
          onChange={(showCompass) => updateHud({ showCompass })}
        />
        <ToggleCard
          label="Tactical Radar Mini-Map"
          checked={hud.showRadar}
          onChange={(showRadar) => updateHud({ showRadar })}
        />
        <ToggleCard
          label="Objective Waypoint Markers"
          checked={hud.showObjectiveMarkers}
          onChange={(showObjectiveMarkers) => updateHud({ showObjectiveMarkers })}
        />
        <ToggleCard
          label="Combat Kill Feed"
          checked={hud.showKillfeed}
          onChange={(showKillfeed) => updateHud({ showKillfeed })}
        />
        <ToggleCard
          label="Fireteam Squad Roster"
          checked={hud.showSquadRoster}
          onChange={(showSquadRoster) => updateHud({ showSquadRoster })}
        />
        <ToggleCard
          label="Dynamic Recoil Crosshair Expansion"
          checked={hud.crosshairDynamicSpread}
          onChange={(crosshairDynamicSpread) => updateHud({ crosshairDynamicSpread })}
        />
      </div>

      {/* Crosshair Customization Builder + Live Preview */}
      <div className="bg-[var(--vg-bg-recessed)] border border-[var(--vg-border-subtle)] rounded-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crosshair className="w-4 h-4 text-[var(--vg-accent-amber)]" />
            <span className="font-mono text-xs uppercase tracking-wider text-[var(--vg-text-primary)]">
              Crosshair Optics Calibration
            </span>
          </div>
          <div
            data-testid="crosshair-live-preview"
            className="w-20 h-14 bg-[#080B0F] border border-[var(--vg-border-subtle)] rounded-sm flex items-center justify-center relative"
          >
            <CrosshairPreview
              style={hud.crosshairStyle}
              color={hud.crosshairColor}
              thickness={hud.crosshairThickness}
              gap={hud.crosshairGap}
            />
          </div>
        </div>

        <SettingRow label="Reticle Geometry">
          <Select
            aria-label="Crosshair Style"
            value={hud.crosshairStyle}
            onValueChange={(v) =>
              updateHud({ crosshairStyle: CrosshairStyleSchema.parse(v) })
            }
            options={[
              { value: 'tactical', label: 'Tactical Mil-Dot' },
              { value: 'classic', label: 'Classic Cross' },
              { value: 'dot', label: 'Center Precision Dot' },
              { value: 'dynamic', label: 'Dynamic Spread Arms' },
            ]}
          />
        </SettingRow>

        <SettingRow label="Reticle Color">
          <div className="flex items-center gap-2">
            {CROSSHAIR_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Set crosshair color ${hex}`}
                onClick={() => updateHud({ crosshairColor: hex })}
                className={`w-7 h-7 rounded-sm border-2 cursor-pointer ${
                  hud.crosshairColor === hex
                    ? 'border-white scale-110'
                    : 'border-[var(--vg-border-subtle)]'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </SettingRow>

        <SettingRow label={`Reticle Thickness (${hud.crosshairThickness.toFixed(1)}px)`}>
          <div className="w-48 sm:w-52">
            <Slider
              aria-label="Crosshair Thickness"
              value={hud.crosshairThickness}
              min={1}
              max={4}
              step={0.5}
              onValueChange={(crosshairThickness) => updateHud({ crosshairThickness })}
            />
          </div>
        </SettingRow>

        <SettingRow label={`Center Gap (${hud.crosshairGap}px)`}>
          <div className="w-48 sm:w-52">
            <Slider
              aria-label="Crosshair Gap"
              value={hud.crosshairGap}
              min={2}
              max={12}
              step={1}
              onValueChange={(crosshairGap) => updateHud({ crosshairGap })}
            />
          </div>
        </SettingRow>
      </div>
    </TabsContent>
  );
}
