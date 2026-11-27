import * as THREE from 'three';
import { WeaponId } from '@/src/schemas/weapon.schema';
import { WEAPON_CATALOG } from '@/src/data/weapons';
import {
  IWeaponViewPresenter,
  WeaponReloadStage,
  WeaponViewTransform,
} from '@/src/gameplay/contracts/WeaponViewContracts';
import {
  buildWeaponViewModel,
  createViewModelMaterialBank,
  disposeViewModelMaterialBank,
  getDefaultSupportPoseForWeapon,
  ViewModelMaterialBank,
  ViewModelRig,
} from './WeaponViewModels';
import type { HandGripPoseId } from '@/src/gameplay/contracts/WeaponViewContracts';

/**
 * Concrete Three.js First-Person Weapon & Arm Rig Presenter.
 * Owns the dedicated viewmodel 3D scene layer, procedural rigs, muzzle flash light,
 * and arm IK animation updates. Completely isolated from deterministic simulation logic.
 */
export class WeaponViewPresenter implements IWeaponViewPresenter {
  private readonly viewModelContainer = new THREE.Group();
  private readonly viewModelMuzzleLight: THREE.PointLight;
  public readonly rigs = new Map<WeaponId, ViewModelRig>();
  private materialBank: ViewModelMaterialBank | null = null;
  private activeRig: ViewModelRig | null = null;
  private activeWeaponId: WeaponId | null = null;

  constructor(private readonly viewModelScene: THREE.Scene) {
    this.viewModelContainer.name = 'viewmodel_container';
    this.viewModelMuzzleLight = new THREE.PointLight(0xffb347, 0, 2.8, 2);
    this.viewModelMuzzleLight.name = 'viewmodel_muzzle_light';
    this.viewModelContainer.add(this.viewModelMuzzleLight);
    this.viewModelScene.add(this.viewModelContainer);
  }

  /**
   * Presenter-owned grouping root. The view models are parented to it, and it is the same object
   * that `dispose()` detaches, so gameplay never needs to build one.
   */
  public get viewModelRoot(): THREE.Object3D {
    return this.viewModelContainer;
  }

  public init(weaponIds: readonly WeaponId[] = WEAPON_CATALOG.map((w) => w.id)): void {
    if (!this.materialBank) {
      this.materialBank = createViewModelMaterialBank();
    }
    for (const id of weaponIds) {
      if (this.rigs.has(id)) continue;
      const rig = buildWeaponViewModel(id, this.materialBank);
      rig.root.visible = false;
      this.viewModelContainer.add(rig.root);
      this.rigs.set(id, rig);
    }
  }

  public getRig(id: WeaponId): ViewModelRig | undefined {
    return this.rigs.get(id);
  }

  public setActiveWeapon(weaponId: WeaponId): void {
    if (this.activeWeaponId !== weaponId) {
      if (this.activeRig) {
        this.activeRig.root.visible = false;
        this.resetRigSubparts(this.activeRig);
      }
      this.activeWeaponId = weaponId;
      this.activeRig = this.rigs.get(weaponId) ?? null;
      if (this.activeRig) {
        this.resetRigSubparts(this.activeRig);
        this.activeRig.root.visible = true;
      }
    }
  }

  public syncWeaponVisuals(
    activeWeaponId: WeaponId,
    transform: WeaponViewTransform,
    slideOffsetZ: number,
    reloadProgress: number,
    reloadStage: WeaponReloadStage,
    dt: number
  ): void {
    this.setActiveWeapon(activeWeaponId);

    if (!this.activeRig) return;

    if (transform.visible !== undefined) {
      this.viewModelContainer.visible = transform.visible;
    }

    // Update root transform
    this.activeRig.root.position.set(
      transform.position.x,
      transform.position.y,
      transform.position.z
    );
    this.activeRig.root.rotation.set(
      transform.rotation.x,
      transform.rotation.y,
      transform.rotation.z
    );

    // Update slide/bolt
    if (this.activeRig.slideOrBolt) {
      this.activeRig.slideOrBolt.position.z = this.activeRig.slideRestZ + slideOffsetZ;
    }

    // Animate procedural subparts during reload stages
    const rig = this.activeRig;
    const prof = rig.animProfile;
    if (reloadStage === 'MAG_OUT') {
      const u = Math.min(1, Math.max(0, reloadProgress / 0.35));
      const sU = u * u * (3 - 2 * u);
      if (rig.magazine) {
        rig.magazine.position.set(
          rig.magazineRestPos.x - 0.025 * sU,
          rig.magazineRestPos.y - 0.16 * sU,
          rig.magazineRestPos.z + 0.015 * sU
        );
        rig.magazine.rotation.x = 0.26 * sU;
      }
      if (prof.reloadStyle === 'belt_box' && rig.secondaryPart) {
        rig.secondaryPart.rotation.x = -0.68 * sU;
      }
      if (prof.reloadStyle === 'rotary_drum' && rig.slideOrBolt) {
        rig.slideOrBolt.position.x = -0.095 * sU;
      }
    } else if (reloadStage === 'MAG_IN') {
      const u = Math.min(1, Math.max(0, (reloadProgress - 0.35) / 0.43));
      const sU = u * u * (3 - 2 * u);
      const invU = 1 - sU;
      if (rig.magazine) {
        rig.magazine.position.set(
          rig.magazineRestPos.x - 0.025 * invU,
          rig.magazineRestPos.y - 0.16 * invU,
          rig.magazineRestPos.z + 0.015 * invU
        );
        rig.magazine.rotation.x = 0.26 * invU;
      }
      if (prof.reloadStyle === 'belt_box' && rig.secondaryPart) {
        rig.secondaryPart.rotation.x = -0.68;
      }
      if (prof.reloadStyle === 'rotary_drum' && rig.slideOrBolt) {
        rig.slideOrBolt.position.x = -0.095 * invU;
      }
    } else if (reloadStage === 'CHAMBER') {
      const u = Math.min(1, Math.max(0, (reloadProgress - 0.78) / 0.22));
      const invU = 1 - (u * u * (3 - 2 * u));
      if (rig.magazine) {
        rig.magazine.position.copy(rig.magazineRestPos);
        rig.magazine.rotation.set(0, 0, 0);
      }
      if (prof.reloadStyle === 'belt_box' && rig.secondaryPart) {
        rig.secondaryPart.rotation.x = -0.68 * invU;
      }
      if (prof.reloadStyle === 'rotary_drum' && rig.slideOrBolt) {
        rig.slideOrBolt.position.x = 0;
      }
    } else {
      if (rig.magazine) {
        rig.magazine.position.copy(rig.magazineRestPos);
        rig.magazine.rotation.set(0, 0, 0);
      }
      if (prof.reloadStyle === 'belt_box' && rig.secondaryPart) {
        rig.secondaryPart.rotation.x = 0;
      }
      if (prof.reloadStyle === 'rotary_drum' && rig.slideOrBolt) {
        rig.slideOrBolt.position.x = 0;
      }
    }

    if (rig.slideOrBolt) {
      if (transform.slideOrBoltVisible !== undefined) {
        rig.slideOrBolt.visible = transform.slideOrBoltVisible;
      }
      if (transform.slideOrBoltRotationZ !== undefined) {
        rig.slideOrBolt.rotation.z = transform.slideOrBoltRotationZ;
      }
      rig.slideOrBolt.position.z = THREE.MathUtils.lerp(
        rig.slideOrBolt.position.z,
        rig.slideRestZ + slideOffsetZ,
        1 - Math.exp(-28 * dt)
      );
    }

    // Update muzzle light position & intensity decay
    if (transform.muzzleFlashIntensity !== undefined && transform.muzzleFlashIntensity > 0) {
      this.viewModelMuzzleLight.intensity = 6.2 * transform.muzzleFlashIntensity;
      this.activeRig.muzzleSocket.getWorldPosition(this.viewModelMuzzleLight.position);
      this.activeRig.muzzleFlash.visible = true;
    } else {
      this.viewModelMuzzleLight.intensity = Math.max(
        0,
        this.viewModelMuzzleLight.intensity - dt * 25
      );
      this.activeRig.muzzleFlash.visible = false;
    }

    // Solve Operator arm IK
    const rightPose: HandGripPoseId =
      activeWeaponId === 'rocket_launcher' || activeWeaponId === 'guided_missile'
        ? 'launcher_shoulder_cradle'
        : activeWeaponId === 'pistol'
          ? 'pistol_grip_trigger'
          : 'rifle_grip_trigger';

    let leftTarget = this.activeRig.leftForegripLocal;
    let leftPose = getDefaultSupportPoseForWeapon(activeWeaponId);

    if (reloadStage === 'MAG_OUT' || reloadStage === 'MAG_IN') {
      leftTarget = this.activeRig.magazineSocketLocal;
      leftPose = 'mag_pinch_grab';
    } else if (reloadStage === 'CHAMBER') {
      leftTarget = this.activeRig.chargingHandleSocketLocal;
      leftPose = 'charging_bolt_hook';
    }

    this.activeRig.operatorArms.solveWeaponHold(
      leftTarget,
      this.activeRig.rightGripLocal,
      leftPose,
      rightPose,
      0
    );
  }

  public triggerMuzzleFlash(weaponId: WeaponId, flashIntensity = 1.0): void {
    const rig = this.rigs.get(weaponId);
    if (!rig) return;
    if (flashIntensity <= 0) {
      rig.muzzleFlash.visible = false;
      this.viewModelMuzzleLight.intensity = 0;
      return;
    }
    rig.muzzleFlash.visible = true;
    rig.muzzleSocket.getWorldPosition(this.viewModelMuzzleLight.position);
    this.viewModelMuzzleLight.intensity = 6.2 * flashIntensity;
  }

  public setVisible(visible: boolean): void {
    this.viewModelContainer.visible = visible;
  }

  public reset(): void {
    this.viewModelMuzzleLight.intensity = 0;
    for (const rig of this.rigs.values()) {
      rig.root.visible = false;
      this.resetRigSubparts(rig);
    }
    this.activeRig = null;
    this.activeWeaponId = null;
  }

  private resetRigSubparts(rig: ViewModelRig): void {
    if (rig.slideOrBolt) rig.slideOrBolt.position.z = rig.slideRestZ;
    if (rig.magazine) rig.magazine.position.copy(rig.magazineRestPos);
    if (rig.secondaryPart) rig.secondaryPart.position.copy(rig.secondaryRestPos);
    rig.muzzleFlash.visible = false;
  }

  public dispose(): void {
    this.reset();
    this.viewModelScene.remove(this.viewModelContainer);
    if (this.materialBank) {
      disposeViewModelMaterialBank(this.materialBank);
      this.materialBank = null;
    }
    this.rigs.clear();
  }
}
