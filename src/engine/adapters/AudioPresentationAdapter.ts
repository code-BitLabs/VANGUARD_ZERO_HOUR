import { AudioManager, SoundId } from '@/src/audio/AudioManager';
import { PresentationCueBuffer } from '@/src/gameplay/simulation/PresentationCueBuffer';
import { MusicCommandPort } from '../contracts/GameCommandPort';
import { MusicPlaybackSnapshot } from '@/src/audio/MusicPlayerController';
import { MUSIC_TRACK_CATALOG } from '@/src/audio/MusicCatalog';

export class AudioPresentationAdapter {
  constructor(private readonly audio: AudioManager) {}

  public drainPresentationAudio(cueBuffer: PresentationCueBuffer): void {
    cueBuffer.drainAudio((cue) => {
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
          cue.volume,
          cue.detuneSemitones
        );
      }
    });
  }

  public createMusicCommandPort(): MusicCommandPort {
    const musicCtrl = this.audio.getMusicController();
    return {
      playTrack: (trackId: string) => {
        void musicCtrl?.selectTrack(trackId, { autoPlay: true, fromUser: true });
      },
      pause: () => {
        musicCtrl?.pause({ fromUser: true });
      },
      resume: () => {
        void musicCtrl?.play({ fromUser: true });
      },
      stop: () => {
        musicCtrl?.stop();
      },
      setVolume: (volume: number) => {
        this.audio.applySettings({ musicVolume: volume });
      },
      getCurrentTrackId: () => {
        return musicCtrl?.getSnapshot().trackId ?? null;
      },
      isPlaying: () => {
        return musicCtrl?.getSnapshot().isPlaying ?? false;
      },
      next: () => {
        void musicCtrl?.next(true);
      },
      previous: () => {
        void musicCtrl?.previous(true);
      },
      seek: (sec: number) => {
        void musicCtrl?.seek(sec);
      },
      setShuffle: (enabled: boolean) => {
        musicCtrl?.setShuffle(enabled);
      },
      setRepeatMode: (mode: 'all' | 'one' | 'off') => {
        musicCtrl?.setRepeatMode(mode);
      },
      setAdaptiveEnabled: (enabled: boolean) => {
        musicCtrl?.setAdaptiveEnabled(enabled);
      },
      getSnapshot: (): MusicPlaybackSnapshot => {
        return (
          musicCtrl?.getSnapshot() ?? {
            trackId: 'title_theme',
            trackTitle: 'VANGUARD: Zero Hour',
            trackMoodLabel: 'Recon & Stalking',
            trackMood: 'recon',
            isPlaying: false,
            isPausedByLifecycle: false,
            isLoading: false,
            currentTimeSec: 0,
            durationSec: 180,
            shuffle: false,
            repeatMode: 'all',
            adaptiveEnabled: true,
            userTrackLocked: false,
            tracks: MUSIC_TRACK_CATALOG,
          }
        );
      },
      subscribe: (listener: (snap: MusicPlaybackSnapshot) => void) => {
        return musicCtrl?.subscribe(listener) ?? (() => {});
      },
    };
  }

  public get underlyingAudio(): AudioManager {
    return this.audio;
  }
}
