import { DeploymentMode } from '@/src/schemas/campaign.schema';
import { MissionConfig } from '@/src/schemas/mission.schema';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { CombatTelemetryRecorder } from '@/src/gameplay/combat/CombatTelemetryRecorder';
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { MissionAttemptContext, MissionCheckpointSnapshot } from '@/src/gameplay/missions/MissionCheckpoint';
import { EncounterDirector } from '@/src/gameplay/missions/EncounterDirector';
import { FriendlySquadManager } from '@/src/gameplay/squad/FriendlySquadManager';
import { CombinedModifierEffects, ReplayModifierId } from '@/src/data/challenges';
import { PlaytestExperienceTracker, diagnosePlaytestFriction } from '@/src/gameplay/diagnostics/PlaytestTelemetrySummary';
import { AudioManager } from '@/src/audio/AudioManager';
import { GameLoop } from '@/src/engine/GameLoop';
import { InputManager } from '@/src/engine/input/InputManager';
import { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import { CombatEngagementCoordinator } from '@/src/gameplay/combat/CombatEngagementCoordinator';
import { hardwareReadinessHarness } from '@/src/gameplay/diagnostics/HardwareReadinessHarness';
import { buildMissionCampaignEventDrafts } from '@/src/campaign/MissionOutcomeBuilder';
import { missionSelectionStore } from '@/src/stores/missionSelectionStore';
import { progressionStore } from '@/src/stores/progressionStore';
import type { MissionResultPayload } from '@/src/schemas/campaign.schema';
import { gameSessionStore } from '@/src/stores/gameSessionStore';
import { uiStore } from '@/src/stores/uiStore';
import { MissionGrade } from '@/src/schemas/common.schema';
import { CampaignRebaseDiff } from '@/src/campaign/CampaignEventLedger';

export interface DebriefCoordinatorDeps {
  getActiveMission: () => MissionConfig | null;
  getMissionDirector: () => MissionDirector | null;
  getAttemptContext: () => MissionAttemptContext | null;
  getDeploymentMode: () => DeploymentMode;
  getActiveOperationRunId: () => string | null;
  getWeaponKillsMap: () => Record<string, number>;
  getActiveModifiers: () => readonly ReplayModifierId[];
  getActiveModifierEffects: () => CombinedModifierEffects;
  getActiveCheckpointSnapshot: () => MissionCheckpointSnapshot | null;
  setDownedActive: (active: boolean) => void;
  setDownedTimerSec: (sec: number) => void;
  setPendingDefeatPayload: (payload: MissionResultPayload | null) => void;
  telemetry: CombatTelemetryRecorder;
  weapons: WeaponSystem;
  encounterDirector: EncounterDirector;
  friendlySquad: FriendlySquadManager;
  playtestTracker: PlaytestExperienceTracker;
  audio: AudioManager;
  loop: GameLoop;
  input: InputManager;
  hudPublisher: HudSnapshotPublisher;
  coordinator: CombatEngagementCoordinator;
  onMissionEndedLifecycle: () => void;
}

export class GameEngineDebriefCoordinator {
  /** The debrief is a terminal side effect: one per mission, however many callers race to end it. */
  private completionDispatched = false;

  constructor(private readonly deps: DebriefCoordinatorDeps) {}

  /** Re-arms completion for the next mission. Called from the mission-load path. */
  public resetCompletionState(): void {
    this.completionDispatched = false;
  }

  public completeMission(victory: boolean): void {
    const activeMission = this.deps.getActiveMission();
    const missionDirector = this.deps.getMissionDirector();
    if (!activeMission || !missionDirector) return;
    if (this.completionDispatched) return;
    this.completionDispatched = true;

    this.deps.setDownedActive(false);
    this.deps.setDownedTimerSec(0);
    this.deps.hudPublisher.publishDownedState(null, 0, true);
    this.deps.input.exitPointerLock();
    this.deps.input.clearAllInputs();
    this.deps.loop.setPaused(true);
    this.deps.loop.stop();

    const attemptContext = this.deps.getAttemptContext();
    const checkpointDeaths = attemptContext?.checkpointDeathsCount ?? 0;
    const totalDeaths = checkpointDeaths + (victory ? 0 : 1);
    const summary = missionDirector.buildSummary(victory, {
      shotsFired: this.deps.weapons.shotsFired,
      shotsHit: this.deps.weapons.shotsHit,
      deathsCount: totalDeaths,
      damageReceived: this.deps.telemetry.getTotalDamageReceived(),
      survivalTimeSec: this.deps.telemetry.getElapsedSec(),
    });
    const difficulty = missionSelectionStore.getState().difficulty;
    const replayMode = missionSelectionStore.getState().replayMode;
    const optionalCompleted = this.deps.encounterDirector.getOptionalObjectivesCompletedCount();
    const squadReports =
      this.deps.getDeploymentMode() === 'solo' ? [] : this.deps.friendlySquad.buildMissionReports();
    const campaignEventDrafts = buildMissionCampaignEventDrafts({
      missionId: activeMission.id,
      victory: summary.victory,
      optionalObjectivesCompleted: optionalCompleted,
      completedOptionalIds: this.deps.encounterDirector.getCompletedOptionalObjectiveIds(),
      allSearchlightsDisabled: this.deps.encounterDirector.areAllSearchlightsDisabled(),
      squadReports,
    });
    const resultPayload: MissionResultPayload = {
      missionId: activeMission.id,
      difficulty,
      victory: summary.victory,
      score: summary.score,
      grade: summary.grade as MissionGrade,
      xpEarned: summary.xpEarned,
      requisitionEarned: summary.requisitionEarned,
      kills: summary.kills,
      headshots: summary.headshots,
      airKills: summary.airKills,
      durationSec: summary.durationSec,
      accuracyPct: summary.accuracyPct,
      deathsCount: totalDeaths,
      optionalObjectivesCompleted: optionalCompleted,
      killsByWeapon: { ...this.deps.getWeaponKillsMap() },
      activeModifiers: [...this.deps.getActiveModifiers()],
      replayMode,
      deploymentMode: this.deps.getDeploymentMode(),
      operationRunId: this.deps.getActiveOperationRunId() ?? undefined,
      campaignEventDrafts,
      squadReports,
    };

    let newAchievements: string[] = [];
    let newChallenges: string[] = [];
    let challengeXpBonus = 0;
    let challengeReqBonus = 0;
    let modifierReqBonus = 0;
    let masteryTierUps: Array<{ weaponId: string; tier: string }> = [];
    let committedCampaignEvents = 0;
    let stagedRebaseDiff: CampaignRebaseDiff | null = null;
    let pendingRebaseDrafts: typeof campaignEventDrafts = [];
    let recoveredOperatorCallsigns: string[] = [];
    let hqRecoveryProgressedCount = 0;

    if (victory) {
      this.deps.setPendingDefeatPayload(null);
      const outcome = progressionStore.getState().recordMissionResult(resultPayload);
      newAchievements = outcome.newAchievements;
      newChallenges = outcome.newChallenges;
      challengeXpBonus = outcome.challengeXpBonus;
      challengeReqBonus = outcome.challengeReqBonus;
      modifierReqBonus = outcome.modifierReqBonus;
      masteryTierUps = outcome.masteryTierUps;
      committedCampaignEvents = outcome.committedCampaignEvents;
      stagedRebaseDiff = outcome.stagedRebaseDiff;
      pendingRebaseDrafts = outcome.pendingRebaseDrafts;
      recoveredOperatorCallsigns = outcome.recoveredOperatorCallsigns;
      hqRecoveryProgressedCount = outcome.hqRecoveryProgressedCount;
      this.deps.audio.applyAdaptiveMusicMood('tactical_atmosphere', true);
    } else {
      this.deps.setPendingDefeatPayload(resultPayload);
    }

    const telemetryMetrics = this.deps.telemetry.buildSnapshot(
      this.deps.coordinator.getSnapshot(),
      [],
      0
    ).metrics;
    const playtestReport = this.deps.playtestTracker.buildReport({
      missionId: activeMission.id,
      difficulty,
      activeModifiers: this.deps.getActiveModifiers(),
      outcome: victory ? 'victory' : 'defeat',
      grade: victory ? (summary.grade as MissionGrade) : 'F',
      durationSec: summary.durationSec,
      timeFirstDetectionSec: telemetryMetrics.timeFirstDetectionSec ?? null,
      timeFirstDamageSec: telemetryMetrics.timeFirstDamageSec ?? null,
      timeFirstKillSec: telemetryMetrics.timeFirstKillSec ?? null,
      kills: summary.kills,
      headshots: summary.headshots,
      playerAccuracyPct: summary.accuracyPct,
      deathsCount: totalDeaths,
      resupplyStationsUsed: telemetryMetrics.supplyCratesUsed ?? 0,
      healthPickupsCollected: telemetryMetrics.healthPickupsCollected ?? 0,
      optionalObjectivesCompleted: optionalCompleted,
      objectiveCompletedAtSec: telemetryMetrics.objectiveCompletedAtSec ?? {},
      killsByWeapon: { ...this.deps.getWeaponKillsMap() },
      damageByDomain: telemetryMetrics.damageByDomain,
    });
    const frictionFindings = diagnosePlaytestFriction(playtestReport);
    hardwareReadinessHarness.setLatestPlaytestReport(playtestReport, frictionFindings);

    gameSessionStore.getState().setDebrief({
      missionId: activeMission.id,
      difficulty,
      ...summary,
      optionalObjectivesCompleted: optionalCompleted,
      activeModifiers: [...this.deps.getActiveModifiers()],
      fatalSource: this.deps.telemetry.getFatalDamageAttribution(),
      lastHits: this.deps.telemetry.getLastFiveDamageEvents(),
      newAchievements,
      newChallenges,
      challengeXpBonus,
      challengeReqBonus,
      modifierReqBonus,
      masteryTierUps,
      canRestartCheckpoint:
        !victory &&
        !this.deps.getActiveModifierEffects().disableCheckpoints &&
        this.deps.getActiveCheckpointSnapshot() !== null,
      checkpointDeathsCount: checkpointDeaths,
      playtestReport,
      replayMode,
      deploymentMode: this.deps.getDeploymentMode(),
      committedCampaignEvents,
      stagedRebaseDiff,
      pendingRebaseDrafts,
      squadReports,
      recoveredOperatorCallsigns,
      hqRecoveryProgressedCount,
    });

    this.deps.onMissionEndedLifecycle();
    uiStore.getState().setScreen('debrief');
  }
}
