import type { InputQueryPort } from '../contracts/GameplayPorts';
import type { ExtendedInputAction } from '@/src/schemas/settings.schema';
import type { Difficulty } from '@/src/schemas/common.schema';
import type { DeploymentMode } from '@/src/schemas/campaign.schema';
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
  switch_weapon: 1 << 8,
  grenade: 1 << 9,
  command_menu: 1 << 10,
  tactical_ping: 1 << 11,
  pause: 1 << 12,
});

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
    touchAimFrictionScale: number = 1.0,
    dt: number = 1 / 60
  ): CompactInputFrame {
    const move = input.getMoveAxes();
    const look = input.consumeLookDelta(false, touchAimFrictionScale, dt);
    let mask = 0;
    for (const [actionName, bit] of Object.entries(ACTION_BITS)) {
      if (input.isActionHeld(actionName as ExtendedInputAction)) {
        mask |= bit;
      }
    }
    const slot = input.consumeQueuedWeaponSlot();
    const frame: CompactInputFrame = {
      tick,
      forward: Math.round(move.forward * 1000) / 1000,
      right: Math.round(move.right * 1000) / 1000,
      yawDelta: Math.round(look.yawDelta * 10000) / 10000,
      pitchDelta: Math.round(look.pitchDelta * 10000) / 10000,
      actionsMask: mask,
      queuedWeaponSlot: slot,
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
    } catch {
      // Malformed JSON fallback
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
  private frameIndex = 0;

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
      this.currentFrame = this.frames[this.frameIndex];
      this.frameIndex++;
    }
  }

  public isActionHeld(action: ExtendedInputAction): boolean {
    if (!this.currentFrame) return false;
    const bit = ACTION_BITS[action];
    return bit ? (this.currentFrame.actionsMask & bit) !== 0 : false;
  }

  public wasActionPressed(action: ExtendedInputAction): boolean {
    return this.isActionHeld(action);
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
    if (!this.currentFrame) return false;
    return this.currentFrame.yawDelta !== 0 || this.currentFrame.pitchDelta !== 0;
  }

  public consumeLookDelta(): { yawDelta: number; pitchDelta: number } {
    if (!this.currentFrame) return { yawDelta: 0, pitchDelta: 0 };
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
    return {
      gas: 0,
      brakeReverse: 0,
      steer: 0,
      handbrake: false,
    };
  }

  public consumeWheelDelta(): number {
    return 0;
  }

  public consumeQueuedWeaponSlot(): number | null {
    return this.currentFrame?.queuedWeaponSlot ?? null;
  }
}
