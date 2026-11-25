import { Hand, Play, RotateCcw } from 'lucide-react';
import {
  ControlBindings,
  TouchAdsModeSchema,
  TouchControlProfileSchema,
  TouchFireBehaviorSchema,
  TouchModeSchema,
  VehicleSteeringModeSchema,
} from '@/src/schemas/settings.schema';
import { useSettingsStore } from '@/src/stores/settingsStore';
import { uiStore } from '@/src/stores/uiStore';
import { MobileControlLayoutPreview } from '@/src/ui/features/settings/hudEditor/MobileControlLayoutPreview';
import { resetMobileControlSettingsToDefaults } from '@/src/ui/features/settings/hudEditor/controlLayoutMutations';
import { Button } from '@/src/ui/primitives/Button';
import { Select, Slider, Switch } from '@/src/ui/primitives/Controls';
import { TabsContent } from '@/src/ui/primitives/Tabs';
import { SettingRow } from '../SettingsComponents';

export const BINDING_LABELS: Array<{ key: keyof ControlBindings; label: string }> = [
  { key: 'forward', label: 'Move Forward / Vehicle Gas' },
  { key: 'backward', label: 'Move Backward / Vehicle Brake & Reverse' },
  { key: 'left', label: 'Strafe Left / Steer Left' },
  { key: 'right', label: 'Strafe Right / Steer Right' },
  { key: 'sprint', label: 'Sprint' },
  { key: 'jump', label: 'Jump' },
  { key: 'handbrake', label: 'Vehicle Handbrake / Drift' },
  { key: 'crouch', label: 'Crouch / Slide' },
  { key: 'reload', label: 'Reload' },
  { key: 'interact', label: 'Interact / Enter & Exit Vehicle' },
  { key: 'vehicleCamera', label: 'Cycle Vehicle Camera' },
  { key: 'grenade', label: 'Throw Grenade' },
  { key: 'fireMode', label: 'Cycle Fire Mode' },
  { key: 'c4', label: 'Place / Detonate C4' },
  { key: 'bombStrike', label: 'Call Bomb Strike ([Shift]+Cycle)' },
  { key: 'strategicNuke', label: 'Strategic Strike Request' },
  { key: 'tacticalOverview', label: 'Tactical Overview & Cursor Toggle' },
];

export interface SettingsControlsTabProps {
  isMobileControlsFirst: boolean;
  onResumeAndTest?: () => void;
  setHudEditorOpen: (open: boolean) => void;
  rebindingAction: keyof ControlBindings | null;
  setRebindingAction: (action: keyof ControlBindings | null) => void;
  pendingConflict: {
    action: keyof ControlBindings;
    code: string;
    conflictAction: keyof ControlBindings;
  } | null;
  setPendingConflict: (
    conflict: {
      action: keyof ControlBindings;
      code: string;
      conflictAction: keyof ControlBindings;
    } | null
  ) => void;
}

export function SettingsControlsTab({
  isMobileControlsFirst,
  onResumeAndTest,
  setHudEditorOpen,
  rebindingAction,
  setRebindingAction,
  pendingConflict,
  setPendingConflict,
}: SettingsControlsTabProps) {
  const input = useSettingsStore((s) => s.input);
  const gameplay = useSettingsStore((s) => s.gameplay);
  const updateInput = useSettingsStore((s) => s.updateInput);
  const updateBinding = useSettingsStore((s) => s.updateBinding);
  const updateGameplay = useSettingsStore((s) => s.updateGameplay);

  return (
    <TabsContent value="controls" className="flex flex-col gap-4">
      <div
        data-testid="controls-desktop-mouse-section"
        className={`space-y-3 ${isMobileControlsFirst ? 'order-2 pt-3 border-t border-[var(--vg-border-subtle)]' : 'order-1'}`}
      >
        {isMobileControlsFirst && (
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--vg-text-secondary)]">
            Mouse &amp; Desktop Aiming
          </p>
        )}
        <SettingRow label={`Mouse Sensitivity (${input.mouseSensitivity.toFixed(2)}x)`}>
          <div className="w-full sm:w-52">
            <Slider
              aria-label="Mouse Sensitivity"
              value={input.mouseSensitivity}
              min={0.2}
              max={3.0}
              step={0.05}
              onValueChange={(mouseSensitivity) => updateInput({ mouseSensitivity })}
            />
          </div>
        </SettingRow>

        <SettingRow label="Invert Vertical Look (Y-Axis)">
          <Switch
            aria-label="Invert Y-Axis"
            checked={input.invertY}
            onCheckedChange={(invertY) => updateInput({ invertY })}
          />
        </SettingRow>

        <SettingRow label="Hold Aim Down Sights (Mouse)" hint="Hold RMB to aim, or switch off to toggle ADS with one click.">
          <Switch
            aria-label="Hold ADS"
            checked={gameplay.holdToAds}
            onCheckedChange={(holdToAds) => updateGameplay({ holdToAds })}
          />
        </SettingRow>
      </div>

      {/* Mobile / Touch Controls & Layout Engine (Prioritized first on mobile/touch viewports) */}
      <div
        data-testid="controls-mobile-touch-section"
        className={`space-y-3 ${isMobileControlsFirst ? 'order-1' : 'order-2 pt-3 border-t border-[var(--vg-border-subtle)]'}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Hand className="w-4 h-4 text-[var(--vg-accent-amber)]" />
            <span className="font-mono text-xs uppercase tracking-wider text-[var(--vg-text-primary)]">
              Mobile &amp; Touch Control Layout
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onResumeAndTest && (
              <Button
                variant="primary"
                size="sm"
                data-testid="test-controls-in-mission"
                className="min-h-[40px]"
                onClick={onResumeAndTest}
              >
                <Play className="w-3.5 h-3.5 fill-current" /> Resume &amp; Test
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              data-testid="reset-mobile-controls"
              className="min-h-[40px]"
              onClick={() => resetMobileControlSettingsToDefaults()}
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset Mobile Defaults
            </Button>
          </div>
        </div>

        {/* Profile Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              {
                id: 'two_finger' as const,
                testId: 'profile-two-finger',
                title: 'Two-Finger Thumbs',
                desc: 'Right-thumb fire + ADS cluster.',
              },
              {
                id: 'three_finger' as const,
                testId: 'profile-three-finger',
                title: 'Three-Finger Claw',
                desc: 'Upper-left index fire + right thumb aim.',
              },
              {
                id: 'custom' as const,
                testId: 'profile-custom',
                title: 'Custom 1:1 Layout',
                desc: 'Free-placed handles in HUD editor.',
              },
            ] as const
          ).map((prof) => {
            const active = input.touchControlProfile === prof.id;
            return (
              <button
                key={prof.id}
                type="button"
                data-testid={prof.testId}
                onClick={() =>
                  updateInput({
                    touchControlProfile: TouchControlProfileSchema.parse(prof.id),
                    leftFireEnabled: prof.id === 'three_finger' ? true : input.leftFireEnabled,
                  })
                }
                className={`text-left p-3 rounded-sm border transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--vg-bg-elevated)] border-[var(--vg-accent-amber)]'
                    : 'bg-[var(--vg-bg-recessed)] border-[var(--vg-border-subtle)] hover:border-[var(--vg-border-strong)]'
                }`}
              >
                <div className="font-display text-sm font-bold uppercase text-[var(--vg-text-primary)]">
                  {prof.title}
                </div>
                <div className="text-[11px] text-[var(--vg-text-muted)] mt-0.5">{prof.desc}</div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="flex items-center justify-between bg-[var(--vg-bg-recessed)] border border-[var(--vg-border-subtle)] px-3.5 py-2.5 rounded-sm">
            <span className="text-xs text-[var(--vg-text-primary)]">Left-Side Fire Button</span>
            <Switch
              aria-label="Left-Side Fire"
              checked={input.leftFireEnabled}
              onCheckedChange={(leftFireEnabled) =>
                updateInput({ leftFireEnabled, touchControlProfile: 'custom' })
              }
            />
          </div>
          <div className="flex items-center justify-between bg-[var(--vg-bg-recessed)] border border-[var(--vg-border-subtle)] px-3.5 py-2.5 rounded-sm">
            <span className="text-xs text-[var(--vg-text-primary)]">Right-Side Fire Button</span>
            <Switch
              aria-label="Right-Side Fire"
              checked={input.rightFireEnabled}
              onCheckedChange={(rightFireEnabled) =>
                updateInput({ rightFireEnabled, touchControlProfile: 'custom' })
              }
            />
          </div>
        </div>

        <MobileControlLayoutPreview onOpenFullscreenEditor={() => setHudEditorOpen(true)} />

        <SettingRow label="Touch HUD Mode" hint="Auto displays twin-stick touch controls on touch devices.">
          <Select
            aria-label="Touch HUD Mode"
            value={input.touchMode}
            onValueChange={(v) => {
              uiStore.getState().setTouchHudOverride(null);
              updateInput({ touchMode: TouchModeSchema.parse(v) });
            }}
            options={[
              { value: 'auto', label: 'Auto (Smart Detect)' },
              { value: 'always_on', label: 'Always On' },
              { value: 'always_off', label: 'Always Off' },
            ]}
          />
        </SettingRow>

        <SettingRow label={`Touch Look Sensitivity (${input.touchSensitivity.toFixed(2)}x)`}>
          <div className="w-48 sm:w-52">
            <Slider
              aria-label="Touch Look Sensitivity"
              value={input.touchSensitivity}
              min={0.3}
              max={3.0}
              step={0.05}
              onValueChange={(touchSensitivity) => updateInput({ touchSensitivity })}
            />
          </div>
        </SettingRow>

        <SettingRow label="Mobile Aim Assist (Rotational Friction)">
          <Switch
            aria-label="Mobile Aim Assist"
            checked={input.mobileAimAssist}
            onCheckedChange={(mobileAimAssist) => updateInput({ mobileAimAssist })}
          />
        </SettingRow>

        <SettingRow label={`Fire Button Size (${Math.round(input.touchFireButtonScale * 100)}%)`}>
          <div className="w-48 sm:w-52">
            <Slider
              aria-label="Fire Button Size"
              value={input.touchFireButtonScale}
              min={0.75}
              max={1.45}
              step={0.05}
              onValueChange={(touchFireButtonScale) => updateInput({ touchFireButtonScale })}
            />
          </div>
        </SettingRow>

        <SettingRow label="ADS Touch Mode">
          <Select
            aria-label="ADS Touch Mode"
            value={input.touchAdsMode}
            onValueChange={(v) => updateInput({ touchAdsMode: TouchAdsModeSchema.parse(v) })}
            options={[
              { value: 'toggle', label: 'Toggle Aim (Recommended)' },
              { value: 'hold', label: 'Hold to Aim' },
            ]}
          />
        </SettingRow>

        <SettingRow label="Touch Fire Behavior">
          <Select
            aria-label="Touch Fire Behavior"
            value={input.touchFireBehavior}
            onValueChange={(v) =>
              updateInput({ touchFireBehavior: TouchFireBehaviorSchema.parse(v) })
            }
            options={[
              { value: 'dedicated', label: 'Dedicated Fire + ADS' },
              { value: 'ads_on_fire', label: 'ADS While Firing' },
            ]}
          />
        </SettingRow>

        <SettingRow label="Vehicle Touch Steering Mode">
          <Select
            aria-label="Vehicle Touch Steering Mode"
            value={input.touchVehicleSteeringMode}
            onValueChange={(v) =>
              updateInput({ touchVehicleSteeringMode: VehicleSteeringModeSchema.parse(v) })
            }
            options={[
              { value: 'buttons', label: 'Steering Buttons (Left / Right)' },
              { value: 'wheel', label: 'Virtual Steering Wheel' },
            ]}
          />
        </SettingRow>
      </div>

      {/* Interactive Key Bindings with Live Conflict Resolution */}
      <div className="order-3 pt-3 border-t border-[var(--vg-border-subtle)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <p className="font-mono text-xs uppercase tracking-wider text-[var(--vg-text-secondary)]">
            Key Bindings (Click to capture · ESC to cancel)
          </p>
          {pendingConflict && (
            <div
              data-testid="keybind-conflict-banner"
              className="flex flex-wrap items-center gap-2 bg-[var(--vg-accent-amber)]/15 border border-[var(--vg-accent-amber)] px-3 py-1.5 rounded-sm text-xs"
            >
              <span className="text-[var(--vg-accent-amber)] font-mono">
                {pendingConflict.code} is bound to {pendingConflict.conflictAction.toUpperCase()}.
              </span>
              <Button
                size="sm"
                variant="primary"
                data-testid="confirm-keybind-swap"
                className="h-7 px-2.5 text-[11px]"
                onClick={() => {
                  updateBinding(pendingConflict.action, pendingConflict.code);
                  setPendingConflict(null);
                }}
              >
                Swap Keys
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-[11px]"
                onClick={() => setPendingConflict(null)}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {BINDING_LABELS.map((item) => {
            const listening = rebindingAction === item.key;
            return (
              <div
                key={item.key}
                className="flex items-center justify-between bg-[var(--vg-bg-recessed)] border border-[var(--vg-border-subtle)] px-3 py-2 rounded-sm"
              >
                <span className="text-xs text-[var(--vg-text-primary)]">{item.label}</span>
                <Button
                  size="sm"
                  variant={listening ? 'primary' : 'outline'}
                  data-testid={`rebind-${item.key}`}
                  className="h-8 px-2.5 font-mono text-[11px]"
                  onClick={() => {
                    setPendingConflict(null);
                    setRebindingAction(item.key);
                  }}
                >
                  {listening ? 'Press Key...' : input.bindings[item.key]}
                </Button>
              </div>
            );
          })}
        </div>
      </div>
    </TabsContent>
  );
}
