import type { ControlBindings } from '@/src/schemas/settings.schema';

/** Player-facing names for every remappable control action. */
export const BINDING_LABELS: ReadonlyArray<{ key: keyof ControlBindings; label: string }> = [
  { key: 'forward', label: 'Move Forward / Vehicle Gas' },
  { key: 'backward', label: 'Move Backward / Vehicle Brake & Reverse' },
  { key: 'left', label: 'Strafe Left / Steer Left' },
  { key: 'right', label: 'Strafe Right / Steer Right' },
  { key: 'sprint', label: 'Sprint' },
  { key: 'jump', label: 'Jump' },
  { key: 'handbrake', label: 'Vehicle Handbrake / Drift' },
  { key: 'crouch', label: 'Crouch / Slide' },
  { key: 'reload', label: 'Reload' },
  { key: 'interact', label: 'Interact / Enter & Exit Vehicle' },
  { key: 'vehicleCamera', label: 'Cycle Vehicle Camera' },
  { key: 'grenade', label: 'Throw Grenade' },
  { key: 'fireMode', label: 'Cycle Fire Mode' },
  { key: 'c4', label: 'Place / Detonate C4' },
  { key: 'bombStrike', label: 'Call Bomb Strike ([Shift]+Cycle)' },
  { key: 'strategicNuke', label: 'Strategic Strike Request' },
  { key: 'tacticalOverview', label: 'Tactical Overview & Cursor Toggle' },
];

const LABEL_BY_ACTION = new Map<keyof ControlBindings, string>(
  BINDING_LABELS.map(({ key, label }) => [key, label])
);

/** Resolves an action id to its player-facing label, falling back to the raw id. */
export function keybindLabel(action: keyof ControlBindings): string {
  return LABEL_BY_ACTION.get(action) ?? action;
}
