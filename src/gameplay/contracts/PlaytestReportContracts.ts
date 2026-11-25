import type { Difficulty, MissionGrade } from '@/src/schemas/common.schema';
import type { ReplayModifierId } from '@/src/data/challenges';

export interface BoundedDeathSample {
  elapsedSec: number;
  x: number;
  y: number;
  z: number;
  attackerArchetype: string;
  weaponLabel: string;
}

export interface PlaytestFrictionFinding {
  code: string;
  severity: 'info' | 'warning' | 'critical';
  area: 'squad' | 'economy' | 'pacing' | 'combat';
  summary: string;
  recommendation: string;
}

export interface PlaytestExperienceReport {
  schemaVersion: 'stage8_local_playtest_v2';
  privacyNotice: 'Local-only anonymous gameplay metrics; never transmitted externally.';
  missionId: number;
  difficulty: Difficulty;
  activeModifiers: ReplayModifierId[];
  outcome: 'victory' | 'defeat' | 'abandoned';
  grade: MissionGrade | 'F';
  durationSec: number;
  timeFirstDetectionSec: number | null;
  timeFirstDamageSec: number | null;
  timeFirstKillSec: number | null;
  kills: number;
  headshots: number;
  playerAccuracyPct: number;
  deathsCount: number;
  deathLocations: BoundedDeathSample[];
  ammoExhaustionEvents: number;
  resupplyStationsUsed: number;
  healthPickupsCollected: number;
  vehicleUsageSec: number;
  extractionAttempts: number;
  optionalObjectivesCompleted: number;
  checkpointRestarts: number;
  objectiveCompletedAtSec: Record<string, number | null>;
  killsByWeapon: Record<string, number>;
  damageByDomain: { ground: number; air: number; vehicle: number };
  squadCommandsIssued: number;
  squadCommandBreakdown: Record<string, number>;
  avgCommandLatencyMs: number;
  maxCommandLatencyMs: number;
  squadDownedEvents: number;
  squadMiaEvents: number;
  operatorRescuesByMedic: number;
  operatorRescuesByPlayer: number;
  formationTimeSec: Record<string, number>;
  encounterStageDurationsSec: Record<string, number>;
  frictionFindings?: PlaytestFrictionFinding[];
}
