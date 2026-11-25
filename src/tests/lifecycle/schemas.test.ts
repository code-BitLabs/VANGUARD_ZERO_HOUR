import { describe, expect, it } from 'vitest';
import { ENEMY_CATALOG } from '@/src/data/enemies';
import { MISSION_CATALOG } from '@/src/data/missions';
import { WEAPON_CATALOG } from '@/src/data/weapons';
import { migrateProgressionSave } from '@/src/storage/migrations/saveMigrationPipeline';
import { SettingsBundleSchema } from '@/src/schemas/settings.schema';
import { SettingsDraftBuffer } from '@/src/storage/SettingsDraftBuffer';
import { SettingsManager } from '@/src/storage/SettingsManager';
import { InputCommandLog } from '@/src/gameplay/simulation/InputCommandLog';
import { buildJsonDiagnosticReport } from '@/src/gameplay/diagnostics/DiagnosticExporter';
import type { CombatDebugSnapshot } from '@/src/gameplay/combat/CombatTelemetryRecorder';

describe('Zod 4 Schemas & Save Migration', () => {
  it('validates all 9 weapons, 7 enemy archetypes, and 5 campaign missions', () => {
    expect(WEAPON_CATALOG).toHaveLength(9);
    expect(ENEMY_CATALOG).toHaveLength(7);
    expect(MISSION_CATALOG).toHaveLength(5);
    expect(MISSION_CATALOG.map((m) => m.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it('normalizes canonical v2 progression saves and backfills Stage 7 fields cleanly', () => {
    const res = migrateProgressionSave({
      version: 2,
      schemaRevision: 2,
      xp: 1450,
      requisitionPoints: 720,
      achievements: ['first_blood'],
      missionRecords: {
        '1': { missionId: 1, completed: true, bestScore: 2200, bestGrade: 'A' },
      },
      weaponUpgrades: {
        assault_rifle: { damage: 2, recoil: 1, capacity: 0, reload: 0 },
      },
    });
    expect(res.recoveredFromCorruption).toBe(false);
    expect(res.save.version).toBe(2);
    expect(res.save.schemaRevision).toBe(4);
    expect(res.save.xp).toBe(1450);
    expect(res.save.missionRecords['1']?.bestGrade).toBe('A');
    expect(res.save.squadRoster.length).toBeGreaterThanOrEqual(5);
  });

  it('recovers safely from corrupted save payload without throwing', () => {
    const res = migrateProgressionSave({ version: 99, xp: -500, badField: 'corrupt' });
    expect(res.recoveredFromCorruption).toBe(true);
    expect(res.save.version).toBe(2);
    expect(res.save.xp).toBe(0);
    expect(res.save.requisitionPoints).toBe(500);
  });

  it('parses default settings bundle with complete key bindings', () => {
    const def = SettingsBundleSchema.parse({});
    expect(def.graphics.fov).toBe(78);
    expect(def.input.bindings.forward).toBe('KeyW');
    expect(def.accessibility.colorblindMode).toBe('standard');
  });

  it('quarantines nested invalid fields (loadout, builds, upgrades, ledger) without fatal corruption', () => {
    const raw = {
      version: 2,
      schemaRevision: 4,
      xp: 2000,
      requisitionPoints: 900,
      weaponUpgrades: {
        assault_rifle: { damage: 999, recoil: -5, capacity: 3.8, reload: 'invalid' },
        future_plasma_cannon: { damage: 5, recoil: 5, capacity: 5, reload: 5 },
      },
      activeMissionLoadout: {
        primaryWeapon: 'future_alien_blaster', // Unknown weapon
        secondaryWeapon: 'pistol',
        heavyWeapon: 'rocket_launcher',
        tacticalEquipment: 'frag_pack',
        squadIds: ['vanguard_2'],
      },
      savedWeaponBuilds: [
        { id: 'build_1', name: 'Valid Build', weaponId: 'assault_rifle', attachments: {}, createdAt: 1000 },
        { id: 'build_2', name: 'Alien Build', weaponId: 'alien_weapon', attachments: {}, createdAt: 1000 },
      ],
      campaignLedger: {
        nextSequence: 5,
        timelineRevision: 1,
        events: Array.from({ length: 250 }, (_, i) => ({
          sequence: i + 1,
          eventId: 'op1_intel_secured',
          missionId: 1,
          summary: `Event ${i}`,
          payloadHash: 'hash',
        })),
      },
    };

    const res = migrateProgressionSave(raw);
    expect(res.recoveredFromCorruption).toBe(false);
    expect(res.save.version).toBe(2);
    expect(res.save.weaponUpgrades['assault_rifle'].damage).toBe(5);
    expect(res.save.weaponUpgrades['assault_rifle'].recoil).toBe(0);
    expect(res.save.weaponUpgrades['assault_rifle'].capacity).toBe(3);
    expect(res.save.weaponUpgrades['assault_rifle'].reload).toBe(0);
    expect(res.save.weaponUpgrades['future_plasma_cannon']).toBeUndefined();
    expect(res.save.unknownArchiveFields?.['weaponUpgrade_future_plasma_cannon']).toBeDefined();

    // activeMissionLoadout fell back to standard loadout
    expect(res.save.activeMissionLoadout.primaryWeapon).toBe('assault_rifle');
    expect(res.save.unknownArchiveFields?.['quarantinedActiveMissionLoadout']).toBeDefined();

    // savedWeaponBuilds filtered invalid weaponId
    expect(res.save.savedWeaponBuilds).toHaveLength(1);
    expect(res.save.savedWeaponBuilds[0].id).toBe('build_1');
    expect(res.save.unknownArchiveFields?.['quarantinedSavedWeaponBuilds']).toBeDefined();

    // campaignLedger events capped to 200
    expect(res.save.campaignLedger.events.length).toBe(200);
  });

  it('SettingsDraftBuffer prevents settings vs audio write race condition', () => {
    const buffer = new SettingsDraftBuffer(50);
    const initial = SettingsManager.load();

    // Schedule a gameplay patch in buffer
    buffer.schedulePatch({
      gameplay: {
        ...initial.gameplay,
        cameraShakeIntensity: 0.25,
      },
    });

    // Concurrently, an audio setting is changed synchronously directly via SettingsManager
    SettingsManager.patchAndSave({
      audio: {
        ...initial.audio,
        masterVolume: 0.42,
      },
    });

    // Flush the buffer
    buffer.flushNow();

    // Both the buffered gameplay patch and the synchronous audio change must be preserved
    const after = SettingsManager.load();
    expect(after.gameplay.cameraShakeIntensity).toBe(0.25);
    expect(after.audio.masterVolume).toBe(0.42);
  });

  it('deserializes InputCommandLog and builds diagnostic reports resiliently without throwing on malformed JSON', () => {
    // Malformed JSON string
    const brokenLog = InputCommandLog.deserializeJson('{ malformed json');
    expect(brokenLog.getFrames()).toHaveLength(0);

    // Array with non-frame primitives
    const badFramesLog = InputCommandLog.deserializeJson(JSON.stringify(['string', 123, null]));
    expect(badFramesLog.getFrames()).toHaveLength(0);

    // Diagnostic exporter handles broken replay safely
    const mockSnapshot = {
      missionId: 1,
      coordinator: { difficulty: 'normal' },
    } as unknown as CombatDebugSnapshot;

    const report = buildJsonDiagnosticReport(mockSnapshot, '{ invalid json');
    expect(report).toBeDefined();
    const parsedReport = JSON.parse(report);
    expect(parsedReport.replayReproduction).toBeUndefined();
  });
});
