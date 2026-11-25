import {
  CampaignEvent,
  CampaignEventId,
  CampaignLedger,
} from '@/src/schemas/campaign.schema';
import { computeDeterministicHash } from '@/src/core/hashing/deterministicHash';

export interface CampaignEventDraft {
  eventId: CampaignEventId;
  missionId: number;
  outcome: 'achieved' | 'failed' | 'bypassed';
  operatorId?: string;
  summary: string;
}

export function buildEventPayloadHash(draft: CampaignEventDraft): string {
  return computeDeterministicHash(
    `${draft.missionId}|${draft.eventId}|${draft.outcome}|${draft.operatorId ?? ''}`
  );
}

/**
 * Synthesizes canonical baseline events for legacy saves that already have completed missions
 * so returning Stage 1–6 players immediately see coherent campaign history without resets.
 */
export function synthesizeLegacyCampaignLedger(
  completedMissionIds: readonly number[]
): CampaignLedger {
  const sorted = Array.from(new Set(completedMissionIds))
    .filter((id) => id >= 1 && id <= 5)
    .sort((a, b) => a - b);

  const events: CampaignEvent[] = [];
  let seq = 1;

  const defaultsByMission: Record<number, CampaignEventDraft[]> = {
    1: [
      {
        eventId: 'op1_comms_destroyed',
        missionId: 1,
        outcome: 'achieved',
        summary: 'Urban AA relay communications neutralized during Operation Iron Dawn.',
      },
    ],
    2: [
      {
        eventId: 'op2_convoy_neutralized',
        missionId: 2,
        outcome: 'achieved',
        summary: 'Highway 14 armored convoy intercepted during Operation Red Dust.',
      },
    ],
    3: [
      {
        eventId: 'op3_radar_network_disabled',
        missionId: 3,
        outcome: 'achieved',
        summary: 'Midnight air-defense radar grid disabled during Operation Nightfall.',
      },
    ],
    4: [
      {
        eventId: 'op4_river_watchtowers_cleared',
        missionId: 4,
        outcome: 'achieved',
        summary: 'River crossing watchtowers cleared during Operation Viper Canopy.',
      },
    ],
    5: [
      {
        eventId: 'op5_command_core_neutralized',
        missionId: 5,
        outcome: 'achieved',
        summary: 'Blackout fortress command core neutralized.',
      },
    ],
  };

  for (const mId of sorted) {
    const drafts = defaultsByMission[mId] ?? [];
    for (const d of drafts) {
      events.push({
        sequence: seq++,
        eventId: d.eventId,
        missionId: d.missionId,
        category: 'canonical',
        schemaVersion: 1,
        outcome: d.outcome,
        summary: d.summary,
        payloadHash: buildEventPayloadHash(d),
        synthesizedFromLegacySave: true,
      });
    }
  }

  return {
    nextSequence: seq,
    events,
    timelineRevision: 1,
    shiftedDownstreamMissions: [],
  };
}
