import { afterEach, describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { SpatialAcousticEngine } from '@/src/audio/SpatialAcousticEngine';
import { ResourceManager } from '@/src/core/ResourceManager';

const RADIO_VOICE_PROFILE = {
  basePitchHz: 180,
  formantPitchHz: 1200,
  cadenceMs: 180,
  radioClickHz: 2400,
} as const;

/** Shares the music-duck durations: 2.6 s CRITICAL, 1.8 s TACTICAL. */
const CRITICAL_DUCK_SEC = 2.6;
const TACTICAL_DUCK_SEC = 1.8;

interface Rig {
  audio: AudioManager;
  acoustics: SpatialAcousticEngine;
  dispose: () => void;
}

function createRig(radioDucking: boolean): Rig {
  const resources = new ResourceManager();
  const audio = new AudioManager(resources, { radioDucking });
  const acoustics = new SpatialAcousticEngine();
  audio.attachSpatialAcoustics(acoustics);
  return {
    audio,
    acoustics,
    dispose: () => {
      audio.dispose();
      acoustics.dispose();
      resources.disposeAll();
    },
  };
}

describe('radio ducking drives the spatial mix', () => {
  const rigs: Rig[] = [];

  const rig = (radioDucking = true): Rig => {
    const created = createRig(radioDucking);
    rigs.push(created);
    return created;
  };

  afterEach(() => {
    while (rigs.length > 0) rigs.pop()?.dispose();
  });

  it('activates ducking when a radio cue plays', () => {
    const { audio, acoustics } = rig(true);
    expect(acoustics.isRadioDuckingActive()).toBe(false);

    audio.playOperatorRadioVoice(RADIO_VOICE_PROFILE, 'CRITICAL');

    expect(acoustics.isRadioDuckingActive()).toBe(true);
  });

  it('decays back to inactive once tick advances past the cue duration', () => {
    const { audio, acoustics } = rig(true);
    audio.playOperatorRadioVoice(RADIO_VOICE_PROFILE, 'CRITICAL');

    audio.tick(CRITICAL_DUCK_SEC - 0.01);
    expect(acoustics.isRadioDuckingActive()).toBe(true);

    audio.tick(0.02);
    expect(acoustics.isRadioDuckingActive()).toBe(false);
  });

  it('never activates ducking when the setting is disabled', () => {
    const { audio, acoustics } = rig(false);

    audio.playOperatorRadioVoice(RADIO_VOICE_PROFILE, 'CRITICAL');

    expect(acoustics.isRadioDuckingActive()).toBe(false);
    audio.tick(CRITICAL_DUCK_SEC - 0.01);
    expect(acoustics.isRadioDuckingActive()).toBe(false);
  });

  it('stops ducking immediately when the setting is toggled off mid-cue', () => {
    const { audio, acoustics } = rig(true);
    audio.playOperatorRadioVoice(RADIO_VOICE_PROFILE, 'CRITICAL');
    expect(acoustics.isRadioDuckingActive()).toBe(true);

    audio.applySettings({ radioDucking: false });

    // No tick: the toggle must take effect without waiting for the window to expire.
    expect(acoustics.isRadioDuckingActive()).toBe(false);

    // And re-enabling mid-window restores it, proving the window survived the toggle.
    audio.applySettings({ radioDucking: true });
    expect(acoustics.isRadioDuckingActive()).toBe(true);
  });

  it('extends the window when a second cue overlaps the first', () => {
    const { audio, acoustics } = rig(true);
    audio.playOperatorRadioVoice(RADIO_VOICE_PROFILE, 'TACTICAL');
    audio.tick(TACTICAL_DUCK_SEC - 0.2); // 0.2 s left

    audio.playOperatorRadioVoice(RADIO_VOICE_PROFILE, 'CRITICAL'); // window -> 2.6 s, not remaining 0.2 s
    expect(acoustics.isRadioDuckingActive()).toBe(true);

    // A truncated window would have expired here; the extended one has ~1.6 s left.
    audio.tick(TACTICAL_DUCK_SEC - 0.2);
    expect(acoustics.isRadioDuckingActive()).toBe(true);

    audio.tick(CRITICAL_DUCK_SEC - TACTICAL_DUCK_SEC + 0.2 + 0.01);
    expect(acoustics.isRadioDuckingActive()).toBe(false);
  });
});
