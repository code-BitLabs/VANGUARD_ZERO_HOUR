import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { VFXPool } from '@/src/effects/VFXPool';
import { GameLoop } from '@/src/engine/GameLoop';
import { InputManager } from '@/src/engine/input/InputManager';
import { ProjectileManager } from '@/src/gameplay/combat/ProjectileManager';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { WeaponSystem } from '@/src/gameplay/weapons/WeaponSystem';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { AudioSettingsSchema, type InputSettings } from '@/src/schemas/settings.schema';
import { settingsStore } from '@/src/stores/settingsStore';

interface InputLoopHarness {
  input: InputManager;
  weapons: WeaponSystem;
  player: PlayerController;
  loop: GameLoop;
  /** Counts the frame's vehicle enter/exit edge reads, mirroring GameEngineActionRouter. */
  toggles: { count: number };
  dispose(): void;
}

/**
 * Wires the real frame loop to the real input layer and the real weapon system. `sampleInput` reads
 * the same one-shot edge `GameEngineActionRouter.routeSampleInput` uses for vehicle enter/exit.
 */
function createHarness(inputOverrides: Partial<InputSettings> = {}): InputLoopHarness {
  const resources = new ResourceManager();
  const audio = new AudioManager(resources, AudioSettingsSchema.parse({ muted: true }));
  const scene = new THREE.Scene();
  const vfx = new VFXPool(scene, resources);
  const projectiles = new ProjectileManager(scene, resources, vfx, audio);
  const weapons = new WeaponSystem(scene, audio, vfx, projectiles);
  const player = new PlayerController(audio);
  const camera = new THREE.PerspectiveCamera(78, 16 / 9, 0.1, 500);
  const collision = new CollisionWorld();
  const input = new InputManager(resources, {
    ...settingsStore.getState().input,
    ...inputOverrides,
  });
  const toggles = { count: 0 };

  player.spawn(0, 1.65, 4, 0);

  const loop = new GameLoop({
    sampleInput: () => {
      if (input.wasActionPressed('interact')) toggles.count++;
    },
    fixedStep: (dt) => {
      weapons.update(dt, input, player, camera, collision, [], [], () => {}, false);
      // Gameplay reads held state every substep; this is what forces the gamepad poll path.
      input.isActionHeld('jump');
    },
    endSubstep: () => {
      input.endSubstep();
    },
    endSubsteps: () => {
      input.endFrame();
    },
    updateAnimationAndVfx: () => {},
    updateAudio: () => {},
    render: () => {},
    publishUiSnapshot: () => {},
    onFrameMeasured: () => {},
  });

  return {
    input,
    weapons,
    player,
    loop,
    toggles,
    dispose() {
      weapons.dispose();
      resources.disposeAll();
    },
  };
}

describe('input edges are consumed per fixed substep', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('fires a semi-auto weapon and toggles an action once when one press spans two substeps', () => {
    const h = createHarness();
    h.weapons.selectWeapon('pistol', true);
    h.player.grenades = 2;

    h.input.setVirtualActionState('interact', true);
    h.input.setVirtualActionState('grenade', true);
    h.input.setVirtualActionState('fire', true);

    h.loop.stepFrameForTest(1 / 30); // 33 ms of frame time == two 1/60 fixed substeps

    expect(h.toggles.count).toBe(1);
    expect(h.player.grenades).toBe(1);
    expect(h.weapons.shotsFired).toBe(1);

    h.input.setVirtualActionState('interact', false);
    h.input.setVirtualActionState('grenade', false);
    h.input.setVirtualActionState('fire', false);
    h.loop.stepFrameForTest(1 / 30);

    expect(h.toggles.count).toBe(1);
    expect(h.player.grenades).toBe(1);
    expect(h.weapons.shotsFired).toBe(1);

    h.dispose();
  });

  it('still sees a press on the frame it arrives and keeps the key held across frames', () => {
    const h = createHarness();

    h.input.setVirtualActionState('interact', true);
    h.loop.stepFrameForTest(1 / 60);

    expect(h.toggles.count).toBe(1);
    expect(h.input.isActionHeld('interact')).toBe(true);

    h.loop.stepFrameForTest(1 / 60);
    h.loop.stepFrameForTest(1 / 60);

    expect(h.toggles.count).toBe(1);
    expect(h.input.isActionHeld('interact')).toBe(true);

    h.dispose();
  });

  it('polls the gamepad once per frame even when a frame runs two substeps', () => {
    const getGamepads = vi.fn(() => [null]);
    vi.stubGlobal('navigator', { getGamepads });
    const h = createHarness({ gamepadEnabled: true });

    h.loop.stepFrameForTest(1 / 30); // two substeps
    const twoSubstepPolls = getGamepads.mock.calls.length;

    h.loop.stepFrameForTest(1 / 60); // one substep
    const oneSubstepPolls = getGamepads.mock.calls.length - twoSubstepPolls;

    // Substeps must not add polls: the pad's once-per-frame bookkeeping is untouched by endSubstep.
    expect(twoSubstepPolls).toBe(oneSubstepPolls);

    h.dispose();
  });

  it('keeps gamepad bookkeeping intact when one substep consumes its edges', () => {
    const getGamepads = vi.fn(() => [null]);
    vi.stubGlobal('navigator', { getGamepads });
    const h = createHarness({ gamepadEnabled: true });

    expect(h.input.isActionHeld('jump')).toBe(false);
    expect(getGamepads).toHaveBeenCalledTimes(1);

    h.input.endSubstep();
    expect(h.input.isActionHeld('jump')).toBe(false);
    expect(getGamepads).toHaveBeenCalledTimes(1);

    h.input.endFrame();
    expect(h.input.isActionHeld('jump')).toBe(false);
    expect(getGamepads).toHaveBeenCalledTimes(2);

    h.dispose();
  });
});
