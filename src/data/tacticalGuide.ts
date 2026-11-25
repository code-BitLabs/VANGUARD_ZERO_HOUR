export interface Tier3MechanicCard {
  id: string;
  badge: string;
  title: string;
  summary: string;
  desktopControls: string;
  mobileControls: string;
  tacticalNotes: string[];
}

export const TIER3_MECHANIC_CARDS: readonly Tier3MechanicCard[] = [
  {
    id: 'demolition_protocol',
    badge: 'DEMOLITION',
    title: 'Target-Bound Cache Demolition ([E] / C4)',
    summary:
      'Munitions cache demolition objectives require deliberate charge placement inside the 6.5m demolition zone.',
    desktopControls: 'Approach cache and press [E] Plant Charge, or press [5] C4 -> LMB Place -> [G] Detonate',
    mobileControls: 'Approach cache and tap [INTERACT], or tap [C4] -> [PLACE] -> [DETONATE]',
    tacticalNotes: [
      'Pressing [E] or detonating placed C4 within 6.5m satisfies the demolition objective for full command score.',
      'Destroying a munitions cache from afar with RPGs, grenades, or cannon fire physically ruins the cache and marks the demolition objective as BYPASSED (reduced salvage score).',
      'Standard sabotage targets (AA Radar Relays, Fuel Depots) can be destroyed by any explosive, heavy fire, or [E] sabotage.',
    ],
  },
  {
    id: 'air_defense_lock',
    badge: 'ANTI-AIR',
    title: 'FIM-92X Stinger & Air Threat Interdiction',
    summary:
      'Gunships, transport helicopters, and autonomous drones require dedicated anti-air tracking or heavy ordnance.',
    desktopControls: 'Press [8] FIM-92X Stinger (or [7] RPG-7) -> Hold RMB (ADS) on aircraft for tone lock -> LMB Fire',
    mobileControls: 'Tap [STINGER] or [RPG] on weapon bar -> Hold [ADS] on aircraft -> Tap [FIRE]',
    tacticalNotes: [
      'FIM-92X Stinger missiles lock onto airborne signatures while aiming down sights.',
      'Supply crates across the AO replenish Stinger and RPG-7 rockets during multi-wave air engagements.',
    ],
  },
  {
    id: 'close_air_support',
    badge: 'SUPPORT',
    title: 'A-10 Warthog Close Air Support',
    summary:
      'Requests a low-altitude 30mm GAU-8 strafing run and cluster munition pass along your forward line of sight.',
    desktopControls: 'Aim at target corridor and press [V] Air Strike',
    mobileControls: 'Aim at target corridor and tap [AIR STRIKE] support button',
    tacticalNotes: [
      'Ideal for hardened armor columns, bunker clusters, and dense reinforcement waves.',
      'Subject to tactical cooldown after each sortie.',
    ],
  },
  {
    id: 'trident_strategic',
    badge: 'STRATEGIC',
    title: 'TRIDENT-X Tactical Nuclear Strike',
    summary:
      'Deploys a theater-wide thermonuclear warhead with a 10-second detonation countdown and EMP shockwave.',
    desktopControls: 'Aim at distant target sector and press [N] TRIDENT-X Strike',
    mobileControls: 'Tap [NUKE] strategic button',
    tacticalNotes: [
      'Maintain safe standoff distance (>85m) and seek hard cover before zero-hour detonation.',
      'Caution: Using wide-area ordnance near unplanted munitions caches will bypass precision demolition bonuses.',
    ],
  },
  {
    id: 'armored_vehicles',
    badge: 'ARMOR OPS',
    title: 'IFV / Tank Piloting & Coaxial Weapons',
    summary:
      'Commandeer field-deployed light tanks, armored troop carriers, and recon strike helicopters.',
    desktopControls: '[E] Board / Exit Vehicle · [WASD] Drive · [LMB] Primary Cannon · [F] Coaxial MG · [C] Camera',
    mobileControls: 'Tap [BOARD] near vehicle · Left Stick Drive · [FIRE] Cannon · [COAX] MG · [CAM] View',
    tacticalNotes: [
      'Armored hulls absorb small-arms fire; monitor vehicle hull integrity on the bottom HUD bar.',
      'Disembark before hull integrity reaches 0% to avoid catastrophic cook-off damage.',
    ],
  },
  {
    id: 'mobile_claw_hud',
    badge: 'ERGONOMICS',
    title: 'Adaptive Touch HUD & 3/4-Finger Claw Presets',
    summary:
      'Customize button coordinates, scale, opacity, and rotational-friction aim assist for mobile or tablet play.',
    desktopControls: 'Pause [ESC] -> Settings -> Controls / HUD',
    mobileControls: 'Pause -> Customize Touch HUD (Drag & Pinch Controls, or select 2-Thumb / 3-Finger / 4-Finger Preset)',
    tacticalNotes: [
      'Rotational-friction aim assist slows look sensitivity over hostile silhouettes without snapping.',
      'All custom button placements persist automatically across campaign deployments.',
    ],
  },
];
