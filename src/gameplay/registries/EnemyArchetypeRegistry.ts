import type { IResettable } from '@/src/core/contracts/IResettable';
import { ENEMY_CATALOG } from '@/src/data/enemies';
import {
  EnemyArchetypeDefinition,
  EnemyArchetypeDefinitionSchema,
} from '@/src/schemas/contentRegistry.schema';

/**
 * Open Content Registry for enemy archetypes.
 * Enables dynamic enemy archetype registration from content packs.
 */
export class EnemyArchetypeRegistry implements IResettable {
  private readonly archetypes = new Map<string, EnemyArchetypeDefinition>();

  constructor() {
    this.seedDefaultEnemies();
  }

  private seedDefaultEnemies(): void {
    for (const enemy of ENEMY_CATALOG) {
      this.archetypes.set(enemy.archetype, {
        id: enemy.archetype,
        displayName: enemy.displayName,
        archetype: enemy.archetype,
        role: enemy.role,
        maxHealth: enemy.maxHealth,
        maxArmor: enemy.maxArmor,
        moveSpeed: enemy.moveSpeed,
        detectionRange: enemy.detectionRange,
        attackRange: enemy.attackRange,
        fireRateSec: enemy.fireRateSec,
        damagePerHit: enemy.damagePerHit,
        accuracy: enemy.accuracy,
        grenadeChance: enemy.grenadeChance,
        canUseRockets: enemy.canUseRockets,
        canSpawnDrones: enemy.canSpawnDrones,
        xpReward: enemy.xpReward,
        scoreReward: enemy.scoreReward,
        accentColor: enemy.accentColor,
        tags: [enemy.archetype, enemy.role],
      });
    }
  }

  public register(def: EnemyArchetypeDefinition): void {
    const validated = EnemyArchetypeDefinitionSchema.parse(def);
    this.archetypes.set(validated.id, validated);
  }

  public unregister(id: string): boolean {
    return this.archetypes.delete(id);
  }

  public get(id: string): EnemyArchetypeDefinition | undefined {
    return this.archetypes.get(id);
  }

  public getAll(): readonly EnemyArchetypeDefinition[] {
    return Array.from(this.archetypes.values());
  }

  public has(id: string): boolean {
    return this.archetypes.has(id);
  }

  public reset(): void {
    this.archetypes.clear();
    this.seedDefaultEnemies();
  }
}

export function createDefaultEnemyArchetypeRegistry(): EnemyArchetypeRegistry {
  return new EnemyArchetypeRegistry();
}
