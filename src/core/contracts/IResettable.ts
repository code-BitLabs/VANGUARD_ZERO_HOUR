/**
 * Interface Segregation contract for systems, pools, and managers
 * that support state resetting across mission and encounter lifecycles.
 */
export interface IResettable {
  reset(): void;
}
