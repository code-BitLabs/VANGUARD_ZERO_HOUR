import { useSettingsStore } from '@/src/stores/settingsStore';
import { uiStore } from '@/src/stores/uiStore';
import { Switch } from '@/src/ui/primitives/Controls';
import { TabsContent } from '@/src/ui/primitives/Tabs';
import { SettingRow } from '../SettingsComponents';

export function SettingsDeveloperTab() {
  const developer = useSettingsStore((s) => s.developer);
  const updateDeveloper = useSettingsStore((s) => s.updateDeveloper);

  return (
    <TabsContent value="developer" className="space-y-3">
      <SettingRow
        label="Enable Developer Mode Tools (Dev Env Only)"
        hint="Allows [F4] Combat Diagnostics, [F3] Engine Metrics, and 3D gizmos."
      >
        <Switch
          checked={developer.devModeEnabled}
          onCheckedChange={(devModeEnabled) => {
            updateDeveloper({ devModeEnabled });
            uiStore.getState().syncDevModePolicy();
          }}
        />
      </SettingRow>

      <div
        className={
          !developer.devModeEnabled
            ? 'opacity-50 pointer-events-none space-y-3'
            : 'space-y-3'
        }
      >
        <SettingRow
          label="Combat AI Debug Overlay ([F4])"
          hint="Inspect Squad Coordinator tokens, enemy awareness states, and cover raycasts."
        >
          <Switch
            checked={developer.devModeEnabled && developer.combatDebugOverlay}
            onCheckedChange={(combatDebugOverlay) =>
              uiStore.getState().setCombatDebugOpen(combatDebugOverlay)
            }
          />
        </SettingRow>

        <SettingRow label="3D World-Space AI & Ballistic Gizmos">
          <Switch
            checked={developer.debugShow3DGizmos}
            onCheckedChange={(debugShow3DGizmos) =>
              updateDeveloper({ debugShow3DGizmos })
            }
          />
        </SettingRow>

        <SettingRow label="Sandbox Ordnance Authorization">
          <Switch
            checked={developer.sandboxOrdnanceAuthorized}
            onCheckedChange={(sandboxOrdnanceAuthorized) =>
              updateDeveloper({ sandboxOrdnanceAuthorized })
            }
          />
        </SettingRow>
      </div>
    </TabsContent>
  );
}
