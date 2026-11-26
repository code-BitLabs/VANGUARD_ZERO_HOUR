import { AudioManager } from '@/src/audio/AudioManager';
import type { ResourceManager } from '@/src/core/ResourceManager';
import { InputManager } from '@/src/engine/input/InputManager';
import type { AudioSettings, InputSettings } from '@/src/schemas/settings.schema';
import { PointerLockPausePolicy } from '@/src/engine/input/PointerLockPausePolicy';

export type MusicPreferencePatch = Pick<
  AudioSettings,
  'musicTrackId' | 'musicShuffle' | 'musicRepeatMode' | 'musicEnabled'
>;

export interface InputAudioStack {
  audio: AudioManager;
  input: InputManager;
  pointerLockPolicy: PointerLockPausePolicy;
}

export interface InputAudioStackInput {
  resources: ResourceManager;
  canvas: HTMLCanvasElement;
  audio: AudioSettings;
  inputSettings: InputSettings;
  ui: {
    readonly pointerLocked: boolean;
    readonly screen: string;
    readonly tacticalOverviewOpen: boolean;
    readonly combatDebugOpen: boolean;
    setPointerLocked(locked: boolean): void;
  };
  getAudioSettings(): AudioSettings;
  updateAudioSettings(patch: Partial<AudioSettings>): void;
  pause(): void;
  resume(): void;
  now(): number;
}

/**
 * Builds engine-lifetime audio and input infrastructure plus the pointer-lock pause policy.
 *
 * Attaching input to the canvas happens here because that binding belongs to input's lifecycle, not
 * to the engine facade. Music-preference persistence is forwarded through an explicit hook so this
 * module keeps no dependency on the settings store.
 */
export function createInputAudioStack(input: InputAudioStackInput): InputAudioStack {
  const audio = new AudioManager(input.resources, input.audio, (prefs) => {
    const current = input.getAudioSettings();
    if (
      current.musicTrackId !== prefs.musicTrackId ||
      current.musicShuffle !== prefs.musicShuffle ||
      current.musicRepeatMode !== prefs.musicRepeatMode ||
      current.musicEnabled !== prefs.musicEnabled
    ) {
      input.updateAudioSettings(prefs as MusicPreferencePatch);
    }
  });

  const pointerLockPolicy = new PointerLockPausePolicy({
    ui: input.ui,
    pause: input.pause,
    resume: input.resume,
    now: input.now,
  });

  const inputManager = new InputManager(
    input.resources,
    input.inputSettings,
    (locked) => pointerLockPolicy.onLockChange(locked),
    () => pointerLockPolicy.onToggleRequest(),
    () => pointerLockPolicy.canControlPlayer()
  );
  inputManager.attach(input.canvas);

  return { audio, input: inputManager, pointerLockPolicy };
}
