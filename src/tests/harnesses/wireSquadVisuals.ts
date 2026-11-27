import type { FriendlySquadManager } from '@/src/gameplay/squad/FriendlySquadManager';
import { FriendlySquadVisualPalette } from '@/src/rendering/FriendlyOperatorRigBuilder';

/**
 * Wires the real squad visual factory exactly as `GameEngine.attachPresenters` does.
 *
 * Tests that assert on drawn squad nodes (rig structure, scene membership, scope disposal) need the
 * presentation half of the boundary injected; tests that exercise squad rules only leave it unset
 * and get no rigs, which is the headless path.
 */
export function wireSquadVisuals(manager: FriendlySquadManager): void {
  manager.setVisualFactoryProvider(
    (resourceManager, scope) => new FriendlySquadVisualPalette(resourceManager, scope)
  );
}
