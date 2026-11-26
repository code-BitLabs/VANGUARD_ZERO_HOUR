import type { AudioManager } from '@/src/audio/AudioManager';
import type { RayHit } from '@/src/physics/CollisionWorld';
import type { CombatDamageDependencies } from '@/src/gameplay/combat/CombatDamageResolver';
import { SOLID_OBSTRUCTION_MASK } from '@/src/gameplay/combat/BallisticSolver';
import type { VFXPool } from '@/src/effects/VFXPool';
import type { BattlefieldVfxSystem } from '@/src/effects/BattlefieldVfxSystem';
import type { SurfaceDecalManager } from '@/src/effects/SurfaceDecalManager';
import type { EngineRenderer } from '@/src/rendering/Renderer';
import type { PerformanceMonitor } from '@/src/engine/telemetry/PerformanceMonitor';
import type { AudioPresentationAdapter } from '@/src/engine/adapters/AudioPresentationAdapter';
import { AudioPresentationAdapter as AudioAdapter } from '@/src/engine/adapters/AudioPresentationAdapter';
import type { ImpactPresentationService } from '@/src/engine/composition/ImpactPresentationService';
import type { MissionOptionalObjectiveReporter } from '@/src/engine/missions/MissionOptionalObjectiveReporter';
import { createSpatialOcclusionProbe } from '@/src/engine/audio/spatialOcclusionProbe';
import type { SimulationSystems } from './SimulationSystems';

type ResolverSuppliedKeys =
  | 'audio'
  | 'vfx'
  | 'collisionWorld'
  | 'player'
  | 'weapons'
  | 'enemies'
  | 'vehicles'
  | 'airCombat'
  | 'explosives'
  | 'destruction'
  | 'healthPickups'
  | 'sustainment'
  | 'monitor'
  | 'telemetry'
  | 'feedbackDirector'
  | 'simClock'
  | 'onEnemyImpactVfx'
  | 'onNonObjectiveDestructibleDestroyed'
  | 'onHostileVehicleDestroyed'
  | 'onExplosionVfx';

/** Callbacks the host keeps owning but the damage resolver needs. */
export type CombatDamagePorts = Omit<CombatDamageDependencies, ResolverSuppliedKeys>;

export interface CombatWiringDeps extends CombatDamagePorts {
  systems: SimulationSystems;
  audio: AudioManager;
  renderer: EngineRenderer;
  vfx: VFXPool;
  battlefieldVfx: BattlefieldVfxSystem;
  surfaceDecals: SurfaceDecalManager;
  monitor: PerformanceMonitor;
  impactPresentation: ImpactPresentationService;
  optionalObjectives: MissionOptionalObjectiveReporter;
  occlusionHit: RayHit;
  scheduleCollisionRegionUpdate(box: {
    minX: number;
    minZ: number;
    maxX: number;
    maxZ: number;
  }): void;
}

export interface CombatWiringStack {
  audioAdapter: AudioPresentationAdapter;
}

/**
 * Connects combat systems to presentation, telemetry and mission scoring.
 *
 * This is a Mediator by necessity: weapons, destruction, ballistics, audio and the damage resolver
 * do not know about each other, and the engine is the only place that owns all of them. Keeping the
 * connections here — instead of inline in the constructor — gives that integration one owner and
 * makes the constructor read as composition rather than callback soup.
 */
export function createCombatWiringStack(deps: CombatWiringDeps): CombatWiringStack {
  const { systems } = deps;
  systems.destruction.setOnColliderRegionChanged((box) => {
    deps.scheduleCollisionRegionUpdate({
      minX: box.minX - 1,
      minZ: box.minZ - 1,
      maxX: box.maxX + 1,
      maxZ: box.maxZ + 1,
    });
  });
  systems.player.onHealthRegenerated = (amount) => {
    systems.telemetry.recordHealthRegenerated(amount);
  };

  systems.weapons.setCombatVfxHooks({
    onMuzzleFired: (_weaponId, muzzleWorld, dir, right, isLauncher) => {
      deps.battlefieldVfx.emitEffect(
        'barrel_smoke',
        muzzleWorld,
        dir,
        isLauncher ? 1.35 : 0.65
      );
      if (!isLauncher) {
        deps.battlefieldVfx.emitEffect('shell_casings', muzzleWorld, right, 1.0);
      }
    },
    onWorldImpact: (origin, dir, point, normal, distance, colliderId) => {
      deps.impactPresentation.emitWorldImpact(origin, dir, point, normal, distance, colliderId);
    },
  });

  systems.enemies.setOnObjectAddedToScene((obj) => deps.renderer.registerObjectForShadows(obj));
  systems.airCombat.setOnObjectAddedToScene((obj) => deps.renderer.registerObjectForShadows(obj));
  systems.combatFeedback.settingsQuery = deps.getMotionScaleSettings;
  systems.ballistics.onPlayerNearMiss = (passPoint, intensity) => {
    systems.combatFeedback.notifyNearMissPass(passPoint, intensity);
  };
  systems.destruction.setOnEntityStateChanged((id) => {
    deps.surfaceDecals.clearDecalsForDestructible(id);
  });

  const audioAdapter = new AudioAdapter(deps.audio);
  deps.audio.setSpatialOcclusionProbe(
    createSpatialOcclusionProbe((ox, oy, oz, dx, dy, dz, maxDistance) =>
      systems.collisionWorld.sweptSegmentTest(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        maxDistance,
        SOLID_OBSTRUCTION_MASK,
        deps.occlusionHit
      )
    )
  );

  systems.combatDamage.configure({
    audio: deps.audio,
    vfx: deps.vfx,
    collisionWorld: systems.collisionWorld,
    player: systems.player,
    weapons: systems.weapons,
    enemies: systems.enemies,
    vehicles: systems.vehicles,
    airCombat: systems.airCombat,
    explosives: systems.explosives,
    destruction: systems.destruction,
    healthPickups: systems.healthPickups,
    sustainment: systems.sustainment,
    monitor: deps.monitor,
    telemetry: systems.telemetry,
    feedbackDirector: systems.combatFeedback,
    simClock: systems.clock,
    getMissionDirector: deps.getMissionDirector,
    getActiveScope: deps.getActiveScope,
    getDifficulty: deps.getDifficulty,
    getMotionScaleSettings: deps.getMotionScaleSettings,
    onHitFeedback: deps.onHitFeedback,
    onKillFeed: deps.onKillFeed,
    onWeaponKill: deps.onWeaponKill,
    onEnemyImpactVfx: (point, hitKind) => {
      deps.impactPresentation.emitEnemyImpact(point, hitKind);
    },
    onNonObjectiveDestructibleDestroyed: (id, kind) => {
      deps.optionalObjectives.onNonObjectiveDestructibleDestroyed(id, kind);
    },
    onHostileVehicleDestroyed: (veh) => {
      deps.optionalObjectives.onHostileVehicleDestroyed(veh);
    },
    onExplosionVfx: (x, y, z, radius) => {
      deps.impactPresentation.emitExplosionVfx(x, y, z, radius);
    },
  });

  return { audioAdapter };
}
