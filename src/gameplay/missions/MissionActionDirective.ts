import type {
  DemolitionPolicy,
  ObjectiveActionMetadata,
  ObjectiveType,
} from '@/src/schemas/mission.schema';

export interface MissionDirectiveObjective {
  title: string;
  type: ObjectiveType;
  target: number;
  current: number;
  stageIndex: number;
  demolitionPolicy: DemolitionPolicy;
  actionMeta?: ObjectiveActionMetadata;
}

export interface MissionDirectiveInput {
  objective: MissionDirectiveObjective;
  totalStages: number;
  inputDevice: 'touch' | 'keyboard';
  inVehicle: boolean;
  rpgEquipped: boolean;
}

/**
 * Pure "what do I do next" directive text from the active objective and live context.
 * Device-specific key glyphs live here; no mission state is mutated.
 */
export function buildActiveActionDirective(input: MissionDirectiveInput): string | null {
  const { objective: active, totalStages, inVehicle, rpgEquipped } = input;
  const remaining = Math.max(0, active.target - active.current);
  const isTouch = input.inputDevice === 'touch';
  const meta = active.actionMeta;
  const targetName = meta?.targetLabel || active.title;
  const stage = active.stageIndex;

  if (active.type === 'vehicle_extract' || meta?.actionKind === 'reach_extraction') {
    if (inVehicle) {
      return isTouch
        ? `NEXT ACTION: [${stage}/${totalStages}] Hold GAS and steer to the green ${targetName} marker`
        : `NEXT ACTION: [${stage}/${totalStages}] Hold [W] to drive into the green ${targetName} beacon`;
    }
    return isTouch
      ? `NEXT ACTION: [${stage}/${totalStages}] Sprint or tap [USE] near a truck to drive into the ${targetName}`
      : `NEXT ACTION: [${stage}/${totalStages}] Sprint or press [E] to board a vehicle and reach the ${targetName}`;
  }

  if (meta?.actionKind === 'destroy_convoy' || active.type === 'convoy_intercept') {
    if (inVehicle) {
      return isTouch
        ? `NEXT ACTION: [${stage}/${totalStages}] Pursue convoy (${remaining} left) — tap [FIRE] turret or exit & use [RPG]`
        : `NEXT ACTION: [${stage}/${totalStages}] Pursue convoy (${remaining} left) — [LMB] fire roof turret or use [7] RPG`;
    }
    return isTouch
      ? `NEXT ACTION: [${stage}/${totalStages}] Destroy ${remaining} ${targetName} — tap [RPG] button or [USE] to board Strike Jeep`
      : `NEXT ACTION: [${stage}/${totalStages}] Destroy ${remaining} ${targetName} — press [7] for RPG-7V or [E] to board Strike Jeep`;
  }

  if (
    active.type === 'plant_charge' ||
    active.demolitionPolicy === 'charge_or_c4_only' ||
    meta?.actionKind === 'plant_charge'
  ) {
    return isTouch
      ? `NEXT ACTION: [${stage}/${totalStages}] Approach ${targetName} (${remaining} left) and tap [USE] to plant charge or detonate [C4]`
      : `NEXT ACTION: [${stage}/${totalStages}] Approach ${targetName} (${remaining} left) and press [E] to plant charge or detonate [C] C4`;
  }

  if (meta?.actionKind === 'sabotage_or_shoot' || active.type === 'destroy_targets') {
    return isTouch
      ? `NEXT ACTION: [${stage}/${totalStages}] Destroy ${remaining} ${targetName} — shoot, tap [RPG], or tap [USE] at close range`
      : `NEXT ACTION: [${stage}/${totalStages}] Destroy ${remaining} ${targetName} — shoot, press [7] RPG, or press [E] up close`;
  }

  if (
    meta?.actionKind === 'lock_and_destroy_aircraft' ||
    meta?.actionKind === 'destroy_aircraft' ||
    active.type === 'air_defense'
  ) {
    if (rpgEquipped) {
      return isTouch
        ? `NEXT ACTION: [${stage}/${totalStages}] Lead target and tap [FIRE] to launch RPG at ${targetName} (${remaining} left)`
        : `NEXT ACTION: [${stage}/${totalStages}] Lead target and press [LMB] to fire RPG at ${targetName} (${remaining} left)`;
    }
    return isTouch
      ? `NEXT ACTION: [${stage}/${totalStages}] Tap [RPG] or [8] Guided Launcher to shoot down ${remaining} ${targetName}`
      : `NEXT ACTION: [${stage}/${totalStages}] Press [7] RPG-7V or [8] Guided Missile (hold RMB to lock) to down ${remaining} ${targetName}`;
  }

  return isTouch
    ? `NEXT ACTION: [STAGE ${stage}/${totalStages}] Follow diamond HUD markers and eliminate ${remaining} ${targetName}`
    : `NEXT ACTION: [STAGE ${stage}/${totalStages}] Follow diamond HUD markers and eliminate ${remaining} ${targetName} ([LMB] Fire / [RMB] Aim)`;
}
