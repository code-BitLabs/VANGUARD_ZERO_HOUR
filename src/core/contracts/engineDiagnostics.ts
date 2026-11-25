/**
 * Frame-level engine diagnostics published to the reactive session store.
 *
 * Leaf contract: produced by `PerformanceMonitor`, consumed by `gameSessionStore`
 * and debug UI. Kept out of either owner so neither depends on the other.
 */
export interface EngineDiagnosticsSnapshot {
  fps: number;
  frameMs: number;
  physicsMs: number;
  aiMs: number;
  gameplayMs: number;
  renderSubmitMs: number;
  drawCalls: number;
  triangles: number;
  activeGeometries: number;
  activeTextures: number;
  activeSharedRes: number;
  activeMissionRes: number;
  activePooledVfx: number;
  activeAudioVoices: number;
  activeEnemies: number;
  renderScale: number;
  governorTier: string;
  fps1PercentLow?: number;
  renderWidth?: number;
  renderHeight?: number;
  pixelRatio?: number;
  memoryUsedMb?: number | null;
}
