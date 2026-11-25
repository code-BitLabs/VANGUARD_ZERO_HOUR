import type { WeaponId } from '@/src/schemas/weapon.schema';

export type WeaponReloadAnimStyle =
  | 'box_mag'
  | 'bolt_mag'
  | 'pump_shell'
  | 'belt_box'
  | 'warhead_insert'
  | 'rotary_drum';

export interface WeaponAnimProfile {
  hipPos: readonly [number, number, number];
  adsPos: readonly [number, number, number];
  hipRotY: number;
  recoilKickZ: number;
  recoilPitch: number;
  recoilRoll: number;
  recoilStiffness: number;
  recoilDamping: number;
  adsSpeed: number;
  swayScale: number;
  sprintCantX: number;
  sprintCantY: number;
  sprintCantZ: number;
  reloadStyle: WeaponReloadAnimStyle;
}

export const WEAPON_ANIM_PROFILES: Record<WeaponId, WeaponAnimProfile> = {
  assault_rifle: {
    hipPos: [0.23, -0.2, -0.44],
    adsPos: [0.0, -0.145, -0.32],
    hipRotY: -0.03,
    recoilKickZ: 0.062,
    recoilPitch: 0.085,
    recoilRoll: 0.025,
    recoilStiffness: 290,
    recoilDamping: 22,
    adsSpeed: 15,
    swayScale: 1.0,
    sprintCantX: -0.28,
    sprintCantY: 0.42,
    sprintCantZ: 0.14,
    reloadStyle: 'box_mag',
  },
  smg: {
    hipPos: [0.21, -0.19, -0.4],
    adsPos: [0.0, -0.138, -0.3],
    hipRotY: -0.02,
    recoilKickZ: 0.045,
    recoilPitch: 0.062,
    recoilRoll: 0.032,
    recoilStiffness: 340,
    recoilDamping: 24,
    adsSpeed: 18,
    swayScale: 0.88,
    sprintCantX: -0.24,
    sprintCantY: 0.36,
    sprintCantZ: 0.12,
    reloadStyle: 'box_mag',
  },
  sniper_rifle: {
    hipPos: [0.25, -0.21, -0.46],
    adsPos: [0.0, -0.155, -0.31],
    hipRotY: -0.035,
    recoilKickZ: 0.105,
    recoilPitch: 0.145,
    recoilRoll: 0.045,
    recoilStiffness: 210,
    recoilDamping: 18,
    adsSpeed: 10.5,
    swayScale: 1.15,
    sprintCantX: -0.32,
    sprintCantY: 0.48,
    sprintCantZ: 0.16,
    reloadStyle: 'bolt_mag',
  },
  shotgun: {
    hipPos: [0.24, -0.205, -0.44],
    adsPos: [0.0, -0.145, -0.34],
    hipRotY: -0.03,
    recoilKickZ: 0.095,
    recoilPitch: 0.135,
    recoilRoll: 0.04,
    recoilStiffness: 240,
    recoilDamping: 19,
    adsSpeed: 13.5,
    swayScale: 1.05,
    sprintCantX: -0.28,
    sprintCantY: 0.42,
    sprintCantZ: 0.15,
    reloadStyle: 'pump_shell',
  },
  lmg: {
    hipPos: [0.25, -0.22, -0.46],
    adsPos: [0.0, -0.155, -0.34],
    hipRotY: -0.04,
    recoilKickZ: 0.072,
    recoilPitch: 0.095,
    recoilRoll: 0.035,
    recoilStiffness: 220,
    recoilDamping: 19,
    adsSpeed: 10,
    swayScale: 1.2,
    sprintCantX: -0.34,
    sprintCantY: 0.5,
    sprintCantZ: 0.18,
    reloadStyle: 'belt_box',
  },
  pistol: {
    hipPos: [0.2, -0.175, -0.37],
    adsPos: [0.0, -0.125, -0.28],
    hipRotY: -0.015,
    recoilKickZ: 0.048,
    recoilPitch: 0.095,
    recoilRoll: 0.022,
    recoilStiffness: 380,
    recoilDamping: 25,
    adsSpeed: 20,
    swayScale: 0.75,
    sprintCantX: 0.34,
    sprintCantY: 0.22,
    sprintCantZ: 0.08,
    reloadStyle: 'box_mag',
  },
  rocket_launcher: {
    hipPos: [0.24, -0.155, -0.44],
    adsPos: [0.068, -0.095, -0.38],
    hipRotY: -0.04,
    recoilKickZ: 0.14,
    recoilPitch: 0.16,
    recoilRoll: 0.05,
    recoilStiffness: 170,
    recoilDamping: 16,
    adsSpeed: 9.5,
    swayScale: 1.25,
    sprintCantX: -0.26,
    sprintCantY: 0.45,
    sprintCantZ: 0.14,
    reloadStyle: 'warhead_insert',
  },
  guided_missile: {
    hipPos: [0.25, -0.165, -0.44],
    adsPos: [0.075, -0.105, -0.38],
    hipRotY: -0.045,
    recoilKickZ: 0.125,
    recoilPitch: 0.14,
    recoilRoll: 0.04,
    recoilStiffness: 175,
    recoilDamping: 16,
    adsSpeed: 9,
    swayScale: 1.25,
    sprintCantX: -0.28,
    sprintCantY: 0.46,
    sprintCantZ: 0.14,
    reloadStyle: 'warhead_insert',
  },
  grenade_launcher: {
    hipPos: [0.22, -0.165, -0.44],
    adsPos: [0.0, -0.105, -0.38],
    hipRotY: -0.03,
    recoilKickZ: 0.09,
    recoilPitch: 0.12,
    recoilRoll: 0.035,
    recoilStiffness: 230,
    recoilDamping: 19,
    adsSpeed: 12.5,
    swayScale: 1.1,
    sprintCantX: -0.28,
    sprintCantY: 0.42,
    sprintCantZ: 0.14,
    reloadStyle: 'rotary_drum',
  },
};

export interface WeaponSocketOffsets {
  rightGrip: readonly [number, number, number];
  leftForegrip: readonly [number, number, number];
  magazine: readonly [number, number, number];
  chargingHandle: readonly [number, number, number];
  muzzlePos: readonly [number, number, number];
}

export const WEAPON_SOCKET_OFFSETS: Record<WeaponId, WeaponSocketOffsets> = {
  assault_rifle: {
    rightGrip: [0.0, -0.088, 0.04],
    leftForegrip: [-0.012, -0.028, -0.37],
    magazine: [0, -0.12, -0.16],
    chargingHandle: [0.0, 0.035, 0.04],
    muzzlePos: [0, 0.022, -0.86],
  },
  smg: {
    rightGrip: [0.0, -0.08, 0.02],
    leftForegrip: [-0.008, -0.062, -0.25],
    magazine: [0, -0.11, -0.18],
    chargingHandle: [-0.033, 0.024, -0.2],
    muzzlePos: [0, 0.018, -0.52],
  },
  sniper_rifle: {
    rightGrip: [0.0, -0.085, 0.05],
    leftForegrip: [-0.012, -0.025, -0.34],
    magazine: [0, -0.09, -0.12],
    chargingHandle: [0.055, 0.025, -0.04],
    muzzlePos: [0, 0.02, -0.94],
  },
  shotgun: {
    rightGrip: [0.0, -0.085, 0.05],
    leftForegrip: [0.0, -0.028, -0.36],
    magazine: [0.0, -0.045, -0.16],
    chargingHandle: [0.0, -0.018, -0.36],
    muzzlePos: [0, 0.024, -0.71],
  },
  lmg: {
    rightGrip: [0.0, -0.09, 0.04],
    leftForegrip: [-0.02, -0.045, -0.40],
    magazine: [-0.03, -0.11, -0.14],
    chargingHandle: [0.05, 0.018, -0.14],
    muzzlePos: [0, 0.025, -0.82],
  },
  pistol: {
    rightGrip: [0.0, -0.07, -0.02],
    leftForegrip: [-0.016, -0.072, -0.03],
    magazine: [0, -0.085, -0.02],
    chargingHandle: [0, 0.032, -0.08],
    muzzlePos: [0, 0.028, -0.26],
  },
  rocket_launcher: {
    rightGrip: [0.0, -0.065, -0.18],
    leftForegrip: [-0.042, -0.038, -0.44],
    magazine: [0, 0.02, -0.74],
    chargingHandle: [-0.055, 0.02, -0.58],
    muzzlePos: [0, 0.02, -0.94],
  },
  guided_missile: {
    rightGrip: [0.02, -0.055, -0.18],
    leftForegrip: [-0.085, -0.025, -0.32],
    magazine: [0, 0.02, -0.68],
    chargingHandle: [-0.075, 0.04, -0.3],
    muzzlePos: [0, 0.02, -0.8],
  },
  grenade_launcher: {
    rightGrip: [0.0, -0.08, 0.04],
    leftForegrip: [-0.012, -0.045, -0.42],
    magazine: [0, 0, -0.22],
    chargingHandle: [0.04, 0.04, -0.18],
    muzzlePos: [0, 0.025, -0.66],
  },
};
