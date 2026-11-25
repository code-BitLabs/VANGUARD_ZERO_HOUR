import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PresentationCueBuffer } from '@/src/gameplay/simulation/PresentationCueBuffer';
import { InputCommandLog, RecordedInputPort } from '@/src/gameplay/simulation/InputCommandLog';
import { ReplayRunner } from '@/src/gameplay/simulation/ReplayRunner';
import { SimulationSession } from '@/src/gameplay/simulation/SimulationSession';
import { CampaignProgressionService } from '@/src/campaign/CampaignProgressionService';
import { ArmoryService } from '@/src/campaign/ArmoryService';
import { LoadoutValidationService } from '@/src/campaign/LoadoutValidationService';
import { ProgressionSave } from '@/src/schemas/save.schema';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { HealthPickupManager } from '@/src/gameplay/interactables/HealthPickupManager';
import { TacticalGuidanceSystem } from '@/src/gameplay/interactables/TacticalGuidanceSystem';
import { CombatFeedbackDirector } from '@/src/gameplay/combat/CombatFeedbackDirector';
import { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { ScenePresentationAdapter } from '@/src/engine/adapters/ScenePresentationAdapter';
import { AudioPresentationAdapter } from '@/src/engine/adapters/AudioPresentationAdapter';
import { UiTelemetryAdapter } from '@/src/engine/adapters/UiTelemetryAdapter';
import { GameCommandPort } from '@/src/engine/contracts/GameCommandPort';
import { DEFAULT_PROGRESSION_SAVE } from '@/src/data/defaultProgressionSave';

describe('Batch 4: Headless SimulationSession, PresentationCueBuffer, Replay & Domain Services', () => {
  describe('PresentationCueBuffer', () => {
    it('buffers, coalesces and drains visual, audio, and UI cues with zero leaks', () => {
      const buffer = new PresentationCueBuffer();

      // Enqueue VFX cues
      buffer.pushVfx('muzzle_flash', 0, 1.5, 0, 0, 0, -1, 1.2);
      buffer.pushVfx('bullet_impact', 0, 1, -10, 0, 1, 0, 1.0, 'metal');

      // Enqueue Audio cues
      buffer.pushAudio2D('hit_marker', 5, 0.5, 0.02);
      buffer.pushAudioSpatial('headshot', 0, 1.5, -5, 9, 0.8);

      // Enqueue UI feed cues
      buffer.pushUiAlert('Primary Radar Destroyed', 3.0);
      buffer.pushUiKillFeed({
        id: 'kf_1',
        killer: 'Player',
        victim: 'Enemy Scout',
        weaponName: 'Assault Rifle',
        isHeadshot: true,
        timestamp: 1000,
      });

      expect(buffer.counts.vfx).toBe(2);
      expect(buffer.counts.audio).toBe(2);
      expect(buffer.counts.ui).toBe(2);

      // Drain cues
      const drainedVfx: any[] = [];
      const drainedAudio: any[] = [];
      const drainedUi: any[] = [];

      buffer.drainVfx((cue) => drainedVfx.push(cue));
      buffer.drainAudio((cue) => drainedAudio.push(cue));
      buffer.drainUi((cue) => drainedUi.push(cue));

      expect(drainedVfx.length).toBe(2);
      expect(drainedAudio.length).toBe(2);
      expect(drainedUi.length).toBe(2);

      // After drain, buffer must be completely empty
      expect(buffer.counts.vfx).toBe(0);
      expect(buffer.counts.audio).toBe(0);
      expect(buffer.counts.ui).toBe(0);
    });

    it('enforces ring buffer limits on excessive events without allocating unbounded arrays', () => {
      const buffer = new PresentationCueBuffer(128, 48, 32);

      // Push 200 VFX events (ring capacity is 128)
      for (let i = 0; i < 200; i++) {
        buffer.pushVfx('shell_eject', i, 0, 0);
      }

      // Max capacity is capped at 128
      expect(buffer.counts.vfx).toBe(128);

      let drainedCount = 0;
      buffer.drainVfx(() => drainedCount++);
      expect(drainedCount).toBe(128);
      expect(buffer.counts.vfx).toBe(0);
    });
  });

  describe('InputCommandLog & ReplayRunner', () => {
    it('records, compresses, serializes, and replays deterministic input frames', () => {
      const log = new InputCommandLog(12345, 'normal', 'solo');

      const mockInput: any = {
        isActionHeld: (act: string) => act === 'ads',
        getMoveAxes: () => ({ forward: 1, right: 0 }),
        consumeLookDelta: () => ({ yawDelta: 0.01, pitchDelta: 0 }),
        consumeQueuedWeaponSlot: () => null,
      };

      // Record 120 frames with alternating actions
      for (let tick = 0; tick < 120; tick++) {
        log.recordTick(tick, mockInput);
      }

      expect(log.getFrames().length).toBe(120);

      // Serialize and deserialize
      const serialized = log.serializeJson();
      expect(typeof serialized).toBe('string');

      const restored = InputCommandLog.deserializeJson(serialized);
      expect(restored.getFrames().length).toBe(120);

      // Test RecordedInputPort playback
      const playbackPort = new RecordedInputPort(restored.getFrames());
      expect(playbackPort.isActionHeld('ads')).toBe(true);
      expect(playbackPort.isActionHeld('fire')).toBe(false);

      // Advance to tick 25
      playbackPort.advanceToTick(25);
      expect(playbackPort.isActionHeld('ads')).toBe(true);
      expect(playbackPort.getMoveAxes().forward).toBe(1);
    });

    it('runs headless SimulationSession deterministically with ReplayRunner', () => {
      const session1 = new SimulationSession({
        missionId: 1,
        difficulty: 'normal',
        deploymentMode: 'solo',
        seed: 777,
      });

      const session2 = new SimulationSession({
        missionId: 1,
        difficulty: 'normal',
        deploymentMode: 'solo',
        seed: 777,
      });

      const log = new InputCommandLog(777, 'normal', 'solo');
      const mockInput: any = {
        isActionHeld: () => false,
        getMoveAxes: () => ({ forward: 1, right: 0 }),
        consumeLookDelta: () => ({ yawDelta: 0, pitchDelta: 0 }),
        consumeQueuedWeaponSlot: () => null,
      };

      for (let t = 0; t < 30; t++) {
        log.recordTick(t, mockInput);
      }

      const digest1 = ReplayRunner.runDeterministicReplay(session1, log, 30);
      const digest2 = ReplayRunner.runDeterministicReplay(session2, log, 30);

      expect(digest1.tickCount).toBe(30);
      expect(digest2.tickCount).toBe(30);
      expect(digest1.fnv1aChecksum).toBe(digest2.fnv1aChecksum);
      expect(digest1.playerFinalPos.x).toBeCloseTo(digest2.playerFinalPos.x, 3);
      expect(digest1.playerFinalHealth).toBe(digest2.playerFinalHealth);

      session1.dispose();
      session2.dispose();
    });
  });

  describe('Pure Domain Services Separation', () => {
    const baseSave: ProgressionSave = {
      ...DEFAULT_PROGRESSION_SAVE,
      requisitionPoints: 1000,
      xp: 500,
    };

    it('CampaignProgressionService computes mission results without touching React or Zustand stores', () => {
      const outcome = CampaignProgressionService.computeMissionResultOutcome(baseSave, {
        missionId: 1,
        difficulty: 'normal',
        victory: true,
        score: 12500,
        grade: 'S',
        kills: 22,
        headshots: 8,
        airKills: 0,
        durationSec: 185,
        requisitionEarned: 350,
        xpEarned: 600,
        killsByWeapon: { assault_rifle: 18, pistol: 4 },
        replayMode: 'canonical',
        accuracyPct: 78,
      });

      // 1000 base + 350 earned + 120 challenge bonus = 1470
      expect(outcome.nextSave.requisitionPoints).toBe(1470);
      expect(outcome.nextSave.xp).toBeGreaterThanOrEqual(1100);
      expect(outcome.nextSave.totalKills).toBe(22);
      expect(outcome.nextSave.totalHeadshots).toBe(8);
      expect(outcome.nextSave.missionRecords['1']?.completed).toBe(true);
      expect(outcome.nextSave.missionRecords['1']?.bestGrade).toBe('S');
      expect(outcome.outcome.newAchievements).toContain('first_blood');
      expect(outcome.outcome.newAchievements).toContain('sharpshooter');
      expect(outcome.outcome.newAchievements).toContain('s_rank_elite');
      expect(outcome.combatLog.victory).toBe(true);
      expect(outcome.combatLog.grade).toBe('S');
    });

    it('ArmoryService handles weapon upgrades, spending, and attachments purely', () => {
      // 1. Upgrade weapon stat
      const { nextSave: upgradedSave, ok: upgraded } = ArmoryService.upgradeWeaponStat(
        baseSave,
        'assault_rifle',
        'damage'
      );
      expect(upgraded).toBe(true);
      expect(upgradedSave.weaponUpgrades.assault_rifle?.damage).toBe(1);
      expect(upgradedSave.requisitionPoints).toBe(baseSave.requisitionPoints - 100);

      // 2. Spend requisition
      const { nextSave: spentSave, ok: spent } = ArmoryService.spendRequisitionFromSave(
        upgradedSave,
        200
      );
      expect(spent).toBe(true);
      expect(spentSave.requisitionPoints).toBe(upgradedSave.requisitionPoints - 200);

      // 3. Create named build
      const { nextSave: buildSave, build } = ArmoryService.createNamedWeaponBuild(
        spentSave,
        'assault_rifle',
        'CQB Setup',
        {
          optic: 'optic_holo',
          muzzle: 'muzzle_flash_hider',
          barrel: null,
          underbarrel: 'underbarrel_vertical_grip',
          magazine: null,
        }
      );
      expect(build.name).toBe('CQB Setup');
      expect(buildSave.savedWeaponBuilds?.length).toBe(1);

      // 4. Remove named build
      const { nextSave: removedBuildSave, ok: deleted } = ArmoryService.removeNamedWeaponBuild(
        buildSave,
        build.id
      );
      expect(deleted).toBe(true);
      expect(removedBuildSave.savedWeaponBuilds?.length).toBe(0);
    });

    it('LoadoutValidationService manages custom presets and customizations purely', () => {
      const { nextSave: presetSave, preset } = LoadoutValidationService.createCustomLoadoutPreset(
        baseSave,
        'Alpha Assault Kit',
        {
          ...baseSave.activeMissionLoadout,
          primaryWeapon: 'assault_rifle',
          secondaryWeapon: 'shotgun',
          heavyWeapon: 'rocket_launcher',
          squadIds: ['vanguard_2', 'bulwark_3'],
        }
      );

      expect(preset.name).toBe('Alpha Assault Kit');
      expect(presetSave.loadoutPresets.some((p) => p.id === preset.id)).toBe(true);
      expect(presetSave.activeMissionLoadout.primaryWeapon).toBe('assault_rifle');

      // Update operator customization on vanguard_2 (Vance)
      const customSave = LoadoutValidationService.updateOperatorCustomization(
        presetSave,
        'vanguard_2',
        { camoId: 'desert_sandstorm' }
      );
      const vance = customSave.squadRoster.find((o) => o.id === 'vanguard_2');
      expect(vance?.customization?.camoId).toBe('desert_sandstorm');
    });
  });

  describe('IResettable Lifecycle Verification', () => {
    it('ensures PlayerController, HealthPickupManager, TacticalGuidance, and CombatFeedback reset cleanly', () => {
      const rm = new ResourceManager();
      const audio = new AudioManager(rm, {});
      const collision = new CollisionWorld();

      // 1. PlayerController
      const player = new PlayerController(audio);
      player.spawn(10, 2, -15, Math.PI / 4, collision);
      expect(player.alive).toBe(true);
      expect(player.position.x).toBe(10);
      player.reset();
      expect(player.alive).toBe(true);

      // 2. HealthPickupManager
      const scene = new THREE.Scene();
      const vfx = { spawnImpactSparks: () => {}, playExplosion: () => {} } as any;
      const pickups = new HealthPickupManager(scene, rm, vfx, audio);
      pickups.spawnPickup(new THREE.Vector3(5, 0, 5), 'drop', 'mission:world');
      expect(pickups.getActiveCount()).toBe(1);
      pickups.reset();
      expect(pickups.getActiveCount()).toBe(0);

      // 3. TacticalGuidanceSystem
      const guidance = new TacticalGuidanceSystem();
      guidance.clearCooldowns();
      guidance.reset();

      // 4. CombatFeedbackDirector
      const feedback = new CombatFeedbackDirector(audio);
      feedback.queueImpactFeedback({
        damage: 45,
        hitKind: 'flesh',
        isHeadshot: false,
        isKill: false,
        armorBroken: false,
      });
      feedback.reset();
      expect(feedback.flushFrameFeedback()).toBeNull();

      // 5. VehicleManager
      const vehicles = new VehicleManager(scene, rm, vfx, audio);
      vehicles.reset();
      expect(vehicles.getVehicles().length).toBe(0);

      audio.dispose();
      collision.clear();
      rm.disposeAll();
    });
  });

  describe('Presentation Adapters & GameCommandPort', () => {
    it('ScenePresentationAdapter, AudioPresentationAdapter, and UiTelemetryAdapter fulfill lifecycle contracts', () => {
      const rm = new ResourceManager();
      const audio = new AudioManager(rm, {});
      const mockVfx: any = {
        playExplosion: () => {},
        spawnImpactSparks: () => {},
        spawnBarrelSmoke: () => {},
      };
      const battlefieldVfx: any = { update: () => {} };

      const cueBuffer = new PresentationCueBuffer();
      const sceneAdapter = new ScenePresentationAdapter(mockVfx, battlefieldVfx);
      const audioAdapter = new AudioPresentationAdapter(audio);
      const uiAdapter = new UiTelemetryAdapter();

      // Test cue processing
      cueBuffer.pushAudio2D('button_click', 1, 0.5);
      cueBuffer.pushUiAlert('Sector Cleared', 3.0);

      expect(cueBuffer.counts.audio).toBe(1);
      expect(cueBuffer.counts.ui).toBe(1);

      audioAdapter.drainPresentationAudio(cueBuffer);
      uiAdapter.drainPresentationUi(cueBuffer);

      expect(cueBuffer.counts.audio).toBe(0);
      expect(cueBuffer.counts.ui).toBe(0);

      const musicPort = audioAdapter.createMusicCommandPort();
      expect(typeof musicPort.playTrack).toBe('function');
      expect(typeof musicPort.pause).toBe('function');
      expect(typeof musicPort.resume).toBe('function');
      expect(typeof musicPort.stop).toBe('function');

      // Verify GameCommandPort interface typing
      const mockGamePort: Partial<GameCommandPort> = {
        startMission: async () => {},
        restartMission: async () => {},
        pause: () => {},
        resume: () => {},
        isPaused: () => false,
        music: musicPort,
      };
      expect(mockGamePort.music).toBeDefined();

      audio.dispose();
      rm.disposeAll();
    });
  });
});
