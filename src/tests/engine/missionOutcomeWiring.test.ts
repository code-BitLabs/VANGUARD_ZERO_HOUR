import { describe, expect, it, vi } from 'vitest';
import { dispatchMissionDefeat } from '@/src/engine/lifecycle/missionOutcomeWiring';

describe('dispatchMissionDefeat', () => {
  it('latches defeat before completing', () => {
    const order: string[] = [];
    const director = { recordDefeat: () => order.push('record') };

    dispatchMissionDefeat(director, (victory) => order.push(`complete:${victory}`));

    expect(order).toEqual(['record', 'complete:false']);
  });

  it('still completes defeat when no director exists', () => {
    const complete = vi.fn();

    dispatchMissionDefeat(null, complete);

    expect(complete).toHaveBeenCalledWith(false);
  });
});
