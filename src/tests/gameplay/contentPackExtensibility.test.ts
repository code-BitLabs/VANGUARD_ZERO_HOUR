import { describe, it, expect } from 'vitest';
import {
  createDefaultWeaponArchetypeRegistry,
} from '@/src/gameplay/registries/WeaponArchetypeRegistry';
import {
  createDefaultEnemyArchetypeRegistry,
} from '@/src/gameplay/registries/EnemyArchetypeRegistry';
import {
  createDefaultMissionPackRegistry,
} from '@/src/gameplay/registries/MissionPackRegistry';
import {
  TacticalGuidanceSystem,
  HintRule,
  TacticalEvaluationContext,
} from '@/src/gameplay/interactables/TacticalGuidanceSystem';
import type {
  WeaponArchetypeDefinition,
  EnemyArchetypeDefinition,
  MissionPackDefinition,
} from '@/src/schemas/contentRegistry.schema';

describe('Batch R4B: Open Content Registries & Extensibility Verification', () => {
  it('CONTENT-01: WeaponArchetypeRegistry seeds core weapons and accepts dynamic pack registration', () => {
    const registry = createDefaultWeaponArchetypeRegistry();
    expect(registry.has('assault_rifle')).toBe(true);
    expect(registry.has('sniper_rifle')).toBe(true);

    const customWeapon: WeaponArchetypeDefinition = {
      id: 'plasma_carbine',
      name: 'X-90 Heavy Plasma Carbine',
      shortName: 'X-90',
      category: 'rifle',
      slot: 1,
      description: 'Experimental directed energy carbine with superheated plasma bolts.',
      damage: 42,
      headshotMultiplier: 2.2,
      armorPenetration: 0.65,
      fireRateRpm: 600,
      magazineSize: 25,
      reserveAmmo: 125,
      reloadTimeSec: 2.1,
      equipTimeSec: 0.32,
      sprintToFireSec: 0.14,
      rangeMeters: 140,
      pelletCount: 1,
      projectileType: 'hitscan',
      muzzleVelocity: 500,
      blastRadius: 0,
      spreadHipRad: 0.02,
      spreadAdsRad: 0.002,
      recoilPitch: 0.015,
      recoilYaw: 0.006,
      recoilRecovery: 12,
      adsFov: 52,
      hasOpticalScope: false,
      fireModes: ['auto', 'semi'],
      mobilityFactor: 0.94,
      tags: ['energy', 'experimental'],
    };

    registry.register(customWeapon);
    expect(registry.has('plasma_carbine')).toBe(true);
    const retrieved = registry.get('plasma_carbine');
    expect(retrieved).toBeDefined();
    expect(retrieved?.damage).toBe(42);
    expect(retrieved?.name).toBe('X-90 Heavy Plasma Carbine');

    registry.reset();
    expect(registry.has('plasma_carbine')).toBe(false);
    expect(registry.has('assault_rifle')).toBe(true);
  });

  it('CONTENT-02: EnemyArchetypeRegistry seeds core enemy types and allows custom pack archetypes', () => {
    const registry = createDefaultEnemyArchetypeRegistry();
    expect(registry.has('infantry')).toBe(true);
    expect(registry.has('heavy_armor')).toBe(true);

    const customEnemy: EnemyArchetypeDefinition = {
      id: 'cyborg_infiltrator',
      displayName: 'Cybernetic Infiltrator',
      archetype: 'elite_assault',
      role: 'flanker',
      maxHealth: 140,
      maxArmor: 60,
      moveSpeed: 5.8,
      detectionRange: 80,
      attackRange: 60,
      fireRateSec: 0.18,
      damagePerHit: 12,
      accuracy: 0.72,
      grenadeChance: 0.25,
      canUseRockets: false,
      canSpawnDrones: true,
      xpReward: 120,
      scoreReward: 300,
      accentColor: '#9333ea',
      tags: ['cybernetic', 'elite'],
    };

    registry.register(customEnemy);
    expect(registry.has('cyborg_infiltrator')).toBe(true);
    const retrieved = registry.get('cyborg_infiltrator');
    expect(retrieved?.displayName).toBe('Cybernetic Infiltrator');
    expect(retrieved?.maxHealth).toBe(140);

    registry.unregister('cyborg_infiltrator');
    expect(registry.has('cyborg_infiltrator')).toBe(false);
  });

  it('CONTENT-03: MissionPackRegistry registers custom mission packs and resolves objectives', () => {
    const packRegistry = createDefaultMissionPackRegistry();
    expect(packRegistry.getPack('core_campaign_pack')).toBeDefined();
    expect(packRegistry.getMission('mission_1_dawn_spear')).toBeDefined();

    const customPack: MissionPackDefinition = {
      metadata: {
        id: 'arctic_siege_expansion',
        name: 'Operation Arctic Siege',
        version: '1.0.0',
        author: 'Community Mod Team',
        description: 'Winter offensive against mountain radar installations.',
        dependencies: [],
      },
      missions: [
        {
          id: 'mission_arctic_01',
          title: 'Permafrost Breach',
          subtitle: 'Infiltrate the Radar Perimeter',
          theater: 'Siberian Glacial Valley',
          mapId: 'arctic_pass',
          briefing: ['Breach the northern perimeter radar towers under zero-visibility blizzard conditions.'],
          recommendedLoadout: ['sniper_rifle', 'assault_rifle'],
          objectives: [
            {
              id: 'obj_radar_destruction',
              title: 'Demolish Sub-Zero Radar Array',
              description: 'Place thermal breaching charges inside the radar control room.',
              type: 'plant_charge',
              targetCount: 1,
              markerPos: { x: 12, y: 5, z: -40 },
              isOptional: false,
              stageIndex: 1,
              stageTitle: 'STAGE 1 — BREACH RADAR',
              prerequisiteIds: [],
              demolitionPolicy: 'charge_or_c4_only',
              demolitionZoneRadius: 6.5,
              bonusScore: 500,
              bypassScore: 0,
            },
          ],
        },
      ],
    };

    packRegistry.registerPack(customPack);
    expect(packRegistry.getPack('arctic_siege_expansion')).toBeDefined();
    const mission = packRegistry.getMission('mission_arctic_01');
    expect(mission).toBeDefined();
    expect(mission?.title).toBe('Permafrost Breach');
    expect(mission?.objectives[0].demolitionPolicy).toBe('charge_or_c4_only');

    packRegistry.unregisterPack('arctic_siege_expansion');
    expect(packRegistry.getPack('arctic_siege_expansion')).toBeUndefined();
    expect(packRegistry.getMission('mission_arctic_01')).toBeUndefined();
  });

  it('CONTENT-04: TacticalGuidanceSystem evaluates declarative HintRule extensions', () => {
    const guidance = new TacticalGuidanceSystem();

    const customRule: HintRule = {
      id: 'custom_drone_jamming',
      tier: 1,
      priority: 'tactical',
      durationSec: 4.0,
      minCooldownSec: 2.0,
      dismissible: true,
      match: (ctx) => ctx.hasActiveAirObjective && ctx.isInsideVehicle,
      isInvalidated: (ctx) => !ctx.hasActiveAirObjective || !ctx.isInsideVehicle,
      build: (_ctx, isTouch) => ({
        text: isTouch ? 'HOSTILE DRONE SWARM — TAP [COAX] TO ENGAGE' : 'HOSTILE DRONE SWARM — USE [F] COAXIAL MG',
        actionKey: isTouch ? 'COAX' : 'F',
      }),
    };

    guidance.registerRule(customRule);

    const ctx: TacticalEvaluationContext = {
      nowSec: 10,
      controlScheme: 'desktop_kb_mouse',
      tacticalHintsEnabled: true,
      isIntenseCombat: false,
      isPlayerDowned: false,
      isNukeActive: false,
      healthPct: 0.9,
      magazineAmmo: 30,
      reserveAmmo: 120,
      isReloading: false,
      isNearDemolitionCache: false,
      isNearSabotageTarget: false,
      isNearVehicle: false,
      isInsideVehicle: true,
      hasActiveAirObjective: true,
      hasEquippedStingerOrRpg: false,
      hasC4Available: false,
      isPlantChargeStageActive: false,
      extractionStatus: 'not_applicable',
      extractionBlockReason: null,
      isPlayerNearExtraction: false,
      activeObjectiveType: 'air_defense',
    };

    const hint = guidance.evaluateTier1Hint(ctx);
    expect(hint).toBeDefined();
    expect(hint?.id).toBe('custom_drone_jamming');
    expect(hint?.text).toContain('USE [F] COAXIAL MG');

    guidance.unregisterRule('custom_drone_jamming');
    const clearedHint = guidance.evaluateTier1Hint(ctx);
    expect(clearedHint).toBeNull();
  });
});
