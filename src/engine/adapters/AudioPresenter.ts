import { AudioManager, SoundId } from '@/src/audio/AudioManager';
import { PresentationCueBuffer, AudioCue } from '@/src/gameplay/simulation/PresentationCueBuffer';

/**
 * Concrete Audio Presenter.
 * Drains deterministic spatial and 2D audio cues from the simulation PresentationCueBuffer
 * and forwards them to AudioManager with priority and spatial handling.
 */
export class AudioPresenter {
  constructor(private readonly audio: AudioManager) {}

  public drainPresentationAudio(cueBuffer: PresentationCueBuffer): number {
    return cueBuffer.drainAudio((cue: AudioCue) => {
      if (!cue.soundId) return;
      if (cue.spatial) {
        this.audio.playSpatial(
          cue.soundId as SoundId,
          cue.x,
          cue.y,
          cue.z,
          cue.priority,
          cue.volume
        );
      } else {
        this.audio.play2D(
          cue.soundId as SoundId,
          cue.priority,
          cue.volume
        );
      }
    });
  }
}
