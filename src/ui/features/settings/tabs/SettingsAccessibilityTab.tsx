import { ColorblindModeSchema } from '@/src/schemas/common.schema';
import { useSettingsStore } from '@/src/stores/settingsStore';
import { Select, Switch } from '@/src/ui/primitives/Controls';
import { TabsContent } from '@/src/ui/primitives/Tabs';
import { SettingRow } from '../SettingsComponents';

export function SettingsAccessibilityTab() {
  const accessibility = useSettingsStore((s) => s.accessibility);
  const updateAccessibility = useSettingsStore((s) => s.updateAccessibility);

  return (
    <TabsContent value="accessibility" className="space-y-3">
      <SettingRow
        label="Colorblind Tactical Palette"
        hint="Adapts threat markers, objectives, and reticle highlights across UI and HUD."
      >
        <Select
          aria-label="Colorblind Mode"
          value={accessibility.colorblindMode}
          onValueChange={(v) =>
            updateAccessibility({ colorblindMode: ColorblindModeSchema.parse(v) })
          }
          options={[
            { value: 'standard', label: 'Standard (Amber / Crimson)' },
            { value: 'deuteranopia', label: 'Deuteranopia (Blue / Gold)' },
            { value: 'protanopia', label: 'Protanopia (Cyan / Amber)' },
            { value: 'tritanopia', label: 'Tritanopia (Emerald / Rose)' },
          ]}
        />
      </SettingRow>

      <SettingRow
        label="High Contrast Structural Borders"
        hint="Boosts panel edge contrast and brightens secondary text for low-vision clarity."
      >
        <Switch
          aria-label="High Contrast Borders"
          checked={accessibility.highContrastBorders}
          onCheckedChange={(highContrastBorders) =>
            updateAccessibility({ highContrastBorders })
          }
        />
      </SettingRow>

      <SettingRow
        label="Reduced Motion"
        hint="Disables non-essential UI animations, menu parallax, and rapid flashes."
      >
        <Switch
          aria-label="Reduced Motion"
          checked={accessibility.reducedMotion}
          onCheckedChange={(reducedMotion) => updateAccessibility({ reducedMotion })}
        />
      </SettingRow>

      <SettingRow
        label="Tactical Radio Subtitles"
        hint="Displays concise radio dispatches for mission stages, reinforcements, and extraction."
      >
        <Switch
          aria-label="Tactical Radio Subtitles"
          checked={accessibility.subtitles}
          onCheckedChange={(subtitles) => updateAccessibility({ subtitles })}
        />
      </SettingRow>

      <SettingRow label="Subtitle Text Size">
        <Select
          aria-label="Subtitle Size"
          value={accessibility.subtitleSize}
          onValueChange={(v) =>
            updateAccessibility({
              subtitleSize: v === 'sm' || v === 'lg' ? v : 'md',
            })
          }
          options={[
            { value: 'sm', label: 'Compact (12px)' },
            { value: 'md', label: 'Standard (14px)' },
            { value: 'lg', label: 'Large (18px)' },
          ]}
        />
      </SettingRow>

      <SettingRow
        label="High-Contrast Subtitle Backdrop"
        hint="Places a darkened plate behind radio dialogue for readability over bright explosions."
      >
        <Switch
          aria-label="Subtitle Backdrop"
          checked={accessibility.subtitleBackdrop}
          onCheckedChange={(subtitleBackdrop) =>
            updateAccessibility({ subtitleBackdrop })
          }
        />
      </SettingRow>

      <SettingRow label="Large Interface Typography">
        <Switch
          aria-label="Large Text"
          checked={accessibility.largeTextMode}
          onCheckedChange={(largeTextMode) => updateAccessibility({ largeTextMode })}
        />
      </SettingRow>
    </TabsContent>
  );
}
