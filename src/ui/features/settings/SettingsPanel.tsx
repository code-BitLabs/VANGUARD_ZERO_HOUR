import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import {
  AlertTriangle,
  Check,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { isEnvDevModeAllowed } from '@/src/data/devMode';
import { defaultSettingsDraftBuffer } from '@/src/storage/SettingsDraftBuffer';
import { GpuCapabilityReport } from '@/src/rendering/GpuCapabilityDetector';
import { DirectorTelemetrySnapshot } from '@/src/rendering/RenderingQualityDirector';
import {
  ControlBindings,
  ControlBindingsSchema,
  findKeybindConflict,
} from '@/src/schemas/settings.schema';
import { useAudioSettingsStore } from '@/src/stores/audioSettingsStore';
import { flushSettingsDraft, useSettingsStore } from '@/src/stores/settingsStore';
import { uiStore } from '@/src/stores/uiStore';
import { useViewportMode } from '@/src/ui/app/useViewportMode';
import { MobileHudEditorModal } from '@/src/ui/features/settings/MobileHudEditorModal';
import { Button } from '@/src/ui/primitives/Button';
import { ConfirmDialog } from '@/src/ui/primitives/ConfirmDialog';
import { Tabs, TabsList, TabsTrigger } from '@/src/ui/primitives/Tabs';
import { CommandHQTopBar, HQSectionId } from '@/src/ui/app/CommandHQTopBar';

import { SettingsDisplayTab } from './tabs/SettingsDisplayTab';
import { SettingsGraphicsTab } from './tabs/SettingsGraphicsTab';
import { SettingsAudioTab } from './tabs/SettingsAudioTab';
import { SettingsControlsTab } from './tabs/SettingsControlsTab';
import { SettingsGameplayTab } from './tabs/SettingsGameplayTab';
import { SettingsHudTab } from './tabs/SettingsHudTab';
import { SettingsAccessibilityTab } from './tabs/SettingsAccessibilityTab';
import { SettingsDeveloperTab } from './tabs/SettingsDeveloperTab';

type SettingsTabId =
  | 'display'
  | 'graphics'
  | 'audio'
  | 'controls'
  | 'gameplay'
  | 'hud'
  | 'accessibility'
  | 'developer';

export function SettingsPanel({
  onBack,
  onResumeAndTest,
  gpuReport = null,
  qualityTelemetry = null,
  onReapplyAutoGraphics,
}: {
  onBack: () => void;
  onResumeAndTest?: () => void;
  gpuReport?: GpuCapabilityReport | null;
  qualityTelemetry?: DirectorTelemetrySnapshot | null;
  onReapplyAutoGraphics?: () => GpuCapabilityReport | null;
}) {
  const display = useSettingsStore((s) => s.display);
  const graphics = useSettingsStore((s) => s.graphics);
  const input = useSettingsStore((s) => s.input);
  const gameplay = useSettingsStore((s) => s.gameplay);
  const hud = useSettingsStore((s) => s.hud);
  const accessibility = useSettingsStore((s) => s.accessibility);

  const updateDisplay = useSettingsStore((s) => s.updateDisplay);
  const updateGraphics = useSettingsStore((s) => s.updateGraphics);
  const applyQualityProfile = useSettingsStore((s) => s.applyQualityProfile);
  const updateInput = useSettingsStore((s) => s.updateInput);
  const updateBinding = useSettingsStore((s) => s.updateBinding);
  const updateGameplay = useSettingsStore((s) => s.updateGameplay);
  const updateHud = useSettingsStore((s) => s.updateHud);
  const updateAccessibility = useSettingsStore((s) => s.updateAccessibility);
  const resetCategory = useSettingsStore((s) => s.resetCategory);
  const resetDefaults = useSettingsStore((s) => s.resetDefaults);

  const audio = useAudioSettingsStore((s) => s);
  const viewport = useViewportMode();
  const isMobileControlsFirst =
    viewport.isCoarsePointer || viewport.isCompactLandscape || viewport.isPortrait;

  const [activeTab, setActiveTab] = useState<SettingsTabId>('graphics');
  const [, startSettingsTransition] = useTransition();
  const [rebindingAction, setRebindingAction] = useState<keyof ControlBindings | null>(null);
  const [pendingConflict, setPendingConflict] = useState<{
    action: keyof ControlBindings;
    code: string;
    conflictAction: keyof ControlBindings;
  } | null>(null);
  const [hudEditorOpen, setHudEditorOpen] = useState(false);
  const [confirmResetAllOpen, setConfirmResetAllOpen] = useState(false);
  const [pendingLeaveTarget, setPendingLeaveTarget] = useState<HQSectionId | 'back' | null>(null);
  const [latestGpuReport, setLatestGpuReport] = useState<GpuCapabilityReport | null>(gpuReport);

  useEffect(() => {
    return () => {
      flushSettingsDraft();
    };
  }, []);

  // Capture session baseline so user can Revert unapplied edits at any time
  const baselineRef = useRef({
    display: structuredClone(display),
    graphics: structuredClone(graphics),
    input: structuredClone(input),
    gameplay: structuredClone(gameplay),
    hud: structuredClone(hud),
    accessibility: structuredClone(accessibility),
  });

  const currentFingerprint = useMemo(
    () =>
      JSON.stringify({
        display,
        graphics,
        input,
        gameplay,
        hud,
        accessibility,
      }),
    [display, graphics, input, gameplay, hud, accessibility]
  );
  const [savedFingerprint, setSavedFingerprint] = useState(currentFingerprint);
  const isDirty = currentFingerprint !== savedFingerprint;

  useEffect(() => {
    setLatestGpuReport(gpuReport);
  }, [gpuReport]);

  useEffect(() => {
    if (!rebindingAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setRebindingAction(null);
        return;
      }
      const validated = ControlBindingsSchema.safeParse({
        ...input.bindings,
        [rebindingAction]: e.code,
      });
      if (validated.success) {
        const conflict = findKeybindConflict(input.bindings, rebindingAction, e.code);
        if (conflict) {
          setPendingConflict({
            action: rebindingAction,
            code: e.code,
            conflictAction: conflict.conflictingAction,
          });
        } else {
          updateBinding(rebindingAction, e.code);
        }
      }
      setRebindingAction(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [rebindingAction, input.bindings, updateBinding]);

  const commitBaseline = () => {
    baselineRef.current = {
      display: structuredClone(display),
      graphics: structuredClone(graphics),
      input: structuredClone(input),
      gameplay: structuredClone(gameplay),
      hud: structuredClone(hud),
      accessibility: structuredClone(accessibility),
    };
    setSavedFingerprint(currentFingerprint);
  };

  const handleRevertChanges = () => {
    const b = baselineRef.current;
    updateDisplay(b.display);
    updateGraphics(b.graphics, { preserveAutoMode: b.graphics.qualityMode === 'auto' });
    updateInput(b.input);
    updateGameplay(b.gameplay);
    updateHud(b.hud);
    updateAccessibility(b.accessibility);
    audio.resetAudio();
    uiStore.getState().showToast('Settings Reverted', 'Reverted all unsaved changes to baseline.', 'info');
  };

  const handleApplyAndSave = () => {
    defaultSettingsDraftBuffer.flushNow();
    commitBaseline();
    uiStore.getState().showToast('Settings Saved', 'Configuration saved to local tactical profile.', 'success');
  };

  const handleResetCurrentCategory = () => {
    if (activeTab === 'audio') {
      audio.resetAudio();
    } else if (activeTab !== 'developer') {
      resetCategory(activeTab);
    }
    uiStore
      .getState()
      .showToast('Category Reset', `${activeTab.toUpperCase()} settings restored to defaults.`, 'info');
  };

  const handleResetAllConfirmed = () => {
    resetDefaults();
    audio.resetAudio();
    setConfirmResetAllOpen(false);
    uiStore
      .getState()
      .showToast('Settings Restored', 'All display, graphics, audio, controls, and HUD settings reset.', 'info');
  };

  const handleRedetect = () => {
    const report = onReapplyAutoGraphics?.() ?? null;
    if (report) {
      setLatestGpuReport(report);
      uiStore
        .getState()
        .showToast(
          'Optimal Graphics Applied',
          `Auto mode selected ${report.recommendedTier.toUpperCase()} (${report.hardwareProfile.replace(/_/g, ' ')}, score ${report.score}/100).`,
          'info'
        );
    } else {
      applyQualityProfile('auto_adaptive');
    }
  };

  const executeNavigation = (target: HQSectionId | 'back') => {
    setPendingLeaveTarget(null);
    if (target === 'back') {
      onBack();
    } else if (target !== 'settings') {
      uiStore.getState().setScreen(target);
    }
  };

  const requestNavigation = (target: HQSectionId | 'back') => {
    if (target === 'settings') return;
    if (isDirty && target !== 'back') {
      setPendingLeaveTarget(target);
      return;
    }
    executeNavigation(target);
  };

  const hardwareProfileLabel = (
    qualityTelemetry?.hardwareProfile ??
    latestGpuReport?.hardwareProfile ??
    'mid_range_desktop'
  )
    .replace(/_/g, ' ')
    .toUpperCase();

  return (
    <div
      className="fixed inset-0 z-30 bg-[var(--vg-bg-canvas)]/96 flex items-center justify-center"
      style={{
        paddingTop: 'max(8px, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(8px, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(10px, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(10px, env(safe-area-inset-right, 0px))',
      }}
    >
      <div className="w-full max-w-5xl bg-[var(--vg-bg-panel)] border border-[var(--vg-border-subtle)] rounded-sm shadow-2xl flex flex-col max-h-[96dvh]">
        {/* Top Command Rail + Session Actions */}
        <div className="px-4 sm:px-6 [@media(max-height:520px)]:px-3 pt-3 [@media(max-height:520px)]:pt-2 pb-2 [@media(max-height:520px)]:pb-1.5 shrink-0">
          <CommandHQTopBar
            activeSection="settings"
            subtitle="7-Category Tactical Configuration"
            title="Settings"
            onNavigate={(target) => requestNavigation(target)}
          />

          <div className="flex flex-wrap [@media(max-height:520px)]:flex-nowrap items-center justify-between gap-1.5 sm:gap-2 [@media(max-height:520px)]:gap-1.5 pt-2 [@media(max-height:520px)]:pt-1 [@media(max-height:520px)]:overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-1.5 text-xs font-mono shrink-0">
              {isDirty ? (
                <span
                  data-testid="settings-dirty-banner"
                  className="inline-flex items-center gap-1 text-[var(--vg-accent-amber)] whitespace-nowrap"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="[@media(max-height:520px)]:hidden">
                    Modified in this session (live preview active)
                  </span>
                  <span className="hidden [@media(max-height:520px)]:inline text-[11px]">
                    Modified
                  </span>
                </span>
              ) : (
                <span className="text-[var(--vg-text-muted)] [@media(max-height:520px)]:hidden">
                  Profile synced · Changes preview live
                </span>
              )}
            </div>

            <div className="flex flex-wrap [@media(max-height:520px)]:flex-nowrap items-center gap-1.5 sm:gap-2 ml-auto shrink-0">
              {isDirty && (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    data-testid="settings-revert-btn"
                    className="min-h-[38px] [@media(pointer:coarse)]:min-h-[42px] px-2.5 sm:px-3 text-xs whitespace-nowrap shrink-0"
                    onClick={handleRevertChanges}
                  >
                    <Undo2 className="w-3.5 h-3.5" /> Revert
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    data-testid="settings-apply-btn"
                    className="min-h-[38px] [@media(pointer:coarse)]:min-h-[42px] px-2.5 sm:px-3 text-xs whitespace-nowrap shrink-0"
                    onClick={handleApplyAndSave}
                  >
                    <Check className="w-3.5 h-3.5" /> Save Snapshot
                  </Button>
                </>
              )}
              {activeTab !== 'developer' && (
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="settings-reset-category-btn"
                  className="min-h-[38px] [@media(pointer:coarse)]:min-h-[42px] px-2.5 sm:px-3 text-xs whitespace-nowrap shrink-0"
                  onClick={handleResetCurrentCategory}
                >
                  Reset Tab
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                data-testid="settings-reset-all-btn"
                className="min-h-[38px] [@media(pointer:coarse)]:min-h-[42px] px-2.5 sm:px-3 text-xs whitespace-nowrap shrink-0"
                onClick={() => setConfirmResetAllOpen(true)}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset All
              </Button>
              <Button
                variant="secondary"
                size="sm"
                className="min-h-[38px] [@media(pointer:coarse)]:min-h-[42px] px-4 text-xs whitespace-nowrap shrink-0"
                onClick={() => {
                  commitBaseline();
                  onBack();
                }}
              >
                Done
              </Button>
            </div>
          </div>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(v) =>
            startSettingsTransition(() => {
              setActiveTab(v as SettingsTabId);
            })
          }
          className="flex-1 flex flex-col overflow-hidden px-3 sm:px-6 [@media(max-height:520px)]:px-3 pb-4 [@media(max-height:520px)]:pb-2"
        >
          <div className="relative mb-3 [@media(max-height:520px)]:mb-1.5 shrink-0">
            <TabsList className="min-h-[44px] [@media(pointer:coarse)]:min-h-[48px] py-1 px-1.5 w-full max-w-full overflow-x-auto flex-nowrap lg:flex-wrap justify-start [scrollbar-width:none] [&::-webkit-scrollbar]:hidden overscroll-x-contain">
              <TabsTrigger value="display" className="min-h-[36px] [@media(pointer:coarse)]:min-h-[42px] px-3 py-1 whitespace-nowrap shrink-0">Display</TabsTrigger>
              <TabsTrigger value="graphics" className="min-h-[36px] [@media(pointer:coarse)]:min-h-[42px] px-3 py-1 whitespace-nowrap shrink-0">Graphics</TabsTrigger>
              <TabsTrigger value="audio" className="min-h-[36px] [@media(pointer:coarse)]:min-h-[42px] px-3 py-1 whitespace-nowrap shrink-0">Audio</TabsTrigger>
              <TabsTrigger value="controls" className="min-h-[36px] [@media(pointer:coarse)]:min-h-[42px] px-3 py-1 whitespace-nowrap shrink-0">Controls &amp; Keys</TabsTrigger>
              <TabsTrigger value="gameplay" className="min-h-[36px] [@media(pointer:coarse)]:min-h-[42px] px-3 py-1 whitespace-nowrap shrink-0">Gameplay</TabsTrigger>
              <TabsTrigger value="hud" className="min-h-[36px] [@media(pointer:coarse)]:min-h-[42px] px-3 py-1 whitespace-nowrap shrink-0">HUD</TabsTrigger>
              <TabsTrigger value="accessibility" className="min-h-[36px] [@media(pointer:coarse)]:min-h-[42px] px-3 py-1 whitespace-nowrap shrink-0">Accessibility</TabsTrigger>
              {isEnvDevModeAllowed() && (
                <TabsTrigger value="developer" className="min-h-[36px] [@media(pointer:coarse)]:min-h-[42px] px-3 py-1 whitespace-nowrap shrink-0">Developer Tools</TabsTrigger>
              )}
            </TabsList>
            <div aria-hidden="true" className="pointer-events-none absolute right-0 top-0 bottom-0 w-6 bg-gradient-to-l from-[var(--vg-bg-panel)] to-transparent lg:hidden" />
          </div>

          <div className="flex-1 overflow-y-auto pr-1 space-y-3">
            <SettingsDisplayTab />
            <SettingsGraphicsTab
              hardwareProfileLabel={hardwareProfileLabel}
              qualityTelemetry={qualityTelemetry}
              latestGpuReport={latestGpuReport}
              handleRedetect={handleRedetect}
              startSettingsTransition={startSettingsTransition}
            />
            <SettingsAudioTab />
            <SettingsControlsTab
              isMobileControlsFirst={isMobileControlsFirst}
              onResumeAndTest={onResumeAndTest}
              setHudEditorOpen={setHudEditorOpen}
              rebindingAction={rebindingAction}
              setRebindingAction={setRebindingAction}
              pendingConflict={pendingConflict}
              setPendingConflict={setPendingConflict}
            />
            <SettingsGameplayTab />
            <SettingsHudTab />
            <SettingsAccessibilityTab />
            {isEnvDevModeAllowed() && <SettingsDeveloperTab />}
          </div>
        </Tabs>
      </div>

      {hudEditorOpen && <MobileHudEditorModal onClose={() => setHudEditorOpen(false)} />}

      <ConfirmDialog
        open={confirmResetAllOpen}
        onOpenChange={setConfirmResetAllOpen}
        title="Reset All Settings?"
        description="This restores Display, Graphics, Audio, Controls, Gameplay, HUD, and Accessibility settings to factory tactical defaults. Campaign progress and Armory unlocks are not affected."
        confirmLabel="Reset All Settings"
        variant="danger"
        onConfirm={handleResetAllConfirmed}
      />

      <ConfirmDialog
        open={pendingLeaveTarget !== null}
        onOpenChange={(open) => {
          if (!open) setPendingLeaveTarget(null);
        }}
        title="Save Settings Before Leaving?"
        description="You changed configuration values during this session. Save and continue, or cancel to keep adjusting."
        confirmLabel="Save & Leave"
        cancelLabel="Stay in Settings"
        onConfirm={() => {
          commitBaseline();
          if (pendingLeaveTarget) executeNavigation(pendingLeaveTarget);
        }}
      />
    </div>
  );
}
