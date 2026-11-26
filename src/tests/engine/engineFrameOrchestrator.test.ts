import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HudSnapshotPublisher } from '@/src/engine/adapters/HudSnapshotPublisher';
import { EngineFrameOrchestrator } from '@/src/engine/frame/EngineFrameOrchestrator';
import { gameSessionStore } from '@/src/stores/gameSessionStore';

function makeOrchestrator(overrides: Record<string, unknown> = {}) {
  const cueBuffer = {
    drainUi: (cb: (cue: Record<string, unknown>) => void) => {
      cueBuffer.cues.forEach(cb);
    },
    cues: [] as Array<Record<string, unknown>>,
  };
  const player = {
    alive: true,
    position: new THREE.Vector3(0, 0, 0),
    suppressionLevel: 0,
    touchAimFrictionScale: 1,
    setMotionSettings: vi.fn(),
    setPreferences: vi.fn(),
    syncCamera: vi.fn(),
  };
  const weapons = {
    getActiveState: () => ({ config: { shortName: 'RIFLE', adsFov: 60 } }),
    isAds: false,
    setMotionSettings: vi.fn(),
    setPreferences: vi.fn(),
    getCarriedMissionSlots: () => [],
  };
  const missionDirector = {
    showAlert: vi.fn(),
    showSubtitle: vi.fn(),
    onExtractionReached: vi.fn(),
    isMissionEnded: vi.fn(() => false),
    getOutcome: vi.fn(() => null as { finished: true; victory: boolean } | null),
    subtitleText: null,
    alertText: null,
  };

  const f: Record<string, unknown> = {
    audioTick: vi.fn(),
    duckMusic: vi.fn(),
    hudPublish: vi.fn(),
    queueHitFeedback: vi.fn(),
    queueDamageArc: vi.fn(),
    queueDamageNumber: vi.fn(),
    flushHitFeedback: vi.fn(),
    tickDamageArcDecay: vi.fn(),
    stepAndPublish: vi.fn(),
    recordExtractionAttempt: vi.fn(),
    completeMission: vi.fn(),
    recordFrameAndAdapt: vi.fn(),
    monitorTick: vi.fn(),
    recordPhase: vi.fn(),
    renderFrame: vi.fn(),
    updateVisibility: vi.fn(),
    setSuppressionVignette: vi.fn(),
    pushKillFeed: vi.fn(),
  };

  const deps: Record<string, unknown> = {
    systems: {
      player,
      weapons,
      enemies: { getActiveCount: () => 0 },
      vehicles: { getPlayerVehicle: () => null },
      airCombat: {},
      explosives: {},
      destruction: {},
      projectiles: { getActiveCount: () => 0 },
      sustainment: { getPromptForContext: () => null },
      friendlySquad: { getActiveOrderPingTarget: () => null },
      telemetry: { getElapsedSec: () => 0 },
      clock: { elapsedSec: 0 },
      cargoLifts: {},
      collisionWorld: { broadphase: {} },
      cameraPose: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 75 },
      prevCameraPose: { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 75 },
    },
    world: {
      cueBuffer,
      setDamageNumbersEnabled: vi.fn(),
      stepFixedTick: vi.fn(),
      activeMissionConfig: null,
      missionDirector: null,
    },
    renderer: {
      camera: new THREE.PerspectiveCamera(),
      isContextLost: () => false,
      renderFrame: f.renderFrame,
      setSuppressionVignette: f.setSuppressionVignette,
    },
    resources: {},
    audio: {
      tick: f.audioTick,
      duckMusicForDialogue: f.duckMusic,
      updateListener: vi.fn(),
      getActiveVoiceCount: () => 0,
    },
    input: { endFrame: vi.fn() },
    vfx: { update: vi.fn(), getActiveCount: () => 0 },
    battlefieldVfx: { update: vi.fn() },
    surfaceDecals: { update: vi.fn() },
    chunkManager: { updateVisibility: f.updateVisibility },
    governor: { getProfile: () => ({ shadowDistance: 10, drawDistance: 20 }) },
    monitor: { recordPhase: f.recordPhase, tick: f.monitorTick },
    hudPublisher: {
      publish: f.hudPublish,
      queueHitFeedback: f.queueHitFeedback,
      queueDamageArc: f.queueDamageArc,
      queueDamageNumber: f.queueDamageNumber,
      flushHitFeedback: f.flushHitFeedback,
      tickDamageArcDecay: f.tickDamageArcDecay,
    },
    perfProbe: { record: vi.fn() },
    downedCoordinator: { step: () => 'alive' },
    playtestTracker: { recordExtractionAttempt: f.recordExtractionAttempt },
    squadDialogue: { getActiveTransmission: () => null },
    encounterDirector: { getPhase: () => 'infiltrate', getOptionalObjectivesCompletedCount: () => 0 },
    soloDirector: { getTraumaKitStatus: () => undefined },
    debugRenderer: {},
    getGraphicsCoordinator: () => ({ recordFrameAndAdapt: f.recordFrameAndAdapt }),
    getScreen: () => 'playing',
    getSettings: () => ({
      graphics: { fov: 75 },
      gameplay: { cameraShakeIntensity: 1 },
      accessibility: { reducedMotion: false, screenShakeReduction: false },
      input: { mobileAimAssist: true },
      developer: {},
    }),
    getMissionDirector: () => missionDirector,
    getActiveMission: () => ({ id: 1 }),
    getActiveModifiers: () => [],
    getDeploymentMode: () => 'fireteam',
    getLights: () => null,
    getWorldData: () => null,
    getMissionEnhancement: () => null,
    sampleInput: vi.fn(),
    getActiveScope: () => ({}),
    getWorkerBridge: () => ({ flushCollisionRegionUpdates: vi.fn() }),
    pushKillFeed: f.pushKillFeed,
    buildSustainmentContext: () => ({}) as never,
    isPlayerNearSupplySwapStation: () => false,
    getMotionScaleSettings: () => ({
      cameraShakeIntensity: 1,
      reducedMotion: false,
      screenShakeReduction: false,
    }),
    getGameplayPreferences: () => ({
      holdToAds: true,
      holdToSprint: false,
      holdToCrouch: false,
      autoReloadOnEmpty: true,
      autoSwitchOnEmpty: false,
      showDamageNumbers: false,
    }),
    getLatestSquadHudSummary: () => undefined,
    getTouchAimFrictionScale: () => 1,
    completeMission: f.completeMission,
    getTelemetryPublisher: () => ({ stepAndPublish: f.stepAndPublish }),
    ...overrides,
  };

  const orchestrator = new EngineFrameOrchestrator(deps as never);
  return {
    orchestrator,
    f: f as Record<string, ReturnType<typeof vi.fn>>,
    deps,
    cueBuffer,
    missionDirector,
    player,
    weapons,
  };
}

describe('EngineFrameOrchestrator', () => {
  it('ticks audio even when not playing, then stops before simulation', () => {
    const { orchestrator, f } = makeOrchestrator({ getScreen: () => 'paused' });
    orchestrator.fixedStep(1 / 60);
    expect(f.audioTick).toHaveBeenCalledTimes(1);
    expect(f.stepAndPublish).not.toHaveBeenCalled();
  });

  it('does not run the fixed step without an active mission', () => {
    const { orchestrator, f } = makeOrchestrator({ getActiveMission: () => null });
    orchestrator.fixedStep(1 / 60);
    expect(f.stepAndPublish).not.toHaveBeenCalled();
  });

  it('pushes the gameplay preferences to weapons and player on every fixed step', () => {
    const preferences = {
      holdToAds: false,
      holdToSprint: true,
      holdToCrouch: true,
      autoReloadOnEmpty: false,
      autoSwitchOnEmpty: true,
      showDamageNumbers: true,
    };
    const { orchestrator, player, weapons } = makeOrchestrator({
      getGameplayPreferences: () => preferences,
    });

    orchestrator.fixedStep(1 / 60);

    expect(weapons.setPreferences).toHaveBeenCalledWith(preferences);
    expect(player.setPreferences).toHaveBeenCalledWith(preferences);
  });

  it('drains hit-feedback and kill-feed cues into their owners', () => {
    const deps = makeOrchestrator();
    deps.cueBuffer.cues.push(
      { kind: 'hit_feedback', isHeadshot: true, isKill: false, damage: 30, hitKind: 'flesh' },
      { kind: 'kill_feed', killFeedItem: { id: 'kf_1' } }
    );

    deps.orchestrator.fixedStep(1 / 60);

    expect(deps.f.queueHitFeedback).toHaveBeenCalledWith(true, false, 30, 'flesh');
    expect(deps.f.pushKillFeed).toHaveBeenCalledWith({ id: 'kf_1' });
    expect(deps.f.flushHitFeedback).toHaveBeenCalledTimes(1);
  });

  it('routes a drained damage-arc cue to the HUD publisher', () => {
    const deps = makeOrchestrator();
    deps.cueBuffer.cues.push({ kind: 'damage_arc', angleRad: Math.PI / 2, intensity: 0.8 });

    deps.orchestrator.fixedStep(1 / 60);

    expect(deps.f.queueDamageArc).toHaveBeenCalledWith(Math.PI / 2, 0.8);
  });

  it('routes a drained damage-number cue through the publisher with the render camera', () => {
    const deps = makeOrchestrator();
    deps.cueBuffer.cues.push({
      kind: 'damage_number',
      wx: 1,
      wy: 2,
      wz: -6,
      damage: 31,
      isHeadshot: true,
    });

    deps.orchestrator.fixedStep(1 / 60);

    expect(deps.f.queueDamageNumber).toHaveBeenCalledTimes(1);
    const args = deps.f.queueDamageNumber.mock.calls[0];
    expect(args.slice(0, 5)).toEqual([1, 2, -6, 31, true]);
    expect(args[5]).toBeInstanceOf(THREE.PerspectiveCamera);
  });

  it('surfaces a drained damage-arc cue in the session store', () => {
    const deps = makeOrchestrator({ hudPublisher: new HudSnapshotPublisher() });
    deps.cueBuffer.cues.push({ kind: 'damage_arc', angleRad: -Math.PI / 2, intensity: 0.6 });

    deps.orchestrator.fixedStep(1 / 60);

    const arcs = gameSessionStore.getState().damageArcs;
    expect(arcs).toHaveLength(1);
    expect(arcs[0].angleRad).toBeCloseTo(-Math.PI / 2, 5);
    expect(arcs[0].intensity).toBeCloseTo(0.6, 5);
  });

  it('locks the extraction attempt to a single report per approach', () => {
    const { orchestrator, f } = makeOrchestrator({
      getActiveMission: () => ({ id: 5, extractionPoint: { x: 0, y: 0, z: 0 } }),
    });

    orchestrator.fixedStep(1 / 60);
    orchestrator.fixedStep(1 / 60);
    expect(f.recordExtractionAttempt).toHaveBeenCalledTimes(1);

    orchestrator.reset();
    orchestrator.fixedStep(1 / 60);
    expect(f.recordExtractionAttempt).toHaveBeenCalledTimes(2);
  });

  it('writes the simulation pose into the render camera and never double-syncs the player rig', () => {
    const { orchestrator, deps } = makeOrchestrator();
    deps.getScreen = () => 'playing';
    deps.getActiveMission = () => ({ id: 1 });
    (deps.renderer as { camera: THREE.PerspectiveCamera }).camera.position.set(0, 1.6, 0);

    const systems = deps.systems as {
      prevCameraPose: { position: THREE.Vector3 };
      cameraPose: { position: THREE.Vector3; fov: number };
      player: { syncCamera: ReturnType<typeof vi.fn> };
    };
    systems.prevCameraPose.position.set(0, 1.6, 0);
    systems.cameraPose.position.set(12, 3, -8);
    systems.cameraPose.fov = 90;

    orchestrator.render(1 / 60, 1);

    expect((deps.renderer as { camera: THREE.PerspectiveCamera }).camera.position.x).toBeCloseTo(
      12,
      3
    );
    expect((deps.renderer as { camera: THREE.PerspectiveCamera }).camera.fov).toBeCloseTo(90, 3);
    expect(systems.player.syncCamera).not.toHaveBeenCalled();
  });

  it('leaves the render camera to the downed coordinator while the player is not alive', () => {
    const { orchestrator, deps } = makeOrchestrator();
    const systems = deps.systems as {
      player: { alive: boolean };
      prevCameraPose: { position: THREE.Vector3 };
      cameraPose: { position: THREE.Vector3 };
    };
    systems.player.alive = false;
    systems.prevCameraPose.position.set(12, 3, -8);
    systems.cameraPose.position.set(12, 3, -8);

    // What PlayerDownedCoordinator.step wrote from `fixedStep`: the sinking, rolling death camera.
    const camera = (deps.renderer as { camera: THREE.PerspectiveCamera }).camera;
    camera.position.set(0, 1.2, 0);
    camera.rotation.z = 0.2;

    orchestrator.render(1 / 60, 1);

    expect(camera.position.x).toBeCloseTo(0, 5);
    expect(camera.position.y).toBeCloseTo(1.2, 5);
    expect(camera.position.z).toBeCloseTo(0, 5);
    expect(camera.rotation.z).toBeCloseTo(0.2, 5);
  });

  it('skips rendering when the context is lost or the screen is not playing', () => {
    const lost = makeOrchestrator({
      renderer: {
        camera: new THREE.PerspectiveCamera(),
        isContextLost: () => true,
        renderFrame: vi.fn(),
        setSuppressionVignette: vi.fn(),
      },
    });
    lost.orchestrator.render(1 / 60, 1);
    expect(lost.f.renderFrame).not.toHaveBeenCalled();

    const paused = makeOrchestrator({ getScreen: () => 'paused' });
    paused.orchestrator.render(1 / 60, 1);
    expect(paused.f.renderFrame).not.toHaveBeenCalled();
  });

  it('clamps the measured frame delta before adapting graphics', () => {
    const { orchestrator, f } = makeOrchestrator();
    orchestrator.onFrameMeasured(9, 10);
    const tickArgs = f.monitorTick.mock.calls[0];
    expect(tickArgs[0]).toBe(0.05);

    orchestrator.onFrameMeasured(9, 0);
    expect(f.monitorTick.mock.calls[1][0]).toBe(0.001);
  });

  it('publishes solo HUD without squad summary or order target', () => {
    const { orchestrator, f } = makeOrchestrator({ getDeploymentMode: () => 'solo' });
    orchestrator.publishHudSnapshot();
    const snapshot = f.hudPublish.mock.calls[0][0];
    expect(snapshot.deploymentMode).toBe('solo');
    expect(snapshot.squadSummary).toBeUndefined();
    expect(snapshot.squadOrderTarget).toBeNull();
  });

  it('completes once with the latched victory outcome', () => {
    const { orchestrator, f, missionDirector } = makeOrchestrator();
    missionDirector.isMissionEnded.mockReturnValue(true);
    missionDirector.getOutcome.mockReturnValue({ finished: true, victory: true });

    orchestrator.fixedStep(1 / 60);
    orchestrator.fixedStep(1 / 60);

    expect(f.completeMission).toHaveBeenCalledTimes(1);
    expect(f.completeMission).toHaveBeenCalledWith(true);
  });

  it('completes with defeat when defeat was latched', () => {
    const { orchestrator, f, missionDirector } = makeOrchestrator();
    missionDirector.isMissionEnded.mockReturnValue(true);
    missionDirector.getOutcome.mockReturnValue({ finished: true, victory: false });

    orchestrator.fixedStep(1 / 60);

    expect(f.completeMission).toHaveBeenCalledWith(false);
  });

  it('allows a new mission to complete after reset', () => {
    const { orchestrator, f, missionDirector } = makeOrchestrator();
    missionDirector.isMissionEnded.mockReturnValue(true);
    missionDirector.getOutcome.mockReturnValue({ finished: true, victory: true });

    orchestrator.fixedStep(1 / 60);
    orchestrator.reset();
    orchestrator.fixedStep(1 / 60);

    expect(f.completeMission).toHaveBeenCalledTimes(2);
  });
});
