import { describe, expect, it } from 'vitest';
import { buildComposedWorld } from './SimulationCompositionHarness';

describe('composition harness', () => {
  it('builds a real simulation stack through the production factory', () => {
    const composed = buildComposedWorld({ deploymentMode: 'fireteam' });

    expect(composed.world).toBeDefined();
    expect(composed.world.config.deploymentMode).toBeUndefined();
    expect(composed.rendererCamera).not.toBe(composed.world.camera);

    composed.dispose();
  });

  it('survives two build/dispose cycles', () => {
    for (let i = 0; i < 2; i++) {
      const composed = buildComposedWorld({ deploymentMode: 'fireteam' });
      composed.dispose();
    }
  });
});
