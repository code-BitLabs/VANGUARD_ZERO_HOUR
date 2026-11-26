import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MissionLoadoutConfig } from '@/src/schemas/campaign.schema';
import { SaveManager } from '@/src/storage/SaveManager';
import { missionSelectionStore } from '@/src/stores/missionSelectionStore';
import { progressionStore } from '@/src/stores/progressionStore';
import { StepConfigureOperation } from '@/src/ui/features/campaign/StepConfigureOperation';

function renderStep(
  deploymentMode: 'fireteam' | 'solo',
  callbacks: {
    onOpenWorkbench?: (weaponId: string, slotLabel: string) => void;
    onOpenSecondaryDrawer?: (tab: string) => void;
    onUiClick?: () => void;
  } = {}
) {
  return render(
    <StepConfigureOperation
      missionId={1}
      deploymentMode={deploymentMode}
      onOpenWorkbench={callbacks.onOpenWorkbench ?? vi.fn()}
      onOpenSecondaryDrawer={callbacks.onOpenSecondaryDrawer ?? vi.fn()}
      onUiClick={callbacks.onUiClick ?? vi.fn()}
    />
  );
}

describe('StepConfigureOperation composition shell — fireteam roster and commander loadout sections', () => {
  beforeEach(() => {
    window.localStorage.clear();
    progressionStore.getState().resetAllProgress();
    missionSelectionStore.setState({
      selectedMissionId: 1,
      difficulty: 'normal',
      replayMode: 'canonical',
      deploymentMode: 'fireteam',
      missionDeploymentModes: {},
      hasConfirmedDeploymentMode: false,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders the fireteam roster, applies squad/formation/weapon/equipment changes and opens the workbench with the slot label', () => {
    const onOpenWorkbench = vi.fn();
    renderStep('fireteam', { onOpenWorkbench });

    expect(screen.getByTestId('campaign-step-configure')).toBeTruthy();
    expect(screen.getByTestId('fireteam-roster-section')).toBeTruthy();
    expect(screen.getByTestId('commander-loadout-section')).toBeTruthy();
    expect(screen.queryByTestId('solo-preparation-section')).toBeNull();
    expect(screen.getAllByTestId(/^roster-operator-/).length).toBe(5);

    // Squad composition preset assigns three specialists and reports feedback inline
    fireEvent.click(screen.getByTestId('squad-preset-support_anchor'));
    expect(progressionStore.getState().save.activeMissionLoadout.squadIds.length).toBe(3);
    expect(screen.getByText(/Applied Support & Sustain/i)).toBeTruthy();

    // Formation selection persists the chosen starting formation
    fireEvent.click(screen.getByTestId('formation-option-LINE'));
    expect(progressionStore.getState().save.activeMissionLoadout.initialFormation).toBe('LINE');

    // Weapon slot selection updates the commander loadout
    fireEvent.click(screen.getByTestId('select-primary-smg'));
    expect(progressionStore.getState().save.activeMissionLoadout.primaryWeapon).toBe('smg');

    fireEvent.click(screen.getByTestId('tactical-equip-c4_breach_kit'));
    expect(progressionStore.getState().save.activeMissionLoadout.tacticalEquipment).toBe(
      'c4_breach_kit'
    );

    // Edit Build hands the current weapon and slot label to the slide-over workbench
    fireEvent.click(screen.getByTestId('edit-build-primary'));
    expect(onOpenWorkbench).toHaveBeenCalledWith('smg', 'Primary Weapon');
  });

  it('swaps an assigned operator for a fresh active specialist when the fireteam is already full', () => {
    progressionStore.getState().updateMissionLoadout({
      squadIds: ['vanguard_2', 'bulwark_3', 'lifeline_6'],
    });
    renderStep('fireteam');

    const roster = progressionStore.getState().save.squadRoster;
    const assigned = new Set(progressionStore.getState().save.activeMissionLoadout.squadIds);
    const replacement = roster.find((op) => op.status === 'active' && !assigned.has(op.id));
    expect(replacement).toBeTruthy();

    fireEvent.click(screen.getByTestId(`toggle-operator-${replacement!.id}`));

    const squadIds = progressionStore.getState().save.activeMissionLoadout.squadIds;
    expect(squadIds.length).toBe(3);
    expect(squadIds).toContain(replacement!.id);
    expect(squadIds).not.toContain('vanguard_2');
  });

  it('renders solo preparation without fireteam controls and keeps the saved roster while applying a role kit', () => {
    progressionStore.getState().updateMissionLoadout({
      squadIds: ['vanguard_2', 'bulwark_3', 'lifeline_6'],
    });
    const onOpenWorkbench = vi.fn();
    renderStep('solo', { onOpenWorkbench });

    expect(screen.getByTestId('solo-preparation-section')).toBeTruthy();
    expect(screen.queryByTestId('fireteam-roster-section')).toBeNull();
    expect(screen.getByTestId('commander-loadout-section')).toBeTruthy();
    expect(screen.queryByTestId('squad-preset-support_anchor')).toBeNull();

    fireEvent.click(screen.getByTestId('loadout-preset-preset_engineer'));

    const loadout = progressionStore.getState().save.activeMissionLoadout;
    expect(loadout.primaryWeapon).toBe('lmg');
    expect(loadout.secondaryWeapon).toBe('pistol');
    expect(loadout.heavyWeapon).toBe('rocket_launcher');
    expect(loadout.tacticalEquipment).toBe('c4_breach_kit');
    // Solo role kits never overwrite the persisted fireteam roster
    expect(loadout.squadIds).toEqual(['vanguard_2', 'bulwark_3', 'lifeline_6']);

    fireEvent.click(screen.getByTestId('edit-build-heavy'));
    expect(onOpenWorkbench).toHaveBeenCalledWith('rocket_launcher', 'Heavy / Ordnance');
  });

  it('routes every step-header reference button through the secondary drawer callback', () => {
    const onOpenSecondaryDrawer = vi.fn();
    renderStep('fireteam', { onOpenSecondaryDrawer });

    for (const [testId, tab] of [
      ['open-drawer-rules', 'rules'],
      ['open-drawer-intel', 'intel'],
      ['open-drawer-performance', 'performance'],
      ['open-drawer-controls', 'controls'],
    ] as const) {
      fireEvent.click(screen.getByTestId(testId));
      expect(onOpenSecondaryDrawer).toHaveBeenLastCalledWith(tab);
    }
  });
});

const CUSTOM_KIT_CONFIG: MissionLoadoutConfig = {
  primaryWeapon: 'lmg',
  secondaryWeapon: 'shotgun',
  heavyWeapon: 'grenade_launcher',
  tacticalEquipment: 'c4_breach_kit',
  squadIds: ['vanguard_2', 'bulwark_3', 'lifeline_6'],
  initialFormation: 'LINE',
};

function customPresets(): { id: string; name: string; isBuiltIn: boolean }[] {
  return progressionStore
    .getState()
    .save.loadoutPresets.filter((preset) => !preset.isBuiltIn);
}

describe('Commander loadout presets — save, apply and delete custom kits', () => {
  beforeEach(() => {
    window.localStorage.clear();
    progressionStore.getState().resetAllProgress();
    missionSelectionStore.setState({
      selectedMissionId: 1,
      difficulty: 'normal',
      replayMode: 'canonical',
      deploymentMode: 'fireteam',
      missionDeploymentModes: {},
      hasConfirmedDeploymentMode: false,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('saves the current kit as a trimmed custom preset that survives a reload', () => {
    progressionStore.getState().updateMissionLoadout({
      primaryWeapon: 'sniper_rifle',
      secondaryWeapon: 'smg',
      heavyWeapon: 'guided_missile',
      tacticalEquipment: 'smoke_conceal_kit',
    });
    const snapshot = progressionStore.getState().save.activeMissionLoadout;

    renderStep('fireteam');
    fireEvent.change(screen.getByTestId('loadout-preset-name-input'), {
      target: { value: '  Night Owl  ' },
    });
    fireEvent.click(screen.getByTestId('save-loadout-preset-btn'));

    const saved = progressionStore
      .getState()
      .save.loadoutPresets.find((preset) => !preset.isBuiltIn && preset.name === 'Night Owl');
    expect(saved).toBeTruthy();
    expect(saved?.config).toEqual(snapshot);

    // Persisted through the store's save pipeline, not just held in memory
    const reloaded = SaveManager.loadProgression().save.loadoutPresets;
    expect(reloaded.some((preset) => preset.name === 'Night Owl')).toBe(true);
  });

  it('applies a custom preset through every loadout field in fireteam mode', () => {
    const preset = progressionStore
      .getState()
      .saveCustomLoadoutPreset('Breach Alpha', CUSTOM_KIT_CONFIG);
    progressionStore.getState().updateMissionLoadout({
      primaryWeapon: 'assault_rifle',
      secondaryWeapon: 'pistol',
      heavyWeapon: 'rocket_launcher',
      tacticalEquipment: 'frag_pack',
      squadIds: ['specter_4', 'anvil_5', 'lifeline_6'],
      initialFormation: 'WEDGE',
    });

    renderStep('fireteam');
    fireEvent.click(screen.getByTestId(`loadout-preset-${preset.id}`));

    const loadout = progressionStore.getState().save.activeMissionLoadout;
    expect(loadout.primaryWeapon).toBe('lmg');
    expect(loadout.secondaryWeapon).toBe('shotgun');
    expect(loadout.heavyWeapon).toBe('grenade_launcher');
    expect(loadout.tacticalEquipment).toBe('c4_breach_kit');
    expect(loadout.squadIds).toEqual(['vanguard_2', 'bulwark_3', 'lifeline_6']);
    expect(loadout.initialFormation).toBe('LINE');
  });

  it('applies a custom preset in solo mode without overwriting the saved fireteam roster', () => {
    const preset = progressionStore
      .getState()
      .saveCustomLoadoutPreset('Solo Breach', CUSTOM_KIT_CONFIG);
    progressionStore.getState().updateMissionLoadout({
      primaryWeapon: 'assault_rifle',
      squadIds: ['specter_4', 'anvil_5', 'lifeline_6'],
      initialFormation: 'WEDGE',
    });

    renderStep('solo');
    fireEvent.click(screen.getByTestId(`loadout-preset-${preset.id}`));

    const loadout = progressionStore.getState().save.activeMissionLoadout;
    expect(loadout.primaryWeapon).toBe('lmg');
    expect(loadout.secondaryWeapon).toBe('shotgun');
    expect(loadout.heavyWeapon).toBe('grenade_launcher');
    expect(loadout.tacticalEquipment).toBe('c4_breach_kit');
    expect(loadout.squadIds).toEqual(['specter_4', 'anvil_5', 'lifeline_6']);
    expect(loadout.initialFormation).toBe('WEDGE');
  });

  it('deletes custom presets, never built-ins, and announces the removal', () => {
    const preset = progressionStore
      .getState()
      .saveCustomLoadoutPreset('Temp Kit', CUSTOM_KIT_CONFIG);

    renderStep('fireteam');
    expect(screen.getByTestId(`loadout-preset-${preset.id}`)).toBeTruthy();
    expect(screen.queryByTestId('delete-loadout-preset-preset_assault')).toBeNull();
    expect(screen.queryByTestId('delete-loadout-preset-preset_recon')).toBeNull();

    fireEvent.click(screen.getByTestId(`delete-loadout-preset-${preset.id}`));

    expect(
      progressionStore.getState().save.loadoutPresets.some((entry) => entry.id === preset.id)
    ).toBe(false);
    expect(screen.queryByTestId(`loadout-preset-${preset.id}`)).toBeNull();
    expect(screen.queryAllByTestId(/^delete-loadout-preset-/).length).toBe(0);
    expect(screen.getByText(/Removed "Temp Kit" preset\./)).toBeTruthy();
  });

  it('rejects blank and duplicate preset names with feedback', () => {
    renderStep('solo');
    const input = screen.getByTestId('loadout-preset-name-input');
    const saveButton = screen.getByTestId('save-loadout-preset-btn');
    expect(saveButton.hasAttribute('disabled')).toBe(true);

    fireEvent.change(input, { target: { value: '   ' } });
    expect(saveButton.hasAttribute('disabled')).toBe(true);

    fireEvent.change(input, { target: { value: 'Assault Breacher' } });
    expect(saveButton.hasAttribute('disabled')).toBe(false);

    const before = progressionStore.getState().save.loadoutPresets.length;
    fireEvent.click(saveButton);
    expect(progressionStore.getState().save.loadoutPresets.length).toBe(before);
    expect(screen.getByText(/already exists/i)).toBeTruthy();
  });

  it('refuses to snapshot a preset that the save schema would reject', () => {
    progressionStore.getState().updateMissionLoadout({ squadIds: [] });
    renderStep('solo');

    fireEvent.change(screen.getByTestId('loadout-preset-name-input'), {
      target: { value: 'Empty Roster' },
    });
    fireEvent.click(screen.getByTestId('save-loadout-preset-btn'));

    expect(customPresets().length).toBe(0);
    expect(screen.getByText(/at least one squad operator/i)).toBeTruthy();
  });

  it('enforces the custom preset cap with feedback instead of a silent no-op', () => {
    for (let index = 0; index < 8; index += 1) {
      progressionStore
        .getState()
        .saveCustomLoadoutPreset(`Kit ${index + 1}`, CUSTOM_KIT_CONFIG);
    }
    expect(customPresets().length).toBe(8);

    renderStep('fireteam');
    fireEvent.change(screen.getByTestId('loadout-preset-name-input'), {
      target: { value: 'Overflow' },
    });
    fireEvent.click(screen.getByTestId('save-loadout-preset-btn'));

    expect(customPresets().length).toBe(8);
    expect(screen.getByText(/limit reached/i)).toBeTruthy();
  });
});
