export { MetricTile } from './MetricTile';

// Re-export all modular debug tab components from ./tabs/
export { PhysicsDebugTab } from './tabs/DebugPhysicsTab';
export { EnemyAiDebugTab, SquadDebugTab } from './tabs/DebugAiAndSquadTabs';
export { CombatDebugTab, BallisticsDebugTab, ExplosivesDebugTab } from './tabs/DebugCombatTabs';
export { MovementDebugTab, FlightDebugTab } from './tabs/DebugMovementFlightTabs';
export {
  OverviewDebugTab,
  PerformanceDebugTab,
  ResourcesDebugTab,
  TimelineDebugTab,
  WarningsDebugTab,
} from './tabs/DebugTelemetryTabs';
export { ExportDebugTab } from './tabs/DebugExportTab';
