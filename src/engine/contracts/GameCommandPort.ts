import type { Difficulty } from '@/src/schemas/common.schema';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import type { WeaponId } from '@/src/schemas/weapon.schema';
import type { MusicPlaybackSnapshot } from '@/src/audio/MusicPlayerController';

export interface MusicCommandPort {
  playTrack(trackId: string, volume?: number, fadeSec?: number): void;
  pause(): void;
  resume(): void;
  stop(fadeSec?: number): void;
  setVolume(volume: number): void;
  getCurrentTrackId(): string | null;
  isPlaying(): boolean;
  next?(): void;
  previous?(): void;
  seek?(sec: number): void;
  setShuffle?(enabled: boolean): void;
  setRepeatMode?(mode: 'all' | 'one' | 'off'): void;
  setAdaptiveEnabled?(enabled: boolean): void;
  getSnapshot?(): MusicPlaybackSnapshot;
  subscribe?(listener: (snap: MusicPlaybackSnapshot) => void): () => void;
}

export interface GameCommandPort {
  startMission(
    missionId: number,
    difficulty: Difficulty,
    preferredWeapon?: WeaponId,
    deploymentMode?: DeploymentMode
  ): Promise<void>;
  restartMission(): Promise<void>;
  pause(): void;
  resume(): void;
  isPaused(): boolean;
  selectWeapon(weaponId: WeaponId): void;
  requestReload(): void;
  setAds(active: boolean): void;
  fireOnce(): void;
  commandSquadFollow(): void;
  commandSquadHold(): void;
  commandSquadAttack(): void;
  commandSquadRegroup(): void;
  recordBenchmarkSnapshot?(): void;
  readonly music: MusicCommandPort;
}
