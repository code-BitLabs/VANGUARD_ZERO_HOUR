import type { InputQueryPort } from '../contracts/GameplayPorts';
import type { ExtendedInputAction } from '@/src/schemas/settings.schema';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
import { ignoreSafely } from '@/src/core/safeIgnore';
import {
  CompactInputFrameSchema,
  ReplayLogSchema,
  type CompactInputFrame,
} from '@/src/schemas/replay.schema';

export type { CompactInputFrame };

export const ACTION_BITS: Record<string, number> = Object.freeze({
  fire: 1 << 0,
  ads: 1 << 1,
  aim: 1 << 1,
  reload: 1 << 2,
  sprint: 1 << 3,
  crouch: 1 << 4,
  jump: 1 << 5,
  interact: 1 << 6,
  melee: 1 << 7,
  grenade: 1 << 8,
  forward: 1 << 9,
  backward: 1 << 10,
  left: 1 << 11,
  right: 1 << 12,
  fireMode: 1 << 13,
  c4: 1 << 14,
  c4Detonate: 1 << 15,
  bombStrike: 1 << 16,
  cycleBomb: 1 << 17,
  strategicNuke: 1 << 18,
  confirmNuke: 1 << 19,
  cancelNuke: 1 << 20,
  vehicleCamera: 1 << 21,
  handbrake: 1 << 22,
  tacticalOverview: 1 << 23,
  soloRecovery: 1 << 24,
  squadOrderFollow: 1 << 25,
  squadOrderHold: 1 << 26,
  squadOrderAssault: 1 << 27,
  squadOrderRegroup: 1 << 28,
  switch_weapon: 1 << 29,
  command_menu: 1 << 30,
});

/**
 * Frozen entries for the fixed-step input masks.
 *
 * `Object.entries(ACTION_BITS)` allocates a new array of 31 pairs on every fixed tick in two call sites.
 * This is computed once at module load so the tick path iterates without allocating.
 */
export const ACTION_BIT_ENTRIES: readonly (readonly [ExtendedInputAction, number])[] = Object.freeze(
  Object.entries(ACTION_BITS).map(
    ([name, bit]) => Object.freeze([name as ExtendedInputAction, bit] as const)
  )
);

/**
 * Deterministic command recording and replay log.
 * Encodes player inputs into delta-compressed fixed-tick frames.
 */
export class InputCommandLog {
  private frames: CompactInputFrame[] = [];

  constructor(
    public readonly seed?: number,
    public readonly difficulty?: Difficulty,
    public readonly deploymentMode?: DeploymentMode
  ) {}

  public recordTick(
    tick: number,
    input: InputQueryPort,
    touchAimFrictionScale = 1.0,
    dt = 1 / 60
  ): CompactInputFrame {
    const move = input.getMoveAxes ? input.getMoveAxes() : { forward: 0, right: 0 };
    const look = input.consumeLookDelta
      ? input.consumeLookDelta(false, touchAimFrictionScale, dt)
      : { yawDelta: 0, pitchDelta: 0 };
    let heldMask = 0;
    let pressedMask = 0;

    for (let i = 0; i < ACTION_BIT_ENTRIES.length; i++) {
      const entry = ACTION_BIT_ENTRIES[i];
      const act = entry[0];
      const bit = entry[1];
      if (input.isActionHeld && input.isActionHeld(act)) {
        heldMask |= bit;
      }
      if (input.wasActionPressed && input.wasActionPressed(act)) {
        pressedMask |= bit;
      }
    }

    const slot = input.consumeQueuedWeaponSlot ? input.consumeQueuedWeaponSlot() : null;
    const veh = input.getVehicleControls
      ? input.getVehicleControls()
      : { gas: 0, brakeReverse: 0, steer: 0, handbrake: false };
    const wheel = input.consumeWheelDelta ? input.consumeWheelDelta() : 0;

    const frame: CompactInputFrame = {
      tick,
      forward: Math.round(move.forward * 1000) / 1000,
      right: Math.round(move.right * 1000) / 1000,
      yawDelta: Math.round(look.yawDelta * 10000) / 10000,
      pitchDelta: Math.round(look.pitchDelta * 10000) / 10000,
      actionsMask: heldMask >>> 0,
      pressedMask: pressedMask >>> 0,
      queuedWeaponSlot: slot,
      vehicleGas: veh.gas !== 0 ? Math.round(veh.gas * 1000) / 1000 : undefined,
      vehicleBrake: veh.brakeReverse !== 0 ? Math.round(veh.brakeReverse * 1000) / 1000 : undefined,
      vehicleSteer: veh.steer !== 0 ? Math.round(veh.steer * 1000) / 1000 : undefined,
      vehicleHandbrake: veh.handbrake ? true : undefined,
      wheelDelta: wheel !== 0 ? wheel : undefined,
    };
    this.frames.push(frame);
    return frame;
  }

  public getFrames(): readonly CompactInputFrame[] {
    return this.frames;
  }

  public serializeJson(): string {
    return JSON.stringify({
      seed: this.seed,
      difficulty: this.difficulty,
      deploymentMode: this.deploymentMode,
      frames: this.frames,
    });
  }

  public static deserializeJson(json: string): InputCommandLog {
    try {
      const parsed = JSON.parse(json);
      if (Array.isArray(parsed)) {
        const validatedFrames = CompactInputFrameSchema.array().safeParse(parsed);
        const log = new InputCommandLog();
        log.frames = validatedFrames.success ? validatedFrames.data : [];
        return log;
      }
      const validatedLog = ReplayLogSchema.safeParse(parsed);
      if (validatedLog.success) {
        const log = new InputCommandLog(
          validatedLog.data.seed,
          validatedLog.data.difficulty,
          validatedLog.data.deploymentMode
        );
        log.frames = [...validatedLog.data.frames];
        return log;
      }
    } catch (error) {
      // A corrupt replay yields an empty log, never a crash; the counter keeps the discard diagnosable.
      ignoreSafely('replay:log-parse', error);
    }
    return new InputCommandLog();
  }

  public clear(): void {
    this.frames.length = 0;
  }
}

/**
 * Headless playback port that satisfies InputQueryPort using recorded CompactInputFrame stream.
 */
export class RecordedInputPort implements InputQueryPort {
  private currentFrame: CompactInputFrame | null = null;
  private prevFrame: CompactInputFrame | null = null;
  private frameIndex = 0;
  private wheelConsumed = false;
  private lookConsumed = false;
  private weaponSlotConsumed = false;

  constructor(private readonly frames: readonly CompactInputFrame[]) {
    if (frames.length > 0) {
      this.currentFrame = frames[0];
    }
  }

  public advanceToTick(tick: number): void {
    while (
      this.frameIndex < this.frames.length &&
      this.frames[this.frameIndex].tick <= tick
    ) {
      this.prevFrame = this.currentFrame;
      this.currentFrame = this.frames[this.frameIndex];
      this.frameIndex++;
      this.wheelConsumed = false;
      this.lookConsumed = false;
      this.weaponSlotConsumed = false;
    }
  }

  public isActionHeld(action: ExtendedInputAction): boolean {
    if (!this.currentFrame) return false;
    const bit = ACTION_BITS[action];
    return bit ? (this.currentFrame.actionsMask & bit) !== 0 : false;
  }

  public wasActionPressed(action: ExtendedInputAction): boolean {
    if (!this.currentFrame) return false;
    const bit = ACTION_BITS[action];
    if (!bit) return false;
    if (this.currentFrame.pressedMask !== undefined) {
      if ((this.currentFrame.pressedMask & bit) !== 0) return true;
    }
    const isHeld = (this.currentFrame.actionsMask & bit) !== 0;
    const wasHeld = this.prevFrame ? (this.prevFrame.actionsMask & bit) !== 0 : false;
    return isHeld && !wasHeld;
  }

  public isKeyHeld(): boolean {
    return false;
  }

  public wasKeyPressed(): boolean {
    return false;
  }

  public isMouseHeld(): boolean {
    return false;
  }

  public wasMousePressed(): boolean {
    return false;
  }

  public hasPendingLookDelta(): boolean {
    if (!this.currentFrame || this.lookConsumed) return false;
    return this.currentFrame.yawDelta !== 0 || this.currentFrame.pitchDelta !== 0;
  }

  public consumeLookDelta(): { yawDelta: number; pitchDelta: number } {
    if (!this.currentFrame || this.lookConsumed) return { yawDelta: 0, pitchDelta: 0 };
    this.lookConsumed = true;
    return {
      yawDelta: this.currentFrame.yawDelta,
      pitchDelta: this.currentFrame.pitchDelta,
    };
  }

  public getMoveAxes(): { forward: number; right: number } {
    if (!this.currentFrame) return { forward: 0, right: 0 };
    return {
      forward: this.currentFrame.forward,
      right: this.currentFrame.right,
    };
  }

  public getVehicleControls(): {
    gas: number;
    brakeReverse: number;
    steer: number;
    handbrake: boolean;
  } {
    if (!this.currentFrame) {
      return { gas: 0, brakeReverse: 0, steer: 0, handbrake: false };
    }
    return {
      gas: this.currentFrame.vehicleGas ?? (this.isActionHeld('forward') ? 1 : 0),
      brakeReverse: this.currentFrame.vehicleBrake ?? (this.isActionHeld('backward') ? 1 : 0),
      steer:
        this.currentFrame.vehicleSteer ??
        (this.isActionHeld('right') ? 1 : this.isActionHeld('left') ? -1 : 0),
      handbrake: this.currentFrame.vehicleHandbrake ?? this.isActionHeld('handbrake'),
    };
  }

  public consumeWheelDelta(): number {
    if (!this.currentFrame || this.wheelConsumed) return 0;
    this.wheelConsumed = true;
    return this.currentFrame.wheelDelta ?? 0;
  }

  public consumeQueuedWeaponSlot(): number | null {
    if (!this.currentFrame || this.weaponSlotConsumed) return null;
    this.weaponSlotConsumed = true;
    return this.currentFrame.queuedWeaponSlot ?? null;
  }
}
