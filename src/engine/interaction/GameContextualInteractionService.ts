import type { BuiltWorldData } from '@/src/world/MapBuilderAsync';
import { MissionDirector } from '@/src/gameplay/missions/MissionDirector';
import { SustainmentEconomyManager } from '@/src/gameplay/interactables/SustainmentEconomyManager';
import { GameEngineSustainmentService } from '@/src/engine/sustainment/GameEngineSustainmentService';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { VehicleManager } from '@/src/gameplay/vehicles/VehicleManager';
import { DestructionSystem, DestructibleEntity } from '@/src/world/DestructionSystem';
import { CombatDamageResolver } from '@/src/gameplay/combat/CombatDamageResolver';
import { VFXPool } from '@/src/effects/VFXPool';
import { AudioManager } from '@/src/audio/AudioManager';
import { CargoLiftManager } from '@/src/gameplay/interactables/CargoLiftManager';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { WeaponId } from '@/src/schemas/weapon.schema';
import { MissionConfig } from '@/src/schemas/mission.schema';

export interface ContextualInteractionDeps {
  getWorldData: () => BuiltWorldData | null;
  getMissionDirector: () => MissionDirector | null;
  getActiveMission: () => MissionConfig | null;
  sustainment: SustainmentEconomyManager;
  sustainmentService: GameEngineSustainmentService;
  player: PlayerController;
  weapons: WeaponSystem;
  vehicles: VehicleManager;
  destruction: DestructionSystem;
  combatDamage: CombatDamageResolver;
  vfx: VFXPool;
  audio: AudioManager;
  cargoLiftManager: CargoLiftManager;
  collisionWorld: CollisionWorld;
}

export class GameContextualInteractionService {
  constructor(private readonly deps: ContextualInteractionDeps) {}

  public isPlayerNearSupplySwapStation(): boolean {
    const stations = this.deps.sustainment.getStations();
    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      if (s.destroyed || s.kind !== 'ammo_crate') continue;
      if (s.position.distanceTo(this.deps.player.position) <= 5.2) {
        return true;
      }
    }
    return false;
  }

  public swapFieldWeapon(
    replaceSlotIndex: number,
    nextWeaponId: WeaponId
  ): { ok: boolean; message: string } {
    if (!this.deps.getActiveMission() || !this.deps.player.alive) {
      return { ok: false, message: 'Unavailable outside active mission.' };
    }
    if (!this.isPlayerNearSupplySwapStation()) {
      return { ok: false, message: 'Move near an active Ammo Resupply Station to swap weapons.' };
    }
    const res = this.deps.weapons.swapWeaponAtSupplyStation({
      replaceSlotIndex,
      nextWeaponId,
      reqCost: 60,
      useAmmoTradeoffIfLowReq: true,
    });
    this.deps.getMissionDirector()?.showAlert(res.message, 2.5);
    return res;
  }

  public tryContextualInteract(): boolean {
    // Boundary guard: downed/dead players cannot trigger objective charges, ladders, cargo or stations.
    if (!this.deps.player.alive) return false;
    const worldData = this.deps.getWorldData();
    const missionDirector = this.deps.getMissionDirector();
    if (!worldData || !missionDirector) return false;

    // Check authoritative tactical sustainment stations (ammo crates, med/armor stations, vehicle repair bays)
    const sustainCtx = this.deps.sustainmentService.buildSustainmentContext();
    const origin = sustainCtx.playerVehicle
      ? sustainCtx.playerVehicle.position
      : this.deps.player.position;
    const nearbyStation = this.deps.sustainment.findNearestStation(
      origin,
      Boolean(sustainCtx.playerVehicle)
    );
    if (nearbyStation) {
      const res = this.deps.sustainment.beginInteraction(sustainCtx, nearbyStation.station.id);
      if (res.ok) {
        this.deps.audio.play2D('ui_click', 5, 0.5);
        return true;
      }
      // If inside a vehicle and already full/depleted at bay, allow [E] to exit vehicle unless actively blocked
      if (
        !sustainCtx.playerVehicle ||
        res.code === 'vehicle_moving' ||
        res.code === 'vehicle_under_fire' ||
        res.code === 'cooldown'
      ) {
        this.deps.audio.play2D('empty_click', 4, 0.45);
        missionDirector.showAlert(res.message, 2.2);
        return true;
      }
    }

    // Check weapons caches / destructible objectives to plant charge or sabotage directly via [E]
    for (const d of this.deps.destruction.getAll()) {
      if (
        d.state !== 'DESTROYED' &&
        d.isObjectiveTarget &&
        d.position.distanceTo(this.deps.player.position) < 4.2
      ) {
        if (d.kind === 'weapons_cache') {
          missionDirector.onChargePlanted(300, d.id, 'interact_charge');
          this.deps.destruction.markDestroyedSilently(d.id);
          this.deps.vfx.spawnExplosion(
            d.position.x,
            d.position.y + 0.8,
            d.position.z,
            1.4
          );
          this.deps.audio.playSpatial('explosion', d.position.x, d.position.y, d.position.z, 9, 0.9);
          return true;
        }
        this.deps.destruction.applyDamage(
          d.id,
          9999,
          this.deps.combatDamage.handleExplosion,
          (ent: DestructibleEntity) =>
            this.deps.getMissionDirector()?.onDestructibleTargetDestroyed(
              300,
              ent.kind,
              ent.id,
              'interact_charge'
            )
        );
        return true;
      }
    }

    if (
      !this.deps.vehicles.getPlayerVehicle() &&
      this.deps.cargoLiftManager.tryPlayerInteract(this.deps.player.position)
    ) {
      this.deps.audio.play2D('ui_click', 4, 0.45);
      return true;
    }

    if (!this.deps.vehicles.getPlayerVehicle()) {
      if (this.deps.player.isClimbingLadder) {
        this.deps.player.dismountLadder(false);
        this.deps.audio.play2D('ui_click', 4, 0.35);
        return true;
      }
      if (this.deps.player.tryMountLadder(this.deps.collisionWorld)) {
        this.deps.audio.play2D('ui_click', 4, 0.35);
        return true;
      }
    }

    return false;
  }
}
