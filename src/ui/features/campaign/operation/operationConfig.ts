import { TacticalEquipmentId } from '@/src/schemas/campaign.schema';
import { WeaponId } from '@/src/schemas/weapon.schema';

export const PRIMARY_WEAPON_CANDIDATES: readonly WeaponId[] = [
  'assault_rifle',
  'smg',
  'sniper_rifle',
  'shotgun',
  'lmg',
];

export const SECONDARY_WEAPON_CANDIDATES: readonly WeaponId[] = ['pistol', 'smg', 'shotgun'];

export const HEAVY_WEAPON_CANDIDATES: readonly WeaponId[] = [
  'rocket_launcher',
  'guided_missile',
  'grenade_launcher',
];

export const TACTICAL_EQUIPMENT_IDS: readonly TacticalEquipmentId[] = [
  'frag_pack',
  'c4_breach_kit',
  'field_trauma_kit',
  'smoke_conceal_kit',
];

export const DIFFICULTY_LABELS: Record<string, string> = {
  easy: 'Recruit',
  normal: 'Operator',
  hard: 'Veteran',
  extreme: 'Zero Hour',
};

export type WeaponSlotKey = 'primary' | 'secondary' | 'heavy';
