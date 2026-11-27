import { useRef, useState } from 'react';
import { ignoreSafely } from '@/src/core/safeIgnore';
import { Car, Maximize2, User } from 'lucide-react';import { TouchControlId, VehicleTouchControlId } from '@/src/schemas/settings.schema';
import { useSettingsStore } from '@/src/stores/settingsStore';
import {
  computeMobileHudLayout,
  computeMobileVehicleHudLayout,
} from '@/src/ui/features/hud/mobileHudLayoutEngine';
import { Button } from '@/src/ui/primitives/Button';
import {
  applyControlMoveToStore,
  applyVehicleControlMoveToStore,
} from './controlLayoutMutations';

export function MobileControlLayoutPreview({
  onOpenFullscreenEditor,
}: {
  onOpenFullscreenEditor: () => void;
}) {
  const input = useSettingsStore((s) => s.input);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [previewMode, setPreviewMode] = useState<'infantry' | 'vehicle'>('infantry');
  const [draggingInfantryId, setDraggingInfantryId] = useState<TouchControlId | null>(null);
  const [draggingVehicleId, setDraggingVehicleId] = useState<VehicleTouchControlId | null>(null);

  const refWidth = 844;
  const refHeight = 390;
  const layout = computeMobileHudLayout(
    input,
    { width: refWidth, height: refHeight },
    { inVehicle: false, grenadeCount: 2, c4DeployedCount: 0 }
  );
  const vehicleLayout = computeMobileVehicleHudLayout(input, {
    width: refWidth,
    height: refHeight,
  });

  const handleDragMove = (clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const normX = (clientX - rect.left) / rect.width;
    const normY = (clientY - rect.top) / rect.height;
    if (previewMode === 'infantry' && draggingInfantryId) {
      applyControlMoveToStore(draggingInfantryId, normX, normY);
    } else if (previewMode === 'vehicle' && draggingVehicleId) {
      applyVehicleControlMoveToStore(draggingVehicleId, normX, normY);
    }
  };

  const profileLabel =
    previewMode === 'vehicle'
      ? `Vehicle Driving HUD (${input.touchVehicleSteeringMode === 'wheel' ? 'Wheel' : 'Buttons'}${
          input.touchVehicleLeftHanded ? ' · Left-Handed' : ''
        })`
      : input.touchControlProfile === 'three_finger'
        ? 'Three-Finger Claw Mode'
        : input.touchControlProfile === 'custom'
          ? 'Custom Layout Mode'
          : 'Two-Finger Thumb Mode';

  const overlapCount =
    previewMode === 'vehicle'
      ? vehicleLayout.overlappingPairs.length
      : layout.overlappingPairs.length;

  const leftMoveTopPct = Math.round((layout.leftMoveZoneTopPx / refHeight) * 100);
  const topLeftHudLeftPct = Math.round((layout.topLeftHudLeftPx / refWidth) * 100);

  return (
    <div
      data-testid="control-layout-preview"
      data-profile={input.touchControlProfile}
      data-preview-mode={previewMode}
      className="bg-[#0B0E11] border border-zinc-800 rounded-sm p-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-[#141920] p-0.5 rounded-xs border border-zinc-800">
            <button
              type="button"
              data-testid="preview-mode-infantry"
              onClick={() => setPreviewMode('infantry')}
              className={`px-2 py-1 rounded-xs font-mono text-[10px] font-bold uppercase flex items-center gap-1 ${
                previewMode === 'infantry'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <User className="w-3 h-3" /> Infantry HUD
            </button>
            <button
              type="button"
              data-testid="preview-mode-vehicle"
              onClick={() => setPreviewMode('vehicle')}
              className={`px-2 py-1 rounded-xs font-mono text-[10px] font-bold uppercase flex items-center gap-1 ${
                previewMode === 'vehicle'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Car className="w-3 h-3" /> Vehicle HUD
            </button>
          </div>

          <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-200">
            <span className="text-amber-400 font-bold">{profileLabel}</span>
          </span>
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-xs bg-emerald-500/15 border border-emerald-500/40 text-emerald-300">
            {overlapCount === 0 ? '0 Overlaps' : `${overlapCount} Overlap`}
          </span>
        </div>

        <Button
          variant="secondary"
          size="sm"
          data-testid="open-fullscreen-hud-editor"
          className="min-h-[34px] text-[11px]"
          onClick={onOpenFullscreenEditor}
        >
          <Maximize2 className="w-3.5 h-3.5" /> Customize HUD Layout (1:1 Editor)
        </Button>
      </div>

      <div
        ref={containerRef}
        style={{
          opacity: previewMode === 'vehicle' ? input.touchVehicleButtonOpacity : input.touchButtonOpacity,
          touchAction: 'pan-y',
        }}
        onPointerMove={(e) => {
          if (!draggingInfantryId && !draggingVehicleId) return;
          e.stopPropagation();
          handleDragMove(e.clientX, e.clientY);
        }}
        onPointerUp={() => {
          setDraggingInfantryId(null);
          setDraggingVehicleId(null);
        }}
        onPointerCancel={() => {
          setDraggingInfantryId(null);
          setDraggingVehicleId(null);
        }}
        onLostPointerCapture={() => {
          setDraggingInfantryId(null);
          setDraggingVehicleId(null);
        }}
        className="relative w-full aspect-[844/390] max-h-[250px] bg-gradient-to-b from-[#131922] via-[#10151c] to-[#0b0e12] border border-zinc-700/80 rounded-sm overflow-hidden select-none"
      >
        {previewMode === 'infantry' ? (
          <>
            <div
              style={{ top: `${leftMoveTopPct}%` }}
              className="absolute left-0 w-[40%] bottom-0 border-r border-t border-dashed border-amber-400/20 bg-amber-500/[0.03] flex items-end justify-start p-2"
            >
              <span className="font-mono text-[8px] uppercase text-amber-300/60">
                Left Thumb: 360° Move Zone
              </span>
            </div>
            {leftMoveTopPct > 0 && (
              <div
                style={{ height: `${leftMoveTopPct}%` }}
                className="absolute left-0 top-0 w-[40%] border-r border-dashed border-red-400/20 bg-red-500/[0.03] p-1.5 flex items-start justify-start"
              >
                <span className="font-mono text-[8px] uppercase text-red-300/70">
                  Left Index: Claw Fire Zone
                </span>
              </div>
            )}
            <div className="absolute left-[40%] right-0 top-0 bottom-0 bg-cyan-500/[0.02] flex items-center justify-center">
              <span className="font-mono text-[9px] uppercase tracking-widest text-cyan-300/45">
                Right Thumb: Unrestricted 360° Camera Look Surface
              </span>
            </div>

            <div
              data-testid="preview-top-left-hud"
              style={{ left: `${topLeftHudLeftPct}%` }}
              className="absolute top-1.5 flex items-center gap-1.5 bg-[#0B0E11]/85 border border-white/15 px-1.5 py-0.5 rounded-xs transition-all"
            >
              <div className="w-4 h-4 rounded-full border border-cyan-400/60 flex items-center justify-center">
                <div className="w-1 h-1 rounded-full bg-cyan-400" />
              </div>
              <div className="font-mono text-[8px] text-zinc-200 leading-tight">
                <div>OBJ: Garrison 0/10</div>
                <div className="text-[7px] text-emerald-400">ARM 100 · HP 100</div>
              </div>
            </div>

            <div className="absolute top-1.5 left-1/2 -translate-x-1/2 bg-[#0B0E11]/80 border border-white/15 px-2 py-0.5 rounded-xs font-mono text-[8px] text-amber-400">
              360° N · SCORE 420 · 01:15
            </div>

            <div className="absolute top-1.5 right-2 bg-[#0B0E11]/80 border border-white/15 px-1.5 py-0.5 rounded-xs font-mono text-[8px] text-zinc-200">
              M416-V 30/180
            </div>

            {layout.visibleControls.map((ctrl) => {
              const leftPct = (ctrl.left / refWidth) * 100;
              const topPct = (ctrl.top / refHeight) * 100;
              const widthPct = (ctrl.width / refWidth) * 100;
              const heightPct = (ctrl.height / refHeight) * 100;

              const isFire = ctrl.id === 'fire_left' || ctrl.id === 'fire_right';
              const isPrimaryFireHandle =
                ctrl.id === 'fire_right' ||
                (ctrl.id === 'fire_left' && !layout.controls.fire_right.visible);

              const testId = isPrimaryFireHandle
                ? 'preview-fire-handle'
                : ctrl.id === 'ads'
                  ? 'preview-ads-handle'
                  : `preview-handle-${ctrl.id}`;

              return (
                <button
                  key={ctrl.id}
                  type="button"
                  data-testid={testId}
                  data-control-id={ctrl.id}
                  aria-label={`Preview ${ctrl.label}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch (error) {
                      ignoreSafely('hud-preview:infantry-capture', error);
                    }
                    setDraggingInfantryId(ctrl.id);
                  }}
                  onPointerUp={(e) => {
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch (error) {
                      ignoreSafely('hud-preview:infantry-release', error);
                    }
                    setDraggingInfantryId(null);
                  }}
                  onPointerCancel={(e) => {
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch (error) {
                      ignoreSafely('hud-preview:infantry-release', error);
                    }
                    setDraggingInfantryId(null);
                  }}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${widthPct}%`,
                    height: `${heightPct}%`,
                  }}
                  className={`absolute flex flex-col items-center justify-center font-mono text-[7px] font-bold uppercase cursor-grab active:cursor-grabbing shadow-md rounded-full ${
                    isFire
                      ? 'bg-amber-500/45 border-2 border-amber-300 text-white'
                      : ctrl.id === 'ads'
                        ? 'bg-cyan-500/40 border border-cyan-300 text-cyan-100'
                        : ctrl.id === 'move_joystick'
                          ? 'bg-[#0B0E11]/70 border border-amber-400/60 text-amber-200'
                          : 'bg-[#0B0E11]/80 border border-white/25 text-zinc-200'
                  }`}
                >
                  <span>{ctrl.shortLabel}</span>
                </button>
              );
            })}
          </>
        ) : (
          <>
            <div className="absolute inset-0 bg-cyan-500/[0.02] flex items-center justify-center">
              <span className="font-mono text-[9px] uppercase tracking-widest text-cyan-300/45">
                PUBG-Style Vehicle HUD · Independent Camera Drag Surface
              </span>
            </div>

            {vehicleLayout.visibleControls.map((ctrl) => {
              const leftPct = (ctrl.left / refWidth) * 100;
              const topPct = (ctrl.top / refHeight) * 100;
              const widthPct = (ctrl.width / refWidth) * 100;
              const heightPct = (ctrl.height / refHeight) * 100;

              return (
                <button
                  key={ctrl.id}
                  type="button"
                  data-testid={`preview-veh-handle-${ctrl.id}`}
                  data-control-id={ctrl.id}
                  aria-label={`Preview ${ctrl.label}`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    try {
                      e.currentTarget.setPointerCapture(e.pointerId);
                    } catch (error) {
                      ignoreSafely('hud-preview:vehicle-capture', error);
                    }
                    setDraggingVehicleId(ctrl.id);
                  }}
                  onPointerUp={(e) => {
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch (error) {
                      ignoreSafely('hud-preview:vehicle-release', error);
                    }
                    setDraggingVehicleId(null);
                  }}
                  onPointerCancel={(e) => {
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch (error) {
                      ignoreSafely('hud-preview:vehicle-release', error);
                    }
                    setDraggingVehicleId(null);
                  }}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${widthPct}%`,
                    height: `${heightPct}%`,
                  }}
                  className={`absolute flex flex-col items-center justify-center font-mono text-[7px] font-bold uppercase cursor-grab active:cursor-grabbing shadow-md rounded-lg ${
                    ctrl.id === 'veh_gas'
                      ? 'bg-emerald-500/45 border-2 border-emerald-300 text-white'
                      : ctrl.id === 'veh_brake_reverse'
                        ? 'bg-red-500/45 border-2 border-red-300 text-white'
                        : 'bg-[#0B0E11]/85 border border-amber-400/70 text-amber-200'
                  }`}
                >
                  <span>{ctrl.shortLabel}</span>
                </button>
              );
            })}
          </>
        )}
      </div>
    </div>
  );
}

