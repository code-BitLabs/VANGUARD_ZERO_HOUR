export interface WaveProgressionStatus {
  hasActiveWaveObjective: boolean;
  remainingRequiredKills: number;
  aliveEnemies: number;
  shouldSpawnReinforcements: boolean;
  spawnCount: number;
  statusText: string | null;
  waveStatusText: string | null;
}

export interface WaveObjectiveView {
  target: number;
  current: number;
}

export interface WaveProgressionInput {
  activeWave: WaveObjectiveView | null;
  aliveEnemyCount: number;
  elapsedSec: number;
  lastKillTimestampSec: number;
  antiStallCooldownSec: number;
}

export interface WaveProgressionResult {
  status: WaveProgressionStatus;
  antiStallCooldownSec: number;
}

const ANTI_STALL_DELAY_SEC = 10;
const REINFORCEMENT_COOLDOWN_SEC = 8;

/**
 * Pure `eliminate_wave` progression rules: remaining kills, immediate top-up when the
 * sector is under-populated, and anti-stall reinforcement when stragglers linger.
 * Callers own the cooldown value; this function only returns its next value.
 */
export function computeWaveProgression(
  input: WaveProgressionInput,
  consumeCooldown: boolean
): WaveProgressionResult {
  const { activeWave, aliveEnemyCount, elapsedSec, lastKillTimestampSec } = input;

  if (!activeWave) {
    return {
      status: {
        hasActiveWaveObjective: false,
        remainingRequiredKills: 0,
        aliveEnemies: aliveEnemyCount,
        shouldSpawnReinforcements: false,
        spawnCount: 0,
        statusText: null,
        waveStatusText: null,
      },
      antiStallCooldownSec: input.antiStallCooldownSec,
    };
  }

  const remainingRequiredKills = Math.max(0, activeWave.target - activeWave.current);
  const deficit = remainingRequiredKills - aliveEnemyCount;
  const timeSinceKill = elapsedSec - lastKillTimestampSec;

  const needsImmediateTopUp = deficit > 0 && input.antiStallCooldownSec <= 0;
  const needsStallReinforcement =
    aliveEnemyCount < 3 &&
    remainingRequiredKills > 0 &&
    timeSinceKill >= ANTI_STALL_DELAY_SEC &&
    input.antiStallCooldownSec <= 0;

  const shouldSpawn = needsImmediateTopUp || needsStallReinforcement;
  const spawnCount = shouldSpawn ? Math.max(2, Math.min(5, Math.max(deficit, 3))) : 0;

  const nextCooldown =
    shouldSpawn && consumeCooldown ? REINFORCEMENT_COOLDOWN_SEC : input.antiStallCooldownSec;

  const statusText = shouldSpawn
    ? `REINFORCEMENTS DEPLOYING (+${spawnCount}) — HOSTILES REMAINING: ${remainingRequiredKills} (${aliveEnemyCount} ACTIVE IN SECTOR)`
    : `HOSTILES REMAINING: ${remainingRequiredKills} (${aliveEnemyCount} ACTIVE IN SECTOR)`;

  return {
    status: {
      hasActiveWaveObjective: true,
      remainingRequiredKills,
      aliveEnemies: aliveEnemyCount,
      shouldSpawnReinforcements: shouldSpawn,
      spawnCount,
      statusText,
      waveStatusText: statusText,
    },
    antiStallCooldownSec: nextCooldown,
  };
}
