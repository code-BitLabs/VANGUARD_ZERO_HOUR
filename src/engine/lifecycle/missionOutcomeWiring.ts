export interface MissionDefeatTarget {
  recordDefeat(): void;
}

/**
 * Defeat must be latched on the director before the debrief runs, so the debrief reads one
 * authoritative outcome. This ordering used to live in two unrelated call sites.
 */
export function dispatchMissionDefeat(
  missionDirector: MissionDefeatTarget | null,
  completeMission: (victory: boolean) => void
): void {
  missionDirector?.recordDefeat();
  completeMission(false);
}
