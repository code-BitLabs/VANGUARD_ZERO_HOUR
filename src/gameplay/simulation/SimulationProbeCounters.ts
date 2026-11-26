/**
 * Integer-only observation counters for the gated browser E2E probe.
 *
 * They exist because several seams are only observable as "this gameplay call ran N times"
 * (`SoloEncounterDirector.update`, `AirCombatManager.spawnDynamicDrone`). A unit test can spy on the
 * call inside an isolated instance; the assembled game in a browser cannot. These counters are
 * incremented at the exact call site, cost one integer write, and allocate nothing on the tick path.
 *
 * Consumers: the probe reads them; nothing in gameplay branches on them.
 */
export class SimulationProbeCounters {
  /** Number of `SoloEncounterDirector.update` invocations in the current mission. */
  public soloDirectorTicks = 0;
  /** Number of dynamic air units spawned in the current mission. */
  public droneSpawns = 0;

  public reset(): void {
    this.soloDirectorTicks = 0;
    this.droneSpawns = 0;
  }
}
