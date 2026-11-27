import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { InputManager } from '@/src/engine/input/InputManager';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import type {
  IWeaponViewPresenter,
  WeaponViewTransform,
} from '@/src/gameplay/contracts/WeaponViewContracts';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { WeaponViewPresenter } from '@/src/rendering/viewmodels/WeaponViewPresenter';
import { SettingsBundleSchema } from '@/src/schemas/settings.schema';
import type { WeaponId } from '@/src/schemas/weapon.schema';

/**
 * Records what the game asks the viewmodel to do. `setVisible` and the per-frame
 * `syncWeaponVisuals` flag are both captured so a disagreement between them is
 * observable as a failing assertion rather than a silently hidden weapon.
 */
class RecordingWeaponViewPresenter implements IWeaponViewPresenter {
  public readonly setVisibleCalls: boolean[] = [];
  public readonly syncedVisibility: Array<boolean | undefined> = [];

  init(): void {}

  syncWeaponVisuals(_weaponId: WeaponId, transform: WeaponViewTransform): void {
    this.syncedVisibility.push(transform.visible);
  }

  triggerMuzzleFlash(): void {}

  setVisible(visible: boolean): void {
    this.setVisibleCalls.push(visible);
  }

  reset(): void {}

  dispose(): void {}

  get lastSetVisible(): boolean | undefined {
    return this.setVisibleCalls.at(-1);
  }

  get lastSyncedVisible(): boolean | undefined {
    return this.syncedVisibility.at(-1);
  }
}

interface WeaponHarness {
  weapons: WeaponSystem;
  input: InputManager;
  player: PlayerController;
  camera: THREE.PerspectiveCamera;
  collision: CollisionWorld;
  presenter: RecordingWeaponViewPresenter;
  tick(dt?: number, inVehicle?: boolean): void;
  cleanup(): void;
}

function createHarness(): WeaponHarness {
  const resources = new ResourceManager();
  const scene = new THREE.Scene();
  const vmScene = new THREE.Scene();
  const audio = new AudioManager(
    resources,
    SettingsBundleSchema.parse({ audio: { muted: true } }).audio
  );
  const vfx = new VFXPool(scene, resources);
  const projectiles = new ProjectileManager(scene, resources, vfx, audio);
  const presenter = new RecordingWeaponViewPresenter();
  const weapons = new WeaponSystem(vmScene, audio, vfx, projectiles, undefined, presenter);
  const input = new InputManager(resources, SettingsBundleSchema.parse({}).input);
  const player = new PlayerController(audio);
  player.spawn(0, 0, 0, 0);
  const collision = new CollisionWorld();
  collision.setTerrainHeightFn(() => 0);
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 300);
  camera.position.set(0, 1.66, 0);
  camera.updateMatrixWorld(true);

  return {
    weapons,
    input,
    player,
    camera,
    collision,
    presenter,
    tick(dt = 1 / 60, inVehicle = false) {
      weapons.update(
        dt,
        input,
        player,
        camera,
        collision,
        [],
        [],
        () => {},
        inVehicle
      );
      input.endFrame();
    },
    cleanup() {
      weapons.dispose();
      resources.disposeAll();
    },
  };
}

/** One shot, then release: leaves the active burst mid-way for the caller. */
function startBurst(h: WeaponHarness): void {
  h.weapons.selectWeapon('smg', true);
  h.input.triggerVirtualActionPress('fireMode');
  h.tick();
  expect(h.weapons.getActiveFireMode()).toBe('burst');

  h.input.setVirtualActionState('fire', true);
  h.tick();
  h.input.setVirtualActionState('fire', false);
  expect(h.weapons.shotsFired).toBe(1);

  // Burst continues on its own: release does not stop an in-flight burst.
  for (let i = 0; i < 6; i++) h.tick();
  expect(h.weapons.shotsFired).toBe(2);
}

describe('WEP-01: weapon state does not leak across death and mode changes', () => {
  it('hides the viewmodel and decays recoil when the player dies mid hip-fire', () => {
    const h = createHarness();
    try {
      h.weapons.selectWeapon('assault_rifle', true);

      h.input.setVirtualActionState('fire', true);
      h.tick();
      h.input.setVirtualActionState('fire', false);
      expect(h.weapons.shotsFired).toBe(1);
      expect(h.presenter.lastSetVisible).toBe(true);

      const recoilAtDeath = h.weapons.recoilKickPitch;
      expect(recoilAtDeath).toBeGreaterThan(0);

      h.player.alive = false;
      h.tick();

      expect(h.presenter.lastSetVisible).toBe(false);
      expect(h.presenter.lastSyncedVisible).toBe(false);

      // Recoil keeps decaying so a corpse reaches the death pose instead of freezing.
      const recoilAfterFirstDeathTick = h.weapons.recoilKickPitch;
      expect(recoilAfterFirstDeathTick).toBeLessThan(recoilAtDeath);

      for (let i = 0; i < 120; i++) h.tick();
      expect(h.weapons.recoilKickPitch).toBeLessThan(1e-3);
      expect(h.weapons.recoilKickZ).toBeLessThan(1e-3);
    } finally {
      h.cleanup();
    }
  });

  it('keeps the real viewmodel container hidden across repeated ticks after death', () => {
    const resources = new ResourceManager();
    const scene = new THREE.Scene();
    const vmScene = new THREE.Scene();
    const audio = new AudioManager(
      resources,
      SettingsBundleSchema.parse({ audio: { muted: true } }).audio
    );
    const vfx = new VFXPool(scene, resources);
    const projectiles = new ProjectileManager(scene, resources, vfx, audio);
    const weapons = new WeaponSystem(
      vmScene,
      audio,
      vfx,
      projectiles,
      undefined,
      new WeaponViewPresenter(vmScene)
    );
    const input = new InputManager(resources, SettingsBundleSchema.parse({}).input);
    const player = new PlayerController(audio);
    player.spawn(0, 0, 0, 0);
    const collision = new CollisionWorld();
    collision.setTerrainHeightFn(() => 0);
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 300);

    const tick = (): void => {
      weapons.update(1 / 60, input, player, camera, collision, [], [], () => {}, false);
      input.endFrame();
    };

    try {
      const container = vmScene.getObjectByName('viewmodel_container');
      expect(container).toBeDefined();

      input.setVirtualActionState('fire', true);
      tick();
      input.setVirtualActionState('fire', false);
      expect(container?.visible).toBe(true);

      player.alive = false;
      for (let i = 0; i < 10; i++) {
        tick();
        expect(container?.visible).toBe(false);
      }
    } finally {
      weapons.dispose();
      resources.disposeAll();
    }
  });

  it('ends an in-flight burst when the player starts vaulting', () => {
    const h = createHarness();
    try {
      startBurst(h);

      h.player.isVaulting = true;
      h.tick();
      h.player.isVaulting = false;

      for (let i = 0; i < 30; i++) h.tick();
      expect(h.weapons.shotsFired).toBe(2);
    } finally {
      h.cleanup();
    }
  });

  it('ends an in-flight burst when the player starts sprinting', () => {
    const h = createHarness();
    try {
      startBurst(h);

      h.player.isSprinting = true;
      h.tick();
      h.player.isSprinting = false;

      // SMG sprint-to-fire is 0.11 s; 20 ticks covers the lockout plus several cooldowns.
      for (let i = 0; i < 20; i++) h.tick();
      expect(h.weapons.shotsFired).toBe(2);
    } finally {
      h.cleanup();
    }
  });

  it('ends an in-flight burst when the fire mode changes and it is cycled back', () => {
    const h = createHarness();
    try {
      startBurst(h);

      // burst -> auto -> burst: the stale counter must not resume the old burst.
      h.input.triggerVirtualActionPress('fireMode');
      h.tick();
      expect(h.weapons.getActiveFireMode()).toBe('auto');
      h.input.triggerVirtualActionPress('fireMode');
      h.tick();
      expect(h.weapons.getActiveFireMode()).toBe('burst');

      for (let i = 0; i < 10; i++) h.tick();
      expect(h.weapons.shotsFired).toBe(2);
    } finally {
      h.cleanup();
    }
  });

  it('applies scope visibility on the same frame ADS engages and disengages', () => {
    const h = createHarness();
    try {
      h.weapons.selectWeapon('sniper_rifle', true);
      h.tick();
      expect(h.weapons.isScoped).toBe(false);
      expect(h.presenter.lastSetVisible).toBe(true);

      h.input.setVirtualActionState('ads', true);
      h.tick();
      expect(h.weapons.isScoped).toBe(true);
      expect(h.presenter.lastSetVisible).toBe(false);
      expect(h.presenter.lastSyncedVisible).toBe(false);

      h.input.setVirtualActionState('ads', false);
      h.tick();
      expect(h.weapons.isScoped).toBe(false);
      expect(h.presenter.lastSetVisible).toBe(true);
      expect(h.presenter.lastSyncedVisible).toBe(true);
    } finally {
      h.cleanup();
    }
  });

  it('keeps the viewmodel visible in hip fire and hidden in a vehicle', () => {
    const h = createHarness();
    try {
      h.weapons.selectWeapon('assault_rifle', true);

      h.tick();
      expect(h.presenter.lastSetVisible).toBe(true);

      h.tick(1 / 60, true);
      expect(h.presenter.lastSetVisible).toBe(false);

      h.tick();
      expect(h.presenter.lastSetVisible).toBe(true);
    } finally {
      h.cleanup();
    }
  });

  it('records exactly one reload interruption when switching weapons mid-reload', () => {
    const h = createHarness();
    try {
      h.weapons.selectWeapon('assault_rifle', true);
      h.input.setVirtualActionState('fire', true);
      h.tick();
      h.input.setVirtualActionState('fire', false);

      h.input.triggerVirtualActionPress('reload');
      h.tick();
      expect(h.weapons.isReloading).toBe(true);
      for (let i = 0; i < 12; i++) h.tick();
      expect(h.weapons.isReloading).toBe(true);

      h.input.queueWeaponSlot(2);
      h.tick();
      expect(h.weapons.getActiveState().config.id).toBe('smg');

      const history = h.weapons.getAnimationGraph().getInterruptionHistory();
      expect(history).toHaveLength(1);
      expect(history[0].reason).toBe('weapon_switch_cancels_reload');
    } finally {
      h.cleanup();
    }
  });
});
