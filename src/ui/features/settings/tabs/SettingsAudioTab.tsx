import { AudioDynamicRangeSchema, AudioSettingsSchema } from '@/src/schemas/settings.schema';
import { useAudioSettingsStore } from '@/src/stores/audioSettingsStore';
import { MusicPlayerPanel } from '@/src/ui/features/title/MusicPlayerPanel';
import { Select, Slider, Switch } from '@/src/ui/primitives/Controls';
import { TabsContent } from '@/src/ui/primitives/Tabs';
import { SettingRow } from '../SettingsComponents';

export function SettingsAudioTab() {
  const audio = useAudioSettingsStore((s) => s);

  return (
    <TabsContent value="audio" className="space-y-3">
      <SettingRow label="Mute All Audio">
        <Switch
          aria-label="Mute All Audio"
          checked={audio.muted}
          onCheckedChange={(muted) => audio.updateAudio({ muted })}
        />
      </SettingRow>

      {(
        [
          ['masterVolume', 'Master Volume'],
          ['sfxVolume', 'Combat SFX & Foley'],
          ['musicVolume', 'Tactical Score & Music'],
          ['dialogueVolume', 'Squad Radio & Callouts'],
          ['ambienceVolume', 'Environmental Ambience'],
        ] as const
      ).map(([field, label]) => (
        <SettingRow
          key={field}
          label={`${label} (${Math.round(audio[field] * 100)}%)`}
        >
          <div className="w-48 sm:w-52">
            <Slider
              aria-label={label}
              value={audio[field]}
              min={0}
              max={1}
              step={0.05}
              onValueChange={(val) => {
                const parsed = AudioSettingsSchema.partial().safeParse({ [field]: val });
                if (parsed.success) audio.updateAudio(parsed.data);
              }}
            />
          </div>
        </SettingRow>
      ))}

      <SettingRow
        label="Spatial 3D Positioning"
        hint="Native Web Audio distance roll-off, stereo azimuth pan, and obstacle low-pass occlusion."
      >
        <Switch
          aria-label="Spatial 3D Positioning"
          checked={audio.spatialAudioEnabled}
          onCheckedChange={(spatialAudioEnabled) => audio.updateAudio({ spatialAudioEnabled })}
        />
      </SettingRow>

      <SettingRow
        label="Environmental Acoustic Reverb"
        hint="Shared ConvolverNode acoustic reflections for urban canyons, bunkers, jungles, and foundries."
      >
        <Switch
          aria-label="Environmental Reverb"
          checked={audio.environmentalReverbEnabled}
          onCheckedChange={(environmentalReverbEnabled) =>
            audio.updateAudio({ environmentalReverbEnabled })
          }
        />
      </SettingRow>

      <SettingRow
        label="Dynamic Range Mix"
        hint="Night Mode compresses loud explosions while keeping footsteps and radio cues clear."
      >
        <Select
          aria-label="Dynamic Range Mix"
          value={audio.dynamicRange}
          onValueChange={(v) =>
            audio.updateAudio({ dynamicRange: AudioDynamicRangeSchema.parse(v) })
          }
          options={[
            { value: 'tactical', label: 'Balanced Tactical Mix' },
            { value: 'night_mode', label: 'Night Mode (Compressed)' },
            { value: 'cinema', label: 'Cinema Wide Dynamic Range' },
          ]}
        />
      </SettingRow>

      <SettingRow
        label="Squad Radio Ducking"
        hint="Attenuates ambient noise and reverb during incoming tactical dispatches."
      >
        <Switch
          aria-label="Squad Radio Ducking"
          checked={audio.radioDucking}
          onCheckedChange={(radioDucking) => audio.updateAudio({ radioDucking })}
        />
      </SettingRow>

      <div className="pt-2 border-t border-[var(--vg-border-subtle)]">
        <MusicPlayerPanel />
      </div>
    </TabsContent>
  );
}
