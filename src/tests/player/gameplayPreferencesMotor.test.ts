import { describe, expect, it } from 'vitest';
import { AudioManager } from '@/src/audio/AudioManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { InputManager } from '@/src/engine/input/InputManager';
import {
  DEFAULT_GAMEPLAY_PREFERENCES,
  type GameplayPreferences,
} from '@/src/gameplay/contracts/GameplayPorts';
import { PlayerController } from '@/src/gameplay/player/PlayerController';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { COLLISION_LAYER } from '@/src/physics/SpatialHash';
import { AudioSettingsSchema } from '@/src/schemas/settings.schema';
import { AGENT_TRAVERSAL_PROFILES } from '@/src/navigation/AgentTraversalProfile';
import { settingsStore } from '@/src/stores/settingsStore';

interface MotorHarness {
  rm: ResourceManager;
  player: PlayerController;
  collision: CollisionWorld;
  input: InputManager;
}

function createMotorHarness(preferences: Partial<GameplayPreferences> = {}): MotorHarness {
  const rm = new ResourceManager();
  const audio = new AudioManager(rm, AudioSettingsSchema.parse({ muted: true }));
  const input = new InputManager(rm, settingsStore.getState().input);
  const collision = new CollisionWorld();
  const player = new PlayerController(audio);

  player.spawn(0, 1.65, 0, 0);
  player.setPreferences({ ...DEFAULT_GAMEPLAY_PREFERENCES, ...preferences });

  return { rm, player, collision, input };
}

function step(h: MotorHarness, steps = 1): void {
  for (let i = 0; i < steps; i++) {
    h.player.update(1 / 60, h.input, h.collision, false, 1.0, 1.0, false);
    h.input.endFrame();
  }
}

describe('gameplay preferences: sprint hold vs toggle', () => {
  it('latches sprint on one press and clears it on the next when holdToSprint is false', () => {
    const h = createMotorHarness({ holdToSprint: false });
    h.input.setVirtualMoveAxes(1, 0);

    h.input.setVirtualActionState('sprint', true);
    step(h);
    expect(h.player.isSprinting).toBe(true);

    // Releasing the key must keep the latched sprint alive.
    h.input.setVirtualActionState('sprint', false);
    step(h, 3);
    expect(h.player.isSprinting).toBe(true);

    // A second press clears it.
    h.input.setVirtualActionState('sprint', true);
    step(h);
    h.input.setVirtualActionState('sprint', false);
    step(h, 2);
    expect(h.player.isSprinting).toBe(false);
  });

  it('sprints only while the key is held when holdToSprint is true', () => {
    const h = createMotorHarness({ holdToSprint: true });
    h.input.setVirtualMoveAxes(1, 0);

    h.input.setVirtualActionState('sprint', true);
    step(h);
    expect(h.player.isSprinting).toBe(true);

    h.input.setVirtualActionState('sprint', false);
    step(h);
    expect(h.player.isSprinting).toBe(false);
  });

  it('latches sprint exactly once when one rendered frame runs two fixed substeps', () => {
    const h = createMotorHarness({ holdToSprint: false });
    h.input.setVirtualMoveAxes(1, 0);

    h.input.setVirtualActionState('sprint', true);
    h.player.update(1 / 60, h.input, h.collision, false, 1.0, 1.0, false);
    h.player.update(1 / 60, h.input, h.collision, false, 1.0, 1.0, false);

    h.input.setVirtualActionState('sprint', false);
    step(h, 2);
    expect(h.player.isSprinting).toBe(true);
  });

  it('does not let a latched sprint override the aiming gate', () => {
    const h = createMotorHarness({ holdToSprint: false });
    h.input.setVirtualMoveAxes(1, 0);
    h.input.setVirtualActionState('sprint', true);
    step(h);
    h.input.setVirtualActionState('sprint', false);
    step(h);
    expect(h.player.isSprinting).toBe(true);

    // ADS is authoritative: the latch survives but must not force the sprint through.
    h.input.setVirtualActionState('ads', true);
    h.player.update(1 / 60, h.input, h.collision, true, 1.0, 1.0, false);
    h.input.endFrame();
    expect(h.player.isSprinting).toBe(false);
  });

  it('clears a latched sprint when the control scheme changes back and forth', () => {
    const h = createMotorHarness({ holdToSprint: false });
    h.input.setVirtualMoveAxes(1, 0);
    h.input.setVirtualActionState('sprint', true);
    step(h);
    h.input.setVirtualActionState('sprint', false);
    step(h);
    expect(h.player.isSprinting).toBe(true);

    h.player.setPreferences({ ...DEFAULT_GAMEPLAY_PREFERENCES, holdToSprint: true });
    step(h);
    h.player.setPreferences({ ...DEFAULT_GAMEPLAY_PREFERENCES, holdToSprint: false });
    step(h, 2);

    expect(h.player.isSprinting).toBe(false);
  });

  it('clears a latched sprint on reset and on death', () => {
    const h = createMotorHarness({ holdToSprint: false });
    h.input.setVirtualMoveAxes(1, 0);
    h.input.setVirtualActionState('sprint', true);
    step(h);
    h.input.setVirtualActionState('sprint', false);
    step(h);
    expect(h.player.isSprinting).toBe(true);

    h.player.reset();
    step(h, 2);
    expect(h.player.isSprinting).toBe(false);

    // Death clears the latch too, so a respawn does not resume the sprint.
    h.input.setVirtualActionState('sprint', true);
    step(h);
    h.input.setVirtualActionState('sprint', false);
    step(h);
    expect(h.player.isSprinting).toBe(true);

    h.player.applyDamage(999, 0, -10, true);
    expect(h.player.alive).toBe(false);
    h.player.spawn(0, 1.65, 0, 0);
    step(h, 2);
    expect(h.player.isSprinting).toBe(false);
  });
});

describe('gameplay preferences: crouch hold vs toggle', () => {
  const crouchedHeight = AGENT_TRAVERSAL_PROFILES.player.crouchedHeight;

  it('crouches only while the key is held when holdToCrouch is true', () => {
    const h = createMotorHarness({ holdToCrouch: true });

    h.input.setVirtualActionState('crouch', true);
    step(h);
    expect(h.player.isCrouching).toBe(true);

    h.input.setVirtualActionState('crouch', false);
    step(h);
    expect(h.player.isCrouching).toBe(false);
  });

  it('toggles crouch on press when holdToCrouch is false (default)', () => {
    const h = createMotorHarness({ holdToCrouch: false });

    h.input.setVirtualActionState('crouch', true);
    step(h);
    h.input.setVirtualActionState('crouch', false);
    step(h, 3);
    expect(h.player.isCrouching).toBe(true);

    h.input.setVirtualActionState('crouch', true);
    step(h);
    h.input.setVirtualActionState('crouch', false);
    step(h, 2);
    expect(h.player.isCrouching).toBe(false);
  });

  it('stays crouched when releasing hold-crouch under a ceiling that blocks standing', () => {
    const h = createMotorHarness({ holdToCrouch: true });

    h.input.setVirtualActionState('crouch', true);
    step(h);
    expect(h.player.isCrouching).toBe(true);
    const crouchedY = h.player.position.y;
    expect(h.player.getActiveCapsuleDimensions().height).toBeCloseTo(crouchedHeight, 5);

    // 1.25 m overhang: fits a 1.15 m crouched capsule, blocks a 1.75 m standing one.
    h.collision.addStaticBox({
      id: 'low_duct',
      minX: -2,
      maxX: 2,
      minY: 1.25,
      maxY: 1.95,
      minZ: -2,
      maxZ: 2,
      layer: COLLISION_LAYER.WORLD,
      tag: 'building_ceiling',
    });

    h.input.setVirtualActionState('crouch', false);
    step(h, 3);
    expect(h.player.isCrouching).toBe(true);
    expect(h.player.getActiveCapsuleDimensions().height).toBeCloseTo(crouchedHeight, 5);
    expect(h.player.position.y).toBeCloseTo(crouchedY, 2);

    // Clearance returns: the released hold must resolve to standing, not a permanent crouch.
    h.collision.clear();
    step(h, 2);
    expect(h.player.isCrouching).toBe(false);
  });

  it('stands on release when hold-crouch is released in the open', () => {
    const h = createMotorHarness({ holdToCrouch: true });

    h.input.setVirtualActionState('crouch', true);
    step(h);
    expect(h.player.isCrouching).toBe(true);

    h.input.setVirtualActionState('crouch', false);
    step(h);
    expect(h.player.isCrouching).toBe(false);
    expect(h.player.getActiveCapsuleDimensions().height).toBeCloseTo(
      AGENT_TRAVERSAL_PROFILES.player.standingHeight,
      5
    );
  });
});
