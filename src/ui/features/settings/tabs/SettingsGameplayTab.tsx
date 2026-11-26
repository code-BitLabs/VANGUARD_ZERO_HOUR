import { useSettingsStore } from '@/src/stores/settingsStore';
import { Slider, Switch } from '@/src/ui/primitives/Controls';
import { TabsContent } from '@/src/ui/primitives/Tabs';
import { SettingRow } from '../SettingsComponents';

export function SettingsGameplayTab() {
  const gameplay = useSettingsStore((s) => s.gameplay);
  const updateGameplay = useSettingsStore((s) => s.updateGameplay);

  return (
    <TabsContent value="gameplay" className="space-y-3">
      <SettingRow
        label="Contextual Tactical HUD Hints"
        hint="Displays concise non-blocking prompts for reload, breach zones, and extraction status."
      >
        <Switch
          aria-label="Gameplay Tactical Hints"
          checked={gameplay.tacticalGuidanceHints}
          onCheckedChange={(tacticalGuidanceHints) =>
            updateGameplay({ tacticalGuidanceHints })
          }
        />
      </SettingRow>

      <SettingRow
        label="Ballistic Hitmarker Confirmation"
        hint="Shows crisp tactical hit and headshot confirmation ticks at reticle center."
      >
        <Switch
          aria-label="Hitmarker Feedback"
          checked={gameplay.showHitmarkers}
          onCheckedChange={(showHitmarkers) => updateGameplay({ showHitmarkers })}
        />
      </SettingRow>

      <SettingRow
        label="Floating Damage Numbers"
        hint="Optional numeric hit readouts for ballistic range verification."
      >
        <Switch
          aria-label="Show Damage Numbers"
          checked={gameplay.showDamageNumbers}
          onCheckedChange={(showDamageNumbers) => updateGameplay({ showDamageNumbers })}
        />
      </SettingRow>

      <SettingRow
        label={`Camera Shake Intensity (${Math.round(gameplay.cameraShakeIntensity * 100)}%)`}
        hint="Scales explosion and weapon recoil camera impulse (0% disables shake)."
      >
        <div className="w-48 sm:w-52">
          <Slider
            aria-label="Camera Shake Intensity"
            value={gameplay.cameraShakeIntensity}
            min={0}
            max={1.2}
            step={0.05}
            onValueChange={(cameraShakeIntensity) =>
              updateGameplay({ cameraShakeIntensity })
            }
          />
        </div>
      </SettingRow>

      <SettingRow label="Hold to Sprint" hint="Enable to hold Sprint key; disable for tap-to-toggle.">
        <Switch
          aria-label="Hold to Sprint"
          checked={gameplay.holdToSprint}
          onCheckedChange={(holdToSprint) => updateGameplay({ holdToSprint })}
        />
      </SettingRow>

      <SettingRow label="Hold to Crouch" hint="Enable to hold Crouch key; disable for tap-to-toggle.">
        <Switch
          aria-label="Hold to Crouch"
          checked={gameplay.holdToCrouch}
          onCheckedChange={(holdToCrouch) => updateGameplay({ holdToCrouch })}
        />
      </SettingRow>

      <SettingRow
        label="Auto-Reload on Empty Magazine"
        hint="Automatically initiates reload when firing an empty chamber."
      >
        <Switch
          aria-label="Auto Reload on Empty"
          checked={gameplay.autoReloadOnEmpty}
          onCheckedChange={(autoReloadOnEmpty) => updateGameplay({ autoReloadOnEmpty })}
        />
      </SettingRow>

      <SettingRow
        label="Auto-Switch When Fully Dry"
        hint="When the magazine and reserve are both empty, switch to another weapon that still has ammunition."
      >
        <Switch
          aria-label="Auto Switch When Dry"
          checked={gameplay.autoSwitchOnEmpty}
          onCheckedChange={(autoSwitchOnEmpty) => updateGameplay({ autoSwitchOnEmpty })}
        />
      </SettingRow>
    </TabsContent>
  );
}
