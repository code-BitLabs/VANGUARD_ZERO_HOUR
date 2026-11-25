import * as THREE from 'three';
import { QualityTier } from '@/src/schemas/common.schema';

export interface TacticalLightTierBudget {
  tier: QualityTier;
  maxActivePointLights: number;
  maxShadowCastingLights: number;
  maxSearchlightCones: number;
  maxExplosionLights: number;
  maxMuzzleFlashLights: number;
  useEmissiveFallbackWhenSaturated: boolean;
}

export const TACTICAL_LIGHT_BUDGETS: Record<QualityTier, TacticalLightTierBudget> = {
  low: {
    tier: 'low',
    maxActivePointLights: 2,
    maxShadowCastingLights: 1,
    maxSearchlightCones: 0,
    maxExplosionLights: 1,
    maxMuzzleFlashLights: 1,
    useEmissiveFallbackWhenSaturated: true,
  },
  medium: {
    tier: 'medium',
    maxActivePointLights: 4,
    maxShadowCastingLights: 1,
    maxSearchlightCones: 2,
    maxExplosionLights: 2,
    maxMuzzleFlashLights: 1,
    useEmissiveFallbackWhenSaturated: true,
  },
  high: {
    tier: 'high',
    maxActivePointLights: 6,
    maxShadowCastingLights: 1,
    maxSearchlightCones: 4,
    maxExplosionLights: 3,
    maxMuzzleFlashLights: 2,
    useEmissiveFallbackWhenSaturated: true,
  },
  ultra: {
    tier: 'ultra',
    maxActivePointLights: 8,
    maxShadowCastingLights: 2,
    maxSearchlightCones: 6,
    maxExplosionLights: 4,
    maxMuzzleFlashLights: 2,
    useEmissiveFallbackWhenSaturated: true,
  },
};

export interface PooledTacticalLight {
  id: string;
  category: 'explosion' | 'muzzle' | 'beacon' | 'foundry_glow';
  light: THREE.PointLight;
  active: boolean;
  remainingSec: number;
  maxDurationSec: number;
  peakIntensity: number;
}

/**
 * TRN-20 Section 3.5: Explicit Dynamic Tactical Light Budget Manager.
 * Enforces strict per-tier caps on active point lights, explosion bursts, muzzle flashes,
 * and searchlights so a preallocated pool never causes unbounded fragment shader cost.
 */
export class TacticalLightBudgetManager {
  private currentTier: QualityTier = 'high';
  private budget: TacticalLightTierBudget = TACTICAL_LIGHT_BUDGETS.high;
  private readonly pool: PooledTacticalLight[] = [];
  private readonly searchlightCones: THREE.Object3D[] = [];
  private saturatedFallbackCount = 0;

  constructor(private readonly scene: THREE.Scene, initialTier: QualityTier = 'high') {
    this.setQualityTier(initialTier);
    // Preallocate max possible (8) lights, kept permanently visible with intensity=0 when inactive
    // so toggling transient flashes never changes NUM_POINT_LIGHTS and triggers mid-combat shader recompiles.
    for (let i = 0; i < 8; i++) {
      const pt = new THREE.PointLight(0xffa744, 0, 14, 1.8);
      pt.visible = true;
      pt.position.set(0, -9999, 0);
      pt.castShadow = false;
      this.scene.add(pt);
      this.pool.push({
        id: `tactical_pt_${i}`,
        category: 'explosion',
        light: pt,
        active: false,
        remainingSec: 0,
        maxDurationSec: 0.25,
        peakIntensity: 0,
      });
    }
  }

  setQualityTier(tier: QualityTier): void {
    this.currentTier = tier;
    this.budget = TACTICAL_LIGHT_BUDGETS[tier];
    this.enforceBudgetCaps();
  }

  getQualityTier(): QualityTier {
    return this.currentTier;
  }

  getBudget(): TacticalLightTierBudget {
    return this.budget;
  }

  getActiveLightCount(): number {
    let count = 0;
    for (let i = 0; i < this.pool.length; i++) {
      if (this.pool[i].active) count++;
    }
    return count;
  }

  getSaturatedFallbackCount(): number {
    return this.saturatedFallbackCount;
  }

  registerSearchlightCone(cone: THREE.Object3D): void {
    this.searchlightCones.push(cone);
    this.enforceBudgetCaps();
  }

  clearSearchlightCones(): void {
    this.searchlightCones.length = 0;
  }

  private enforceBudgetCaps(): void {
    let activeTotal = 0;
    for (let i = 0; i < this.pool.length; i++) {
      const slot = this.pool[i];
      if (!slot.active) continue;
      activeTotal++;
      if (activeTotal > this.budget.maxActivePointLights) {
        slot.active = false;
        slot.remainingSec = 0;
        slot.light.intensity = 0;
        slot.light.position.set(0, -9999, 0);
      }
    }

    for (let i = 0; i < this.searchlightCones.length; i++) {
      this.searchlightCones[i].visible = i < this.budget.maxSearchlightCones;
    }
  }

  /**
   * Requests a transient dynamic light within the active quality tier's category and total budgets.
   * Returns `true` if a hardware PointLight was allocated, or `false` if budget was saturated
   * (signaling the caller to rely on zero-cost emissive/shader flash only).
   */
  requestTransientLight(params: {
    category: PooledTacticalLight['category'];
    x: number;
    y: number;
    z: number;
    colorHex: number;
    intensity: number;
    distance: number;
    durationSec: number;
  }): boolean {
    let activeTotal = 0;
    let activeInCategory = 0;
    let freeSlot: PooledTacticalLight | null = null;
    let oldestCategorySlot: PooledTacticalLight | null = null;

    for (let i = 0; i < this.pool.length; i++) {
      const s = this.pool[i];
      if (s.active) {
        activeTotal++;
        if (s.category === params.category) {
          activeInCategory++;
          if (!oldestCategorySlot || s.remainingSec < oldestCategorySlot.remainingSec) {
            oldestCategorySlot = s;
          }
        }
      } else if (!freeSlot) {
        freeSlot = s;
      }
    }

    const catLimit =
      params.category === 'explosion'
        ? this.budget.maxExplosionLights
        : params.category === 'muzzle'
          ? this.budget.maxMuzzleFlashLights
          : this.budget.maxActivePointLights;

    let targetSlot: PooledTacticalLight | null = null;
    if (activeInCategory >= catLimit) {
      // Recycle oldest slot in same category rather than exceeding category budget
      targetSlot = oldestCategorySlot;
    } else if (activeTotal < this.budget.maxActivePointLights && freeSlot) {
      targetSlot = freeSlot;
    }

    if (!targetSlot) {
      this.saturatedFallbackCount++;
      return false;
    }

    targetSlot.active = true;
    targetSlot.category = params.category;
    targetSlot.maxDurationSec = Math.max(0.03, params.durationSec);
    targetSlot.remainingSec = targetSlot.maxDurationSec;
    targetSlot.peakIntensity = params.intensity;
    targetSlot.light.color.setHex(params.colorHex);
    targetSlot.light.intensity = params.intensity;
    targetSlot.light.distance = params.distance;
    targetSlot.light.position.set(params.x, params.y, params.z);
    return true;
  }

  update(dt: number): void {
    for (let i = 0; i < this.pool.length; i++) {
      const s = this.pool[i];
      if (!s.active) continue;
      s.remainingSec -= dt;
      if (s.remainingSec <= 0) {
        s.active = false;
        s.remainingSec = 0;
        s.light.intensity = 0;
        s.light.position.set(0, -9999, 0);
      } else {
        const alpha = s.remainingSec / s.maxDurationSec;
        s.light.intensity = s.peakIntensity * alpha * alpha;
      }
    }
  }

  dispose(): void {
    for (const s of this.pool) {
      this.scene.remove(s.light);
      s.light.dispose();
    }
    this.pool.length = 0;
    this.searchlightCones.length = 0;
  }
}
