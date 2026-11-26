import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { getMissionById } from '@/src/data/missions';
import { MissionConfig } from '@/src/schemas/mission.schema';
import { BriefingDossier } from '@/src/ui/features/campaign/BriefingDossier';

function renderDossier(mission: MissionConfig) {
  return render(<BriefingDossier mission={mission} />);
}

function withEmptyAuthoredSections(): MissionConfig {
  const base = getMissionById(1);
  return {
    ...base,
    threatSummary: [],
    requiredActionsSummary: [],
    extractionConditions: undefined,
    objectives: base.objectives.map((objective, index) => ({
      ...objective,
      actionMeta: objective.actionMeta
        ? { ...objective.actionMeta, prerequisiteHint: index === 0 ? '   ' : undefined }
        : undefined,
    })),
  };
}

describe('BriefingDossier authored briefing sections', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders the authored threat list, required actions, extraction condition and the objective prerequisite hint', () => {
    const mission = getMissionById(5);
    const extractionConditions = mission.extractionConditions;
    expect(extractionConditions).toBeTruthy();
    if (!extractionConditions) return;

    renderDossier(mission);

    for (const threat of mission.threatSummary) {
      expect(screen.getByText(threat)).toBeTruthy();
    }
    for (const action of mission.requiredActionsSummary) {
      expect(screen.getByText(action)).toBeTruthy();
    }
    expect(screen.getByText(extractionConditions)).toBeTruthy();

    const objectiveCards = screen.getAllByTestId(/^briefing-objective-/);
    const hintedObjectives = mission.objectives.filter((o) => o.actionMeta?.prerequisiteHint);
    expect(hintedObjectives.length).toBeGreaterThan(0);
    for (const objective of hintedObjectives) {
      const hint = objective.actionMeta?.prerequisiteHint;
      if (!hint) continue;
      const card = objectiveCards.find((el) => within(el).queryByText(objective.title));
      expect(card).toBeTruthy();
      if (!card) continue;
      expect(within(card).getByText(hint)).toBeTruthy();
    }
  });

  it('renders no authored-section headings, lists or call-out when the sections are empty or absent', () => {
    const { container } = renderDossier(withEmptyAuthoredSections());

    expect(screen.queryByRole('heading', { name: /threat summary/i })).toBeNull();
    expect(screen.queryByRole('heading', { name: /required actions/i })).toBeNull();
    expect(screen.queryByRole('heading', { name: /extraction conditions/i })).toBeNull();

    expect(screen.queryByTestId('briefing-threat-summary')).toBeNull();
    expect(screen.queryByTestId('briefing-required-actions')).toBeNull();
    expect(screen.queryByTestId('briefing-extraction-conditions')).toBeNull();

    // No orphan lists (and therefore no empty <li> elements) anywhere in the dossier.
    expect(container.querySelectorAll('ul, ol, li')).toHaveLength(0);

    // A whitespace-only prerequisite hint must not leave an empty muted line behind.
    const blankParagraphs = Array.from(container.querySelectorAll('p')).filter(
      (p) => (p.textContent ?? '').trim().length === 0
    );
    expect(blankParagraphs).toHaveLength(0);
  });

  it('exposes each populated section as a level-3 heading with a real ul/ol that preserves authored order', () => {
    const mission = getMissionById(5);
    renderDossier(mission);

    expect(screen.getByRole('heading', { level: 3, name: 'Threat Summary' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Required Actions' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Extraction Conditions' })).toBeTruthy();

    const threatSection = screen.getByTestId('briefing-threat-summary');
    const threatList = within(threatSection).getByRole('list');
    expect(threatList.tagName).toBe('UL');
    expect(
      within(threatList)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.trim())
    ).toEqual(mission.threatSummary);

    const actionSection = screen.getByTestId('briefing-required-actions');
    const actionList = within(actionSection).getByRole('list');
    expect(actionList.tagName).toBe('OL');
    expect(
      within(actionList)
        .getAllByRole('listitem')
        .map((item) => item.textContent?.trim())
    ).toEqual(mission.requiredActionsSummary);

    const extractionConditions = mission.extractionConditions;
    expect(extractionConditions).toBeTruthy();
    if (!extractionConditions) return;
    const extractionSection = screen.getByTestId('briefing-extraction-conditions');
    expect(within(extractionSection).getByRole('heading', { level: 3 })).toBeTruthy();
    expect(within(extractionSection).getByText(extractionConditions)).toBeTruthy();
  });
});
