import * as THREE from 'three';
import { Difficulty } from '@/src/schemas/common.schema';
import { WeaponId } from '@/src/schemas/weapon.schema';
import { SustainmentStationKind } from '@/src/schemas/worldBlueprint.schema';

export type { SustainmentStationKind };

export interface SustainmentStation {
  id: string;
  kind: SustainmentStationKind;
  label: string;
  position: THREE.Vector3;
  chargesRemaining: number;
  maxCharges: number;
  cooldownRemainingSec: number;
  cooldownDurationSec: number;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  mesh: THREE.Object3D | null;
  statusLightMesh?: THREE.Mesh | null;
}

export interface SustainmentStationSnapshot {
  id: string;
  chargesRemaining: number;
  cooldownRemainingSec: number;
  hp: number;
  destroyed: boolean;
}

export interface SustainmentEconomySnapshot {
  stations: SustainmentStationSnapshot[];
  emergencyDropUsed: boolean;
}

export interface ActiveResupplyChannel {
  stationId: string;
  kind: SustainmentStationKind;
  elapsedSec: number;
  durationSec: number;
  startedWeaponId: WeaponId;
  vehicleId: string | null;
}

export interface SustainmentWeaponTarget {
  getActiveWeaponId(): WeaponId;
  resupplyWeapons(opts: {
    ballisticReserveFraction: number;
    explosiveRoundsPerLauncher: number;
    onlyCheckCapacity?: boolean;
  }): {
    ballisticRoundsAdded: number;
    explosiveRoundsAdded: number;
    weaponsReplenished: number;
    alreadyFull: boolean;
  };
  hasAnyHeavyOrdnanceAmmo(): boolean;
}

export interface SustainmentPlayerTarget {
  alive: boolean;
  health: number;
  maxHealth: number;
  armor: number;
  maxArmor: number;
  grenades: number;
  maxGrenades?: number;
  position: THREE.Vector3;
  restoreHealthAndArmor(hpDelta: number, armorDelta: number): { hpAdded: number; armorAdded: number };
  resupplyGrenades(count: number, maxCap?: number): number;
}

export interface SustainmentExplosiveTarget {
  getC4Inventory(): number;
  resupplyC4(count: number, maxCap?: number): number;
}

export interface SustainmentVehicleTarget {
  id: string;
  alive: boolean;
  hostile: boolean;
  displayName: string;
  health: number;
  maxHealth: number;
  speed: number;
  position: THREE.Vector3;
  turretAmmo: number;
  maxTurretAmmo: number;
  lastDamagedAtSec: number;
  repairAndRearm(
    hullFraction: number,
    turretAmmoFraction: number
  ): { hullAdded: number; turretAmmoAdded: number; alreadyFull: boolean };
}

export interface SustainmentContext {
  player: SustainmentPlayerTarget;
  weapons: SustainmentWeaponTarget;
  explosives: SustainmentExplosiveTarget;
  playerVehicle: SustainmentVehicleTarget | null;
  nearbyFriendlyVehicle: SustainmentVehicleTarget | null;
  difficulty: Difficulty;
  nowSec: number;
  ammoGrantScale?: number;
}

export type SustainmentOutcomeCode =
  | 'channel_started'
  | 'completed'
  | 'already_full'
  | 'depleted'
  | 'destroyed'
  | 'cooldown'
  | 'anti_spam_guard'
  | 'out_of_range'
  | 'player_dead'
  | 'no_vehicle'
  | 'vehicle_moving'
  | 'vehicle_under_fire'
  | 'interrupted_death'
  | 'interrupted_weapon_switch'
  | 'interrupted_moved_away'
  | 'interrupted_destroyed'
  | 'interrupted_unsafe'
  | 'no_station';

export interface SustainmentActionResult {
  ok: boolean;
  code: SustainmentOutcomeCode;
  stationId?: string;
  kind?: SustainmentStationKind;
  message: string;
  ballisticRoundsAdded?: number;
  explosiveRoundsAdded?: number;
  grenadesAdded?: number;
  c4Added?: number;
  hpAdded?: number;
  armorAdded?: number;
  hullAdded?: number;
  turretAmmoAdded?: number;
}

export interface DifficultyRecoveryProfile {
  medStationHp: number;
  medStationArmor: number;
  pickupHp: number;
  pickupArmor: number;
  ammoBallisticFraction: number;
  ammoExplosiveRounds: number;
  grenadesPerResupply: number;
  c4PerResupply: number;
  vehicleHullRepairFraction: number;
  vehicleTurretRearmFraction: number;
}

export const DIFFICULTY_RECOVERY_PROFILES: Record<Difficulty, DifficultyRecoveryProfile> = {
  easy: {
    medStationHp: 65,
    medStationArmor: 65,
    pickupHp: 45,
    pickupArmor: 20,
    ammoBallisticFraction: 0.65,
    ammoExplosiveRounds: 2,
    grenadesPerResupply: 2,
    c4PerResupply: 1,
    vehicleHullRepairFraction: 0.55,
    vehicleTurretRearmFraction: 0.7,
  },
  normal: {
    medStationHp: 50,
    medStationArmor: 50,
    pickupHp: 35,
    pickupArmor: 15,
    ammoBallisticFraction: 0.55,
    ammoExplosiveRounds: 1,
    grenadesPerResupply: 1,
    c4PerResupply: 1,
    vehicleHullRepairFraction: 0.45,
    vehicleTurretRearmFraction: 0.6,
  },
  hard: {
    medStationHp: 40,
    medStationArmor: 35,
    pickupHp: 28,
    pickupArmor: 10,
    ammoBallisticFraction: 0.45,
    ammoExplosiveRounds: 1,
    grenadesPerResupply: 1,
    c4PerResupply: 1,
    vehicleHullRepairFraction: 0.38,
    vehicleTurretRearmFraction: 0.5,
  },
  extreme: {
    medStationHp: 30,
    medStationArmor: 25,
    pickupHp: 22,
    pickupArmor: 8,
    ammoBallisticFraction: 0.4,
    ammoExplosiveRounds: 1,
    grenadesPerResupply: 1,
    c4PerResupply: 1,
    vehicleHullRepairFraction: 0.32,
    vehicleTurretRearmFraction: 0.45,
  },
};

export const SUSTAINMENT_CONSTANTS = {
  FOOT_INTERACT_RADIUS: 3.85,
  VEHICLE_INTERACT_RADIUS: 6.5,
  FOOT_CHANNEL_SEC: 0.55,
  VEHICLE_CHANNEL_SEC: 0.85,
  GLOBAL_REPEAT_GUARD_SEC: 1.5,
  VEHICLE_MAX_SAFE_SPEED_MPS: 2.5,
  VEHICLE_SAFE_COMBAT_DELAY_SEC: 2.0,
  MAX_GRENADES: 4,
  MAX_C4: 3,
  DEFAULT_AMMO_COOLDOWN_SEC: 8.0,
  DEFAULT_MED_COOLDOWN_SEC: 14.0,
  DEFAULT_VEHICLE_COOLDOWN_SEC: 16.0,
} as const;

export function getDifficultyRecoveryProfile(difficulty: Difficulty): DifficultyRecoveryProfile {
  return DIFFICULTY_RECOVERY_PROFILES[difficulty] ?? DIFFICULTY_RECOVERY_PROFILES.normal;
}
