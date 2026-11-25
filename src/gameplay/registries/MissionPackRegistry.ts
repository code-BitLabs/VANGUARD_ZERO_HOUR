import type { IResettable } from '@/src/core/contracts/IResettable';
import { MISSION_CATALOG } from '@/src/data/missions';
import type { MissionConfig, MissionObjectiveConfig } from '@/src/schemas/mission.schema';
import {
  MissionDefinition,
  MissionPackDefinition,
  MissionPackDefinitionSchema,
} from '@/src/schemas/contentRegistry.schema';

/**
 * Open Content Registry for campaign missions and modular mission packs.
 */
export class MissionPackRegistry implements IResettable {
  private readonly packs = new Map<string, MissionPackDefinition>();
  private readonly missionLookup = new Map<string, MissionDefinition>();

  constructor() {
    this.seedDefaultMissions();
  }

  private seedDefaultMissions(): void {
    const defaultMissions: MissionDefinition[] = MISSION_CATALOG.map((m: MissionConfig) => ({
      id: m.missionKey,
      title: m.title,
      subtitle: m.subtitle,
      theater: m.mapName,
      mapId: m.mapId,
      briefing: [m.briefing],
      recommendedLoadout: m.recommendedLoadout ?? [],
      objectives: m.objectives.map((o: MissionObjectiveConfig) => ({
        id: o.id,
        title: o.title,
        description: o.description,
        type: o.type,
        targetCount: o.targetCount,
        markerPos: o.markerPos,
        targetAirUnitTypes: o.targetAirUnitTypes,
        isOptional: o.isOptional,
        stageIndex: o.stageIndex,
        stageTitle: o.stageTitle,
        prerequisiteIds: o.prerequisiteIds,
        demolitionPolicy: o.demolitionPolicy,
        demolitionZoneRadius: o.demolitionZoneRadius,
        bonusScore: o.bonusScore,
        bypassScore: o.bypassScore,
      })),
    }));

    const corePack: MissionPackDefinition = {
      metadata: {
        id: 'core_campaign_pack',
        name: 'Vanguard Zero Hour: Core Campaign',
        version: '1.0.0',
        author: 'Vanguard Command',
        description: 'Authoritative 9-mission tactical military campaign theater.',
        dependencies: [],
      },
      missions: defaultMissions,
    };

    this.registerPack(corePack);
  }

  public registerPack(pack: MissionPackDefinition): void {
    const validated = MissionPackDefinitionSchema.parse(pack);
    this.packs.set(validated.metadata.id, validated);
    for (const mission of validated.missions) {
      this.missionLookup.set(mission.id, mission);
    }
  }

  public unregisterPack(packId: string): boolean {
    const pack = this.packs.get(packId);
    if (!pack) return false;
    for (const mission of pack.missions) {
      this.missionLookup.delete(mission.id);
    }
    return this.packs.delete(packId);
  }

  public getPack(packId: string): MissionPackDefinition | undefined {
    return this.packs.get(packId);
  }

  public getMission(missionId: string): MissionDefinition | undefined {
    return this.missionLookup.get(missionId);
  }

  public getAllPacks(): readonly MissionPackDefinition[] {
    return Array.from(this.packs.values());
  }

  public getAllMissions(): readonly MissionDefinition[] {
    return Array.from(this.missionLookup.values());
  }

  public reset(): void {
    this.packs.clear();
    this.missionLookup.clear();
    this.seedDefaultMissions();
  }
}

export function createDefaultMissionPackRegistry(): MissionPackRegistry {
  return new MissionPackRegistry();
}
