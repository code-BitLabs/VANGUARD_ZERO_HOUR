import type { InputQueryPort } from '@/src/gameplay/contracts/GameplayPorts';
import type {
  PlayerInputFrame,
} from '@/src/gameplay/contracts/SimulationContracts';
import type { ExtendedInputAction } from '@/src/schemas/settings.schema';
import { ACTION_BIT_ENTRIES, ACTION_BITS } from '@/src/gameplay/simulation/InputCommandLog';

/**
 * Normalizes live raw/virtual inputs into an immutable PlayerInputFrame once per fixed tick.
 * Enforces rising-edge bitmask computation and decouples simulation systems from DOM/WebGL input objects.
 */
export class InputActionRouter {
  private prevHeldMask = 0;

  public sampleInputFrame(
    tick: number,
    input: InputQueryPort,
    touchAimFrictionScale = 1.0,
    dt = 1 / 60,
    isAds = false
  ): PlayerInputFrame {
    const move = input.getMoveAxes();
    const look = input.consumeLookDelta(isAds, touchAimFrictionScale, dt);
    const vehicle = input.getVehicleControls();
    const queuedSlot = input.consumeQueuedWeaponSlot();
    const wheelDelta = input.consumeWheelDelta();

    let heldMask = 0;
    let pressedMask = 0;

    for (let i = 0; i < ACTION_BIT_ENTRIES.length; i++) {
      const entry = ACTION_BIT_ENTRIES[i];
      const act = entry[0];
      const bit = entry[1];
      if (input.isActionHeld(act)) {
        heldMask |= bit;
      }
      if (input.wasActionPressed(act)) {
        pressedMask |= bit;
      }
    }

    // Combine explicit wasActionPressed with edge detection against previous frame
    const risingEdge = (heldMask & ~this.prevHeldMask) >>> 0;
    pressedMask = (pressedMask | risingEdge) >>> 0;
    this.prevHeldMask = heldMask;

    return {
      tick,
      forward: move.forward,
      right: move.right,
      lookYawDelta: look.yawDelta,
      lookPitchDelta: look.pitchDelta,
      actionsHeldMask: heldMask >>> 0,
      actionsPressedMask: pressedMask >>> 0,
      queuedWeaponSlot: queuedSlot,
      vehicleControls: {
        gas: vehicle.gas,
        brakeReverse: vehicle.brakeReverse,
        steer: vehicle.steer,
        handbrake: vehicle.handbrake,
      },
      wheelDelta: wheelDelta !== 0 ? wheelDelta : undefined,
    };
  }

  public reset(): void {
    this.prevHeldMask = 0;
  }
}

/**
 * Adapter that satisfies InputQueryPort by reading from a discrete PlayerInputFrame.
 * Provides 1-shot consumption of look, wheel, and queued weapon slot per tick.
 */
export class InputFrameQueryAdapter implements InputQueryPort {
  private frame: PlayerInputFrame | null = null;
  private wheelConsumed = false;
  private lookConsumed = false;
  private weaponSlotConsumed = false;

  public setFrame(frame: PlayerInputFrame): void {
    this.frame = frame;
    this.wheelConsumed = false;
    this.lookConsumed = false;
    this.weaponSlotConsumed = false;
  }

  public get currentFrame(): PlayerInputFrame | null {
    return this.frame;
  }

  public isActionHeld(action: ExtendedInputAction): boolean {
    if (!this.frame) return false;
    const bit = ACTION_BITS[action];
    return bit ? (this.frame.actionsHeldMask & bit) !== 0 : false;
  }

  public wasActionPressed(action: ExtendedInputAction): boolean {
    if (!this.frame) return false;
    const bit = ACTION_BITS[action];
    return bit ? (this.frame.actionsPressedMask & bit) !== 0 : false;
  }

  public hasPendingLookDelta(): boolean {
    if (!this.frame || this.lookConsumed) return false;
    return this.frame.lookYawDelta !== 0 || this.frame.lookPitchDelta !== 0;
  }

  public hadManualLookInput(): boolean {
    if (!this.frame) return false;
    return this.frame.lookYawDelta !== 0 || this.frame.lookPitchDelta !== 0;
  }

  public consumeLookDelta(): { yawDelta: number; pitchDelta: number } {
    if (!this.frame || this.lookConsumed) return { yawDelta: 0, pitchDelta: 0 };
    this.lookConsumed = true;
    return {
      yawDelta: this.frame.lookYawDelta,
      pitchDelta: this.frame.lookPitchDelta,
    };
  }

  public getMoveAxes(): { forward: number; right: number } {
    if (!this.frame) return { forward: 0, right: 0 };
    return { forward: this.frame.forward, right: this.frame.right };
  }

  public getVehicleControls(): {
    gas: number;
    brakeReverse: number;
    steer: number;
    handbrake: boolean;
  } {
    if (!this.frame?.vehicleControls) {
      return {
        gas: this.isActionHeld('forward') ? 1 : 0,
        brakeReverse: this.isActionHeld('backward') ? 1 : 0,
        steer: this.isActionHeld('right') ? 1 : (this.isActionHeld('left') ? -1 : 0),
        handbrake: this.isActionHeld('handbrake'),
      };
    }
    return this.frame.vehicleControls;
  }

  public consumeWheelDelta(): number {
    if (!this.frame || this.wheelConsumed) return 0;
    this.wheelConsumed = true;
    return this.frame.wheelDelta ?? 0;
  }

  public consumeQueuedWeaponSlot(): number | null {
    if (!this.frame || this.weaponSlotConsumed) return null;
    this.weaponSlotConsumed = true;
    return this.frame.queuedWeaponSlot ?? null;
  }
}
