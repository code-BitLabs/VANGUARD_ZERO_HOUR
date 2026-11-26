import type { SimulationWorld } from '@/src/gameplay/simulation/SimulationWorld';

/**
 * The simulation systems the composition factories wire to presentation and input.
 *
 * Declared once, as a `Pick` of the simulation aggregate, so call sites pass one reference while the
 * set of systems they may touch stays explicit and reviewable. This is a composition contract, not a
 * service locator: nothing outside `src/engine/composition/` accepts it.
 */
export type SimulationSystems = Pick<
  SimulationWorld,
  | 'player'
  | 'weapons'
  | 'enemies'
  | 'vehicles'
  | 'airCombat'
  | 'explosives'
  | 'destruction'
  | 'healthPickups'
  | 'sustainment'
  | 'friendlySquad'
  | 'cargoLifts'
  | 'combatFeedback'
  | 'combatDamage'
  | 'coordinator'
  | 'telemetry'
  | 'ballistics'
  | 'projectiles'
  | 'clock'
  | 'rng'
  | 'collisionWorld'
  | 'cameraPose'
  | 'prevCameraPose'
>;
