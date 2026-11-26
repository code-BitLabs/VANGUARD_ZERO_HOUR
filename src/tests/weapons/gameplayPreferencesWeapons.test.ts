import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { InputManager } from '@/src/engine/input/InputManager';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import {
  DEFAULT_GAMEPLAY_PREFERENCES,
  type GameplayPreferences,
} from '@/src/gameplay/contracts/GameplayPorts';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { AudioSettingsSchema } from '@/src/schemas/settings.schema';
import { settingsStore } from '@/src/stores/settingsStore';

interface WeaponsHarness {
  rm: ResourceManager;
  weapons: WeaponSystem;
  player: PlayerController;
  camera: THREE.PerspectiveCamera;
  collision: CollisionWorld;
  input: InputManager;
}

function createWeaponsHarness(preferences: Partial<GameplayPreferences> = {}): WeaponsHarness {
  const rm = new ResourceManager();
  const audio = new AudioManager(rm, AudioSettingsSchema.parse({ muted: true }));
  const scene = new THREE.Scene();
  const vfx = new VFXPool(scene, rm);
  const projectiles = new ProjectileManager(scene, rm, vfx, audio);
  const weapons = new WeaponSystem(scene, audio, vfx, projectiles);
  const player = new PlayerController(audio);
  const camera = new THREE.PerspectiveCamera(78, 16 / 9, 0.1, 500);
  const collision = new CollisionWorld();
  const input = new InputManager(rm, settingsStore.getState().input);

  player.spawn(0, 1.65, 4, 0);
  weapons.setPreferences({ ...DEFAULT_GAMEPLAY_PREFERENCES, ...preferences });

  return { rm, weapons, player, camera, collision, input };
}

/** One fixed substep of the real simulation stage order (player then weapons). */
function step(h: WeaponsHarness): void {
  h.weapons.update(1 / 60, h.input, h.player, h.camera, h.collision, [], [], () => {}, false);
}

describe('gameplay preferences: ADS hold vs toggle', () => {
  it('holds ADS while the aim action is held when holdToAds is true (default)', () => {
    const h = createWeaponsHarness({ holdToAds: true });

    h.input.setVirtualActionState('ads', true);
    step(h);
    expect(h.weapons.isAds).toBe(true);

    h.input.setVirtualActionState('ads', false);
    h.input.endFrame();
    step(h);
    expect(h.weapons.isAds).toBe(false);
  });

  it('latches ADS on one press and releases it on the next when holdToAds is false', () => {
    const h = createWeaponsHarness({ holdToAds: false });

    h.input.setVirtualActionState('ads', true);
    step(h);
    expect(h.weapons.isAds).toBe(true);

    // Releasing the button must not drop out of ADS in toggle mode.
    h.input.endFrame();
    h.input.setVirtualActionState('ads', false);
    step(h);
    expect(h.weapons.isAds).toBe(true);

    // A second press toggles back out.
    h.input.endFrame();
    h.input.setVirtualActionState('ads', true);
    step(h);
    expect(h.weapons.isAds).toBe(false);
  });

  it('toggles ADS exactly once when one rendered frame runs two fixed substeps', () => {
    const h = createWeaponsHarness({ holdToAds: false });

    // 30 fps: sampleInput runs per substep, endFrame only once per rendered frame, so
    // wasActionPressed stays true for both substeps of the same physical press.
    h.input.setVirtualActionState('ads', true);
    step(h);
    step(h);

    expect(h.weapons.isAds).toBe(true);
  });
});

describe('gameplay preferences: ADS latch resets', () => {
  it('drops a latched ADS on weapon switch', () => {
    const h = createWeaponsHarness({ holdToAds: false });
    h.input.setVirtualActionState('ads', true);
    step(h);
    expect(h.weapons.isAds).toBe(true);

    h.weapons.selectWeapon('pistol', true);
    h.input.endFrame();
    h.input.setVirtualActionState('ads', false);
    step(h);

    expect(h.weapons.getActiveWeaponId()).toBe('pistol');
    expect(h.weapons.isAds).toBe(false);
  });

  it('drops a latched ADS on death so it cannot resume after respawn', () => {
    const h = createWeaponsHarness({ holdToAds: false });
    h.input.setVirtualActionState('ads', true);
    step(h);
    expect(h.weapons.isAds).toBe(true);

    h.player.alive = false;
    step(h);
    expect(h.weapons.isAds).toBe(false);

    h.player.alive = true;
    h.input.endFrame();
    h.input.setVirtualActionState('ads', false);
    step(h);
    expect(h.weapons.isAds).toBe(false);
  });
  it('drops a latched ADS when the control scheme changes, even through the engine scratch object', () => {
    const h = createWeaponsHarness({ holdToAds: false });
    h.input.setVirtualActionState('ads', true);
    step(h);
    expect(h.weapons.isAds).toBe(true);

    // The engine mutates one scratch object in place; the mode change must still be detected.
    const scratch = { ...DEFAULT_GAMEPLAY_PREFERENCES, holdToAds: false };
    h.weapons.setPreferences(scratch);
    h.input.setVirtualActionState('ads', false);
    h.input.endFrame();
    step(h);
    expect(h.weapons.isAds).toBe(true);

    scratch.holdToAds = true;
    h.weapons.setPreferences(scratch);
    step(h);
    expect(h.weapons.isAds).toBe(false);

    // Back to toggle mode: the stale latch must not resurrect ADS.
    scratch.holdToAds = false;
    h.weapons.setPreferences(scratch);
    step(h);
    step(h);
    expect(h.weapons.isAds).toBe(false);
  });
});

describe('gameplay preferences: empty magazine handling', () => {
  it('does not auto-reload an empty chamber when autoReloadOnEmpty is false, but honours reload', () => {
    const h = createWeaponsHarness({ autoReloadOnEmpty: false });
    const state = h.weapons.getActiveState();
    state.ammoInMag = 0;
    state.reserveAmmo = 30;

    h.input.setVirtualActionState('fire', true);
    step(h);

    expect(h.weapons.isReloading).toBe(false);
    expect(state.ammoInMag).toBe(0);
    expect(h.weapons.shotsFired).toBe(0);

    h.input.setVirtualActionState('fire', false);
    h.input.endFrame();
    h.input.setVirtualActionState('reload', true);
    step(h);

    expect(h.weapons.isReloading).toBe(true);
  });

  it('still auto-reloads an empty chamber when autoReloadOnEmpty is true (default)', () => {
    const h = createWeaponsHarness({ autoReloadOnEmpty: true });
    const state = h.weapons.getActiveState();
    state.ammoInMag = 0;
    state.reserveAmmo = 30;

    h.input.setVirtualActionState('fire', true);
    step(h);

    expect(h.weapons.isReloading).toBe(true);
  });

  it('switches to the next slot with usable ammo when autoSwitchOnEmpty is true', () => {
    const h = createWeaponsHarness({ autoSwitchOnEmpty: true });
    const emptyState = h.weapons.getActiveState();
    emptyState.ammoInMag = 0;
    emptyState.reserveAmmo = 0;

    h.input.setVirtualActionState('fire', true);
    step(h);

    expect(h.weapons.getActiveWeaponId()).not.toBe('assault_rifle');
    const next = h.weapons.getActiveState();
    expect(next.ammoInMag + next.reserveAmmo).toBeGreaterThan(0);
    expect(h.weapons.isReloading).toBe(false);
  });

  it('does nothing when autoSwitchOnEmpty is true and no slot has ammo', () => {
    const h = createWeaponsHarness({ autoSwitchOnEmpty: true });
    for (const id of h.weapons.getCarriedMissionSlots()) {
      const state = h.weapons.getWeaponState(id);
      if (!state) continue;
      state.ammoInMag = 0;
      state.reserveAmmo = 0;
    }

    h.input.setVirtualActionState('fire', true);
    step(h);
    step(h);

    expect(h.weapons.getActiveWeaponId()).toBe('assault_rifle');
    expect(h.weapons.shotsFired).toBe(0);
    expect(h.weapons.isReloading).toBe(false);
  });

  it('keeps the current weapon when autoSwitchOnEmpty is false (default)', () => {
    const h = createWeaponsHarness({ autoSwitchOnEmpty: false });
    const state = h.weapons.getActiveState();
    state.ammoInMag = 0;
    state.reserveAmmo = 0;

    h.input.setVirtualActionState('fire', true);
    step(h);

    expect(h.weapons.getActiveWeaponId()).toBe('assault_rifle');
  });
});
