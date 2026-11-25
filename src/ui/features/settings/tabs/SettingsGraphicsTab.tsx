import { TransitionStartFunction } from 'react';
import { Activity, AlertTriangle } from 'lucide-react';
import { GpuCapabilityReport } from '@/src/rendering/GpuCapabilityDetector';
import { DirectorTelemetrySnapshot } from '@/src/rendering/RenderingQualityDirector';
import { QualityTierSchema } from '@/src/schemas/common.schema';
import {
  AntiAliasingModeSchema,
  DrawDistanceSettingSchema,
  QualityPresetProfile,
  QualityPresetProfileSchema,
  RendererBackendPreferenceSchema,
  ShadowMapResolutionSchema,
  SubQualityLevelSchema,
} from '@/src/schemas/settings.schema';
import { useSettingsStore } from '@/src/stores/settingsStore';
import { Button } from '@/src/ui/primitives/Button';
import { Select, Slider, Switch } from '@/src/ui/primitives/Controls';
import { TabsContent } from '@/src/ui/primitives/Tabs';
import { SettingRow, TelemetryMetric } from '../SettingsComponents';

export interface SettingsGraphicsTabProps {
  hardwareProfileLabel: string;
  qualityTelemetry: DirectorTelemetrySnapshot | null;
  latestGpuReport: GpuCapabilityReport | null;
  handleRedetect: () => void;
  startSettingsTransition: TransitionStartFunction;
}

export function SettingsGraphicsTab({
  hardwareProfileLabel,
  qualityTelemetry,
  latestGpuReport,
  handleRedetect,
  startSettingsTransition,
}: SettingsGraphicsTabProps) {
  const graphics = useSettingsStore((s) => s.graphics);
  const updateGraphics = useSettingsStore((s) => s.updateGraphics);
  const applyQualityProfile = useSettingsStore((s) => s.applyQualityProfile);

  return (
    <TabsContent value="graphics" className="space-y-3">
      {/* Hardware Capability & Adaptive Director Telemetry Card */}
      <div
        data-testid="graphics-telemetry-card"
        className="bg-[var(--vg-bg-recessed)] border border-[var(--vg-border-subtle)] rounded-sm p-3.5 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[var(--vg-accent-cyan)]" />
            <span className="font-mono text-xs uppercase tracking-wider text-[var(--vg-text-primary)]">
              Active Hardware Profile: {hardwareProfileLabel}
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="min-h-[38px]"
            onClick={handleRedetect}
          >
            Re-Detect Optimal Preset
          </Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
          <TelemetryMetric
            label="Director Mode"
            value={
              graphics.qualityProfile === 'auto_adaptive'
                ? 'AUTO ADAPTIVE'
                : graphics.qualityProfile.toUpperCase()
            }
          />
          <TelemetryMetric
            label="CPU P50 / P95"
            value={
              qualityTelemetry
                ? `${qualityTelemetry.cpuFrameMsP50.toFixed(1)} / ${qualityTelemetry.cpuFrameMsP95.toFixed(1)}ms`
                : 'Pending play'
            }
          />
          <TelemetryMetric
            label="Draw Calls"
            value={qualityTelemetry ? String(qualityTelemetry.drawCalls) : '—'}
          />
          <TelemetryMetric
            label="Hardware Probe"
            value={
              latestGpuReport
                ? `${latestGpuReport.score}/100 · WebGL${latestGpuReport.signals.webglVersion || '?'}`
                : 'Standard'
            }
          />
        </div>

        {qualityTelemetry?.activeReductions && qualityTelemetry.activeReductions.length > 0 && (
          <div className="text-[11px] font-mono text-[var(--vg-accent-cyan)]">
            Active Adaptive Scaling: {qualityTelemetry.activeReductions.join(' · ')}
          </div>
        )}

        {qualityTelemetry?.advisoryMessage && (
          <div className="flex items-start gap-2 text-xs text-[var(--vg-accent-amber)] bg-[var(--vg-accent-amber)]/10 border border-[var(--vg-accent-amber)]/40 px-3 py-2 rounded-sm">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{qualityTelemetry.advisoryMessage}</span>
          </div>
        )}
      </div>

      <SettingRow
        label="Graphics Quality Profile"
        hint="Auto Adaptive tunes independent dimensions cleanly; Manual/Preset modes strictly lock your selections."
      >
        <Select
          aria-label="Graphics Quality Profile"
          value={graphics.qualityProfile}
          onValueChange={(v) =>
            startSettingsTransition(() => {
              applyQualityProfile(QualityPresetProfileSchema.parse(v) as QualityPresetProfile);
            })
          }
          options={[
            { value: 'auto_adaptive', label: 'Auto Adaptive (Recommended)' },
            { value: 'cinematic', label: 'Cinematic (Locked)' },
            { value: 'balanced', label: 'Balanced (Locked)' },
            { value: 'performance', label: 'Performance (Locked)' },
            { value: 'manual', label: 'Manual (Locked)' },
            { value: 'custom', label: 'Custom (Locked)' },
          ]}
        />
      </SettingRow>

      <SettingRow
        label="Legacy Quality Tier"
        hint="Sets baseline shadow distance and particle governor profile."
      >
        <Select
          aria-label="Quality Preset"
          value={graphics.quality}
          onValueChange={(v) => updateGraphics({ quality: QualityTierSchema.parse(v) })}
          options={[
            { value: 'low', label: 'Low (Performance)' },
            { value: 'medium', label: 'Medium (Balanced)' },
            { value: 'high', label: 'High (Tactical)' },
            { value: 'ultra', label: 'Ultra (Cinematic)' },
          ]}
        />
      </SettingRow>

      <SettingRow
        label="Shadow Cascades (CSM)"
        hint="Three.js Cascaded Shadow Maps near-to-far split count."
      >
        <Select
          aria-label="Shadow Cascades"
          value={String(graphics.csmCascades)}
          onValueChange={(v) => updateGraphics({ csmCascades: Number(v) })}
          options={[
            { value: '1', label: '1 Cascade (Low Cost)' },
            { value: '2', label: '2 Cascades (Mobile / iGPU)' },
            { value: '3', label: '3 Cascades (Desktop)' },
            { value: '4', label: '4 Cascades (Cinematic)' },
          ]}
        />
      </SettingRow>

      <SettingRow
        label="Shadow Map Resolution"
        hint="Higher resolution sharpens architectural contact shadows."
      >
        <Select
          aria-label="Shadow Map Resolution"
          value={String(graphics.shadowMapSize)}
          onValueChange={(v) =>
            updateGraphics({ shadowMapSize: ShadowMapResolutionSchema.parse(Number(v)) })
          }
          options={[
            { value: '512', label: '512px (Performance)' },
            { value: '1024', label: '1024px (Balanced)' },
            { value: '2048', label: '2048px (High Detail)' },
          ]}
        />
      </SettingRow>

      <SettingRow label="Dynamic Shadows" hint="Enables directional sun & cascade shadow projection.">
        <Switch
          aria-label="Dynamic Shadows"
          checked={graphics.shadowsEnabled}
          onCheckedChange={(shadowsEnabled) => updateGraphics({ shadowsEnabled })}
        />
      </SettingRow>

      <SettingRow label="Ambient Occlusion" hint="Deepens crevice shading on structures and vehicles.">
        <Switch
          aria-label="Ambient Occlusion"
          checked={graphics.ambientOcclusion}
          onCheckedChange={(ambientOcclusion) => updateGraphics({ ambientOcclusion })}
        />
      </SettingRow>

      <SettingRow label="Volumetric Atmosphere & Fog" hint="Layered mission haze, dawn rays, and night searchlight cones.">
        <Switch
          aria-label="Volumetric Fog"
          checked={graphics.volumetricFog}
          onCheckedChange={(volumetricFog) => updateGraphics({ volumetricFog })}
        />
      </SettingRow>

      <SettingRow label="Wet Surface Reflections" hint="Localized outdoor asphalt puddle sheen in damp & monsoon operations.">
        <Switch
          aria-label="Wet Reflections"
          checked={graphics.wetReflections}
          onCheckedChange={(wetReflections) => updateGraphics({ wetReflections })}
        />
      </SettingRow>

      <SettingRow label="Bloom & Emissive Glow" hint="Restrained ACES bloom on muzzle flashes, tracers, and molten hazards.">
        <Switch
          aria-label="Bloom"
          checked={graphics.bloomEnabled}
          onCheckedChange={(bloomEnabled) => updateGraphics({ bloomEnabled })}
        />
      </SettingRow>

      <SettingRow label="Filmic Color Grading" hint="Mission-specific calibrated ACES Filmic look.">
        <Switch
          aria-label="Color Grading"
          checked={graphics.colorGrading}
          onCheckedChange={(colorGrading) => updateGraphics({ colorGrading })}
        />
      </SettingRow>

      <SettingRow
        label="Anti-Aliasing"
        hint="Hardware-adaptive MSAA 4x/2x or SMAA post-process edge smoothing (applies between firefights)."
      >
        <Select
          aria-label="Anti-Aliasing"
          value={graphics.antiAliasingMode ?? 'auto'}
          onValueChange={(v) => {
            const antiAliasingMode = AntiAliasingModeSchema.parse(v);
            updateGraphics({
              antiAliasingMode,
              antialiasing: antiAliasingMode !== 'off',
            });
          }}
          options={[
            { value: 'auto', label: 'Auto (Hardware-Adaptive)' },
            { value: 'msaa4', label: 'MSAA 4x' },
            { value: 'msaa2', label: 'MSAA 2x' },
            { value: 'smaa', label: 'SMAA' },
            { value: 'off', label: 'Off' },
          ]}
        />
      </SettingRow>

      <SettingRow
        label={`Surface Decal Budget (${graphics.decalBudget} persistent decals)`}
        hint="Ring-buffered DecalGeometry bullet holes and explosion scorch marks."
      >
        <div className="w-48 sm:w-52">
          <Slider
            aria-label="Surface Decal Budget"
            value={graphics.decalBudget}
            min={0}
            max={256}
            step={16}
            onValueChange={(decalBudget) => updateGraphics({ decalBudget })}
          />
        </div>
      </SettingRow>

      <SettingRow label="Texture Quality" hint="Procedural PBR material resolution and anisotropic filtering.">
        <Select
          aria-label="Texture Quality"
          value={graphics.textureQuality}
          onValueChange={(v) =>
            updateGraphics({ textureQuality: SubQualityLevelSchema.parse(v) })
          }
          options={[
            { value: 'low', label: 'Low' },
            { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High' },
          ]}
        />
      </SettingRow>

      <SettingRow label="Effects & Particle Density">
        <Select
          aria-label="Effects Quality"
          value={graphics.effectsQuality}
          onValueChange={(v) =>
            updateGraphics({ effectsQuality: SubQualityLevelSchema.parse(v) })
          }
          options={[
            { value: 'low', label: 'Low' },
            { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High' },
          ]}
        />
      </SettingRow>

      <SettingRow label="Foliage & Environmental Clutter">
        <Select
          aria-label="Foliage Density"
          value={graphics.foliageDensity}
          onValueChange={(v) =>
            updateGraphics({ foliageDensity: SubQualityLevelSchema.parse(v) })
          }
          options={[
            { value: 'low', label: 'Low' },
            { value: 'medium', label: 'Medium' },
            { value: 'high', label: 'High' },
          ]}
        />
      </SettingRow>

      <SettingRow label="Draw Distance">
        <Select
          aria-label="Draw Distance"
          value={graphics.drawDistance}
          onValueChange={(v) =>
            updateGraphics({ drawDistance: DrawDistanceSettingSchema.parse(v) })
          }
          options={[
            { value: 'auto', label: 'Auto (Follows Preset)' },
            { value: 'short', label: 'Short (160m)' },
            { value: 'medium', label: 'Medium (260m)' },
            { value: 'long', label: 'Long (380m)' },
            { value: 'ultra', label: 'Ultra (520m)' },
          ]}
        />
      </SettingRow>

      <SettingRow label={`Field of View (${graphics.fov}°)`}>
        <div className="w-48 sm:w-52">
          <Slider
            aria-label="Field of View"
            value={graphics.fov}
            min={60}
            max={110}
            step={1}
            onValueChange={(fov) => updateGraphics({ fov })}
          />
        </div>
      </SettingRow>

      <SettingRow
        label="Renderer Backend"
        hint="WebGL2 is active; WebGPU seam activates automatically when promoted."
      >
        <Select
          aria-label="Renderer Backend"
          value={graphics.rendererBackend}
          onValueChange={(v) =>
            updateGraphics({ rendererBackend: RendererBackendPreferenceSchema.parse(v) })
          }
          options={[
            { value: 'auto', label: 'Auto (WebGL2 + WebGPU Ready)' },
            { value: 'webgl2', label: 'WebGL2 Stable' },
            { value: 'webgpu', label: 'WebGPU Experimental Seam' },
          ]}
        />
      </SettingRow>
    </TabsContent>
  );
}
