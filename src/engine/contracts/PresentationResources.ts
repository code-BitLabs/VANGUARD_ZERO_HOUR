import type { BattlefieldVfxSystem } from '@/src/effects/BattlefieldVfxSystem';
import type { SurfaceDecalManager } from '@/src/effects/SurfaceDecalManager';
import type { VFXPool } from '@/src/effects/VFXPool';

/**
 * Presentation resources that travel together through every engine stack.
 *
 * These three were declared field-by-field in eight separate dependency interfaces. Grouping them
 * means a new shared effect dependency is added in one place instead of being threaded by hand
 * through every stack input. Access paths (`deps.vfx`, ...) are unchanged.
 */
export interface PresentationResources {
  vfx: VFXPool;
  battlefieldVfx: BattlefieldVfxSystem;
  surfaceDecals: SurfaceDecalManager;
}
