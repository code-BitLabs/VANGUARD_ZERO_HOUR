import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import type {
  CombatDebugSnapshot,
  DamageTelemetryRecord,
  FatalDamageAttribution,
} from '@/src/core/contracts/telemetry';
import type { PlaytestExperienceReport } from '@/src/core/contracts/playtest';
import { AssetLoadProgress } from '@/src/schemas/asset.schema';
import { DamageArc, HitFeedback, HitKind, HudSnapshot, KillFeedItem } from '@/src/schemas/events.schema';
import {
  CampaignEventDraft,
  CampaignRebaseDiff,
} from '@/src/campaign/CampaignEventLedger';
import { DeploymentMode, ReplayMode } from '@/src/schemas/campaign.schema';
import type { EngineDiagnosticsSnapshot } from '@/src/core/contracts/engineDiagnostics';
import { MissionResultPayload, SquadOperatorMissionReport } from './progressionStore';

export interface DebriefSummary extends MissionResultPayload {
  accuracyPct: number;
  shotsFired?: number;
  shotsHit?: number;
  headshotPct?: number;
  deathsCount?: number;
  damageReceived?: number;
  survivalTimeSec?: number;
  fatalSource?: FatalDamageAttribution | null;
  lastHits?: DamageTelemetryRecord[];
  newAchievements: string[];
  newChallenges?: string[];
  challengeXpBonus?: number;
  challengeReqBonus?: number;
  modifierReqBonus?: number;
  masteryTierUps?: Array<{ weaponId: string; tier: string }>;
  canRestartCheckpoint?: boolean;
  checkpointDeathsCount?: number;
  playtestReport?: PlaytestExperienceReport;
  replayMode?: ReplayMode;
  deploymentMode?: DeploymentMode;
  committedCampaignEvents?: number;
  stagedRebaseDiff?: CampaignRebaseDiff | null;
  pendingRebaseDrafts?: CampaignEventDraft[];
  squadReports?: SquadOperatorMissionReport[];
  recoveredOperatorCallsigns?: string[];
  hqRecoveryProgressedCount?: number;
}

export interface DownedState {
  active: boolean;
  remainingSec: number;
  fatalSource: FatalDamageAttribution | null;
  lastHits: DamageTelemetryRecord[];
  canRestartCheckpoint: boolean;
  canUseSoloTraumaRevive?: boolean;
}

/** One live floating damage readout, already projected to normalised viewport coordinates. */
export interface DamageNumber {
  id: number;
  xPct: number;
  yPct: number;
  damage: number;
  isHeadshot: boolean;
}

/** Hard DOM bound: a long burst cannot grow the damage-number layer without limit. */
export const MAX_LIVE_DAMAGE_NUMBERS = 12;

export interface GameSessionState {
  hud: HudSnapshot;
  killFeed: KillFeedItem[];
  hitFeedback: HitFeedback | null;
  damageArcs: DamageArc[];
  damageNumbers: DamageNumber[];
  loadProgress: AssetLoadProgress;
  debrief: DebriefSummary | null;
  downedState: DownedState | null;
  diagnostics: EngineDiagnosticsSnapshot;
  combatDebug: CombatDebugSnapshot | null;
  updateHudSnapshot: (snapshot: HudSnapshot) => void;
  pushKillFeed: (item: KillFeedItem) => void;
  triggerHit: (isHeadshot: boolean, isKill: boolean, damage: number, hitKind?: HitKind) => void;
  pushDamageArc: (angleRad: number, intensity: number) => void;
  decayDamageArcs: () => void;
  pushDamageNumber: (entry: Omit<DamageNumber, 'id'>) => void;
  removeDamageNumber: (id: number) => void;
  setLoadProgress: (progress: AssetLoadProgress) => void;
  setDebrief: (debrief: DebriefSummary | null) => void;
  setDownedState: (downedState: DownedState | null) => void;
  updateDiagnostics: (diag: EngineDiagnosticsSnapshot) => void;
  updateCombatDebug: (snapshot: CombatDebugSnapshot | null) => void;
  resetSession: () => void;
}

const DEFAULT_HUD: HudSnapshot = {
  health: 100,
  maxHealth: 100,
  armor: 100,
  maxArmor: 100,
  weaponId: 'assault_rifle',
  weaponName: 'M416-V Tactical Carbine',
  fireMode: 'auto',
  ammoInMag: 30,
  magSize: 30,
  reserveAmmo: 180,
  grenades: 3,
  rpgAvailable: true,
  rpgAmmoInMag: 1,
  rpgReserveAmmo: 6,
  rpgEquipped: false,
  isReloading: false,
  reloadProgress: 0,
  isAds: false,
  isScoped: false,
  isSprinting: false,
  isCrouching: false,
  isSliding: false,
  canVault: false,
  isVaulting: false,
  crosshairSpread: 0.02,
  playerX: 0,
  playerZ: 0,
  playerYaw: 0,
  inVehicle: false,
  vehicleName: '',
  vehicleHealth: 100,
  vehicleMaxHealth: 100,
  vehicleTurretAmmo: 0,
  vehicleMaxTurretAmmo: 0,
  vehicleSpeedKmh: 0,
  vehicleGear: 'NEUTRAL_HOLD',
  vehicleSteerDeg: 0,
  vehicleHandbrake: false,
  vehicleCameraMode: 'chase',
  interactPrompt: null,
  activeActionDirective: null,
  activeStageIndex: 1,
  totalStages: 1,
  activeStageTitle: 'STAGE 1 — PRIMARY OPERATION',
  extractionStatus: 'not_applicable',
  extractionBlockReason: null,
  activeTacticalHint: null,
  waveStatusText: null,
  subtitleText: null,
  missionAlert: null,
  elapsedSec: 0,
  score: 0,
  kills: 0,
  headshots: 0,
  shotsFired: 0,
  shotsHit: 0,
  lockOn: { status: 'none', progress: 0, targetLabel: '' },
  objectives: [],
  blips: [],
  activeBossLabel: null,
  activeBossHealthPct: 0,
  spawnProtectionSec: 0,
  isRegenerating: false,
  incomingThreatWarning: null,
  suppressionLevel: 0,
  squadOrderPing: null,
};

const DEFAULT_DIAG: EngineDiagnosticsSnapshot = {
  fps: 60,
  frameMs: 16.6,
  physicsMs: 0,
  aiMs: 0,
  gameplayMs: 0,
  renderSubmitMs: 0,
  drawCalls: 0,
  triangles: 0,
  activeGeometries: 0,
  activeTextures: 0,
  activeSharedRes: 0,
  activeMissionRes: 0,
  activePooledVfx: 0,
  activeAudioVoices: 0,
  activeEnemies: 0,
  renderScale: 1,
  governorTier: 'high',
  fps1PercentLow: 60,
  renderWidth: 1280,
  renderHeight: 720,
  pixelRatio: 1,
  memoryUsedMb: null,
};

let hitSeq = 0;
let arcSeq = 0;
let damageNumberSeq = 0;

export const gameSessionStore = createStore<GameSessionState>()(
  subscribeWithSelector((set) => ({
    hud: DEFAULT_HUD,
    killFeed: [],
    hitFeedback: null,
    damageArcs: [],
    damageNumbers: [],
    loadProgress: { loaded: 0, total: 1, currentAsset: 'Initializing', percent: 0, usedFallbackCount: 0 },
    debrief: null,
    downedState: null,
    diagnostics: DEFAULT_DIAG,
    combatDebug: null,
    updateHudSnapshot: (hud) => set({ hud }),
    pushKillFeed: (item) =>
      set((s) => ({
        killFeed: [item, ...s.killFeed].slice(0, 5),
      })),
    triggerHit: (isHeadshot, isKill, damage, hitKind) =>
      set({
        hitFeedback: {
          id: ++hitSeq,
          isHeadshot,
          isKill,
          damage,
          hitKind: hitKind ?? (isKill ? 'kill' : isHeadshot ? 'headshot' : 'flesh'),
        },
      }),
    pushDamageArc: (angleRad, intensity) =>
      set((s) => ({
        damageArcs: [...s.damageArcs.slice(-3), { id: ++arcSeq, angleRad, intensity }],
      })),
    decayDamageArcs: () =>
      set((s) => {
        if (s.damageArcs.length === 0) return s;
        const next = s.damageArcs
          .map((a) => ({ ...a, intensity: a.intensity - 0.08 }))
          .filter((a) => a.intensity > 0.05);
        return { damageArcs: next };
      }),
    pushDamageNumber: (entry) =>
      set((s) => ({
        damageNumbers: [...s.damageNumbers, { id: ++damageNumberSeq, ...entry }].slice(
          -MAX_LIVE_DAMAGE_NUMBERS
        ),
      })),
    removeDamageNumber: (id) =>
      set((s) => ({ damageNumbers: s.damageNumbers.filter((n) => n.id !== id) })),
    setLoadProgress: (loadProgress) => set({ loadProgress }),
    setDebrief: (debrief) => set({ debrief }),
    setDownedState: (downedState) => set({ downedState }),
    updateDiagnostics: (diagnostics) => set({ diagnostics }),
    updateCombatDebug: (combatDebug) => set({ combatDebug }),
    resetSession: () =>
      set({
        hud: DEFAULT_HUD,
        killFeed: [],
        hitFeedback: null,
        damageArcs: [],
        damageNumbers: [],
        debrief: null,
        downedState: null,
        combatDebug: null,
      }),
  }))
);

export function useGameSessionStore<T>(selector: (state: GameSessionState) => T): T {
  return useStore(gameSessionStore, selector);
}

