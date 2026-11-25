import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
