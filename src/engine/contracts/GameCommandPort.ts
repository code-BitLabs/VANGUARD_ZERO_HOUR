import type { Difficulty } from '@/src/schemas/common.schema';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import type { WeaponId } from '@/src/schemas/weapon.schema';
import type { MusicPlaybackSnapshot } from '@/src/audio/MusicPlayerController';
import type { SquadCommandSource, SquadOrderType } from '@/src/gameplay/squad/SquadIntentRouter';
import type { DirectorTelemetrySnapshot } from '@/src/rendering/RenderingQualityDirector';
import type { GpuCapabilityReport } from '@/src/rendering/GpuCapabilityDetector';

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
  restartCheckpoint(): void | Promise<void>;
  pause(): void;
  resume(): void;
  pauseMission(): void;
  resumeMission(): void;
  isPaused(): boolean;
  abortToMenu(targetScreen?: 'title' | 'campaign'): void;
  cancelLoad(): void;
  resize(): void;
  playUiSound(): void;
  requestPointerLock(): void;
  isPointerLockBlocked(): boolean;
  clearAllInputs(): void;
  selectWeapon(weaponId: WeaponId): void;
  swapFieldWeapon(slotIdx: number, weaponId: WeaponId): { ok: boolean; message: string } | boolean;
  requestReload(): void;
  setAds(active: boolean): void;
  fireOnce(): void;
  commandSquadFollow(): void;
  commandSquadHold(): void;
  commandSquadAttack(): void;
  commandSquadRegroup(): void;
  issueSquadCommand?(order: SquadOrderType, source: SquadCommandSource, operatorId?: string | null): boolean;
  triggerSoloSelfRecovery?(): boolean;
  getQualityTelemetry?(): DirectorTelemetrySnapshot | null;
  getGpuCapabilityReport?(): GpuCapabilityReport | null;
  reapplyAutoGraphics?(): void;
  recordBenchmarkSnapshot?(): void;
  readonly music: MusicCommandPort;
}
