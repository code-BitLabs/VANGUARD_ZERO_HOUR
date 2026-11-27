/**
 * NON-GATING diagnostic: fixed-tick heap allocation drift of the composed simulation world.
 *
 * This exists to make a claim measurable rather than asserted. It is deliberately **not** part of
 * `bun run verify` or any CI gate: V8's `heapUsed` moves with GC timing, so a single run is not a
 * pass/fail signal. Run it a few times and compare; treat a consistent sign and magnitude across runs
 * as the signal, and treat a single number as noise.
 *
 * Usage:
 *   bun run measure:tick-alloc
 *   bun scripts/measure-tick-alloc.ts
 *
 * It builds the real composed stack (`createSimulationStack` via the composition harness), spawns a
 * small squad, warms up for WARMUP_TICKS so one-time allocation (lazy singletons, caches, first-pass
 * JIT bookkeeping) is out of the window, records `heapUsed`, runs MEASURED_TICKS and reports the
 * delta per tick. A low-damage grenade detonates every GRENADE_INTERVAL_TICKS so the combat damage
 * path — including `ExplosionDamageMediator` — actually runs during the measured window.
 */
import process from 'node:process';
import { buildComposedWorld } from '@/src/tests/composition/SimulationCompositionHarness';
import type { ExplosionEvent } from '@/src/gameplay/combat/ProjectileManager';

const FIXED_DT = 1 / 60;
const WARMUP_TICKS = 600;
const MEASURED_TICKS = 3000;
const GRENADE_INTERVAL_TICKS = 30;
const SQUAD_SIZE = 8;
/**
 * Low enough that the squad survives the whole measured window: a dead squad would stop exercising
 * blast enumeration halfway through and silently shrink the workload being measured.
 */
const GRENADE_DAMAGE = 8;
const GRENADE_RADIUS = 6;

function diagnosticGrenade(x: number, y: number, z: number): ExplosionEvent {
  return {
    explosiveId: 'grenade_shell',
    category: 'grenade',
    x,
    y,
    z,
    innerRadius: 1.5,
    radius: GRENADE_RADIUS,
    damage: GRENADE_DAMAGE,
    falloffExponent: 1.3,
    vehicleDamageMultiplier: 1.2,
    destructionPower: 1.3,
    fromPlayer: true,
    sourceUnitId: 'player',
    sourceSquadId: 'player',
    sourceDomain: 'ground',
  };
}

function heapUsedBytes(): number {
  return process.memoryUsage().heapUsed;
}

function mib(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

const composed = buildComposedWorld({ deploymentMode: 'solo' });
const world = composed.world;

world.enemies.spawnWave(
  'infantry',
  SQUAD_SIZE,
  { x: 0, y: 0, z: 0 },
  3,
  world.collisionWorld,
  'mission:diagnostic',
  'sq_diagnostic'
);

/** One fixed tick; every GRENADE_INTERVAL_TICKS also routes a blast through the damage chain. */
function runTick(tickIndex: number): void {
  if (tickIndex % GRENADE_INTERVAL_TICKS === 0) {
    world.combatDamage.handleExplosionEvent(diagnosticGrenade(0, 0, 0));
  }
  world.stepFixedTick(FIXED_DT);
}

for (let i = 0; i < WARMUP_TICKS; i++) {
  runTick(i);
}

const beforeBytes = heapUsedBytes();
for (let i = 0; i < MEASURED_TICKS; i++) {
  runTick(WARMUP_TICKS + i);
}
const afterBytes = heapUsedBytes();

const deltaBytes = afterBytes - beforeBytes;
const perTickBytes = deltaBytes / MEASURED_TICKS;

console.log('tick allocation diagnostic (non-gating)');
console.log(`  world:            composed stack, ${SQUAD_SIZE} hostiles, blast every ${GRENADE_INTERVAL_TICKS} ticks`);
console.log(`  warmup:           ${WARMUP_TICKS} ticks`);
console.log(`  measured:         ${MEASURED_TICKS} ticks`);
console.log(`  heapUsed before:  ${mib(beforeBytes)}`);
console.log(`  heapUsed after:   ${mib(afterBytes)}`);
console.log(`  delta:            ${deltaBytes} bytes (${perTickBytes.toFixed(2)} bytes/tick)`);
console.log('  note: heapUsed includes GC timing noise; compare runs, do not gate on one number.');

composed.dispose();
