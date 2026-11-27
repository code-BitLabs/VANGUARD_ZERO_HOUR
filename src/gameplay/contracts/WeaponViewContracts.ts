import type * as THREE from 'three';
import type { WeaponId } from '@/src/schemas/weapon.schema';

export type HandGripPoseId =
  | 'pistol_grip_trigger'
  | 'rifle_grip_trigger'
  | 'foregrip_cradle'
  | 'foregrip_c_clamp'
  | 'foregrip_vertical'
  | 'vertical_grip_wrap'
  | 'pistol_two_hand_cup'
  | 'shotgun_pump_grip'
  | 'mag_pinch_grab'
  | 'charging_bolt_hook'
  | 'knife_reverse_grip'
  | 'launcher_shoulder_brace'
  | 'launcher_shoulder_cradle';

export interface WeaponViewTransform {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  fov?: number;
  muzzleFlashIntensity?: number;
  visible?: boolean;
  slideOrBoltRotationZ?: number;
  slideOrBoltVisible?: boolean;
}

export type WeaponReloadStage = 'READY' | 'MAG_OUT' | 'MAG_IN' | 'CHAMBER';

export interface IWeaponViewPresenter {
  init(weaponIds?: readonly WeaponId[]): void;
  setActiveWeapon?(weaponId: WeaponId): void;
  /**
   * Root object that groups the view models. The presenter constructs it and decides when it
   * enters its own scene; gameplay only borrows the reference so it never builds a `THREE.Group`
   * of its own.
   */
  readonly viewModelRoot?: THREE.Object3D;
  readonly rigs?: ReadonlyMap<WeaponId, unknown>;
  getRig?(weaponId: WeaponId): unknown;
  syncWeaponVisuals(
    activeWeaponId: WeaponId,
    transform: WeaponViewTransform,
    slideOffsetZ: number,
    reloadProgress: number,
    reloadStage: WeaponReloadStage,
    dt: number
  ): void;
  triggerMuzzleFlash(weaponId: WeaponId, flashIntensity?: number): void;
  setVisible(visible: boolean): void;
  reset(): void;
  dispose(): void;
}
