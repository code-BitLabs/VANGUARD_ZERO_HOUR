import { describe, expect, it } from 'vitest';
import { MissionRuntimeState } from '@/src/engine/missions/MissionRuntimeState';

describe('MissionRuntimeState', () => {
  it('derives modifier effects from the modifier list', () => {
    const state = new MissionRuntimeState();
    state.setModifiers(['hardcore' as never]);
    expect(state.modifiers).toEqual(['hardcore']);
    expect(state.modifierEffects).toBeTypeOf('object');
  });

  it('resets every run field for a new mission', () => {
    const state = new MissionRuntimeState();
    state.campaignConsequences = { bonusSupplyCharges: 2 } as never;
    state.weaponKills = { rifle: 3 };
    state.setModifiers(['hardcore' as never]);

    state.resetForMission();

    expect(state.campaignConsequences).toBeNull();
    expect(state.weaponKills).toEqual({});
    expect(state.modifiers).toEqual([]);
  });

  it('accumulates per-weapon kill counts', () => {
    const state = new MissionRuntimeState();
    state.recordWeaponKill('rifle');
    state.recordWeaponKill('rifle');
    state.recordWeaponKill('smg');
    expect(state.weaponKills).toEqual({ rifle: 2, smg: 1 });
  });

  it('owns the nav worker reference so teardown can dispose it', () => {
    const state = new MissionRuntimeState();
    expect(state.workerBridge).toBeNull();
    const bridge = { dispose: () => {} };
    state.workerBridge = bridge as never;
    expect(state.workerBridge).toBe(bridge);
  });
});
