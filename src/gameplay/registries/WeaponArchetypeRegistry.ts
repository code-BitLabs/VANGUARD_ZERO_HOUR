import type { IResettable } from '@/src/core/contracts/IResettable';
import { WEAPON_CATALOG } from '@/src/data/weapons';
import {
  WeaponArchetypeDefinition,
  WeaponArchetypeDefinitionSchema,
} from '@/src/schemas/contentRegistry.schema';

/**
 * Open Content Registry for weapon archetypes.
 * Enables dynamic weapon registration from content packs without modifying core schemas.
 */
export class WeaponArchetypeRegistry implements IResettable {
  private readonly archetypes = new Map<string, WeaponArchetypeDefinition>();

  constructor() {
    this.seedDefaultWeapons();
  }

  private seedDefaultWeapons(): void {
    for (const weapon of WEAPON_CATALOG) {
      this.archetypes.set(weapon.id, {
        ...weapon,
        tags: [weapon.category],
      });
    }
  }

  /**
   * Registers a new or overridden weapon archetype definition.
   */
  public register(def: WeaponArchetypeDefinition): void {
    const validated = WeaponArchetypeDefinitionSchema.parse(def);
    this.archetypes.set(validated.id, validated);
  }

  /**
   * Unregisters a weapon archetype by id.
   */
  public unregister(id: string): boolean {
    return this.archetypes.delete(id);
  }

  /**
   * Gets a weapon archetype by id.
   */
  public get(id: string): WeaponArchetypeDefinition | undefined {
    return this.archetypes.get(id);
  }

  /**
   * Returns all currently registered weapon archetypes.
   */
  public getAll(): readonly WeaponArchetypeDefinition[] {
    return Array.from(this.archetypes.values());
  }

  /**
   * Checks whether a weapon archetype id is registered.
   */
  public has(id: string): boolean {
    return this.archetypes.has(id);
  }

  /**
   * Restores the registry to the default base weapon set.
   */
  public reset(): void {
    this.archetypes.clear();
    this.seedDefaultWeapons();
  }
}

export function createDefaultWeaponArchetypeRegistry(): WeaponArchetypeRegistry {
  return new WeaponArchetypeRegistry();
}
