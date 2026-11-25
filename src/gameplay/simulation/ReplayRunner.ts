import { InputCommandLog, RecordedInputPort } from './InputCommandLog';
import { SimulationWorld } from './SimulationWorld';

export interface ReplayDigest {
  readonly tickCount: number;
  readonly fnv1aChecksum: number;
  readonly playerFinalPos: { x: number; y: number; z: number };
  readonly playerFinalHealth: number;
  readonly totalKills: number;
}

/**
 * Executes a deterministic headless replay of recorded inputs on a fresh SimulationWorld.
 * Produces an authoritative FNV-1a state digest for regression testing and anti-cheat verification.
 */
export class ReplayRunner {
  public static runDeterministicReplay(
    world: SimulationWorld,
    log: InputCommandLog,
    maxTicks: number = 3600
  ): ReplayDigest {
    world.reset();
    const frames = log.getFrames();
    const port = new RecordedInputPort(frames);

    const totalTicksToRun = Math.min(
      maxTicks,
      frames.length > 0 ? frames[frames.length - 1].tick + 1 : 0
    );

    for (let t = 0; t < totalTicksToRun; t++) {
      port.advanceToTick(t);
      world.stepFixedTick(world.clock.fixedDt, port);
    }

    return {
      tickCount: totalTicksToRun,
      fnv1aChecksum: world.computeStateHash(),
      playerFinalPos: {
        x: Math.round(world.player.position.x * 1000) / 1000,
        y: Math.round(world.player.position.y * 1000) / 1000,
        z: Math.round(world.player.position.z * 1000) / 1000,
      },
      playerFinalHealth: Math.round(world.player.health * 10) / 10,
      totalKills: world.telemetry.getTotalKills(),
    };
  }
}
