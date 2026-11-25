import { HudSnapshot } from '@/src/schemas/events.schema';

export type ObjectiveItem = HudSnapshot['objectives'][number];

export function pickActiveObjective(objectives: ObjectiveItem[]): ObjectiveItem | null {
  return (
    objectives.find((o) => !o.completed && o.status === 'active') ??
    objectives.find((o) => !o.completed) ??
    objectives[objectives.length - 1] ??
    null
  );
}

export function calcObjectiveDistance(o: ObjectiveItem, playerX: number, playerZ: number): number | null {
  if (o.completed || !o.markerPos) return null;
  return Math.round(Math.hypot(o.markerPos.x - playerX, o.markerPos.z - playerZ));
}
