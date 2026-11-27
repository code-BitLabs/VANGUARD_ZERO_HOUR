import { ResourceManager } from '@/src/core/ResourceManager';
import { ignoreSafely } from '@/src/core/safeIgnore';
import { AudioSettings, AudioSettingsSchema } from '@/src/schemas/settings.schema';
import { WeaponId } from '@/src/schemas/weapon.schema';
import { MusicMood } from './MusicCatalog';
import { MusicPlayerController } from './MusicPlayerController';
import {
  buildImpulseResponseBuffer,
  ORDNANCE_SOUNDS,
  RELOAD_FOLEY_SOUNDS,
  SoundId,
  synthesizeLayeredSound,
  WEAPON_SHOT_SOUNDS,
} from './SfxSynthesizer';
import type { SpatialAcousticEngine, ImpactSurfaceMaterial, SpatialAudioComputeInput } from './SpatialAcousticEngine';
import { AudioBufferPrewarmer } from './AudioBufferPrewarmer';

export type { SoundId } from './SfxSynthesizer';

export type ReloadStageId = 'MAG_OUT' | 'MAG_IN' | 'CHAMBER';

import {
  AudioVoicePool,
  classifySoundCategory,
  type ActiveVoice,
  type VoiceCategory,
} from './AudioVoicePool';

export type { ActiveVoice, VoiceCategory };

/**
 * Radio cue priority -> how long the cue owns the mix. Shared by the music duck and the spatial
 * radio duck so both buses breathe on the same accents instead of drifting out of phase.
 * BANTER is conversational filler and never ducks anything.
 */
const RADIO_DUCK_WINDOW_SEC: Record<'CRITICAL' | 'TACTICAL' | 'BANTER', number> = {
  CRITICAL: 2.6,
  TACTICAL: 1.8,
  BANTER: 0,
};

const CORE_PREWARM_SOUND_IDS: readonly SoundId[] = [
  'shot_rifle',
  'shot_pistol',
  'shot_smg',
  'shot_lmg',
  'shot_shotgun',
  'shot_sniper',
  'shot_grenade_launcher',
  'shot_rocket',
  'shot_missile',
  'shot_suppressed',
  'hit_marker',
  'headshot',
  'armor_hit',
  'armor_break',
  'kill_confirm',
  'bullet_crack',
  'enemy_bark_flank',
  'enemy_bark_frag',
  'empty_click',
  'mag_out',
  'mag_in',
  'chamber',
  'bolt_cycle',
  'pump_cycle',
  'drum_index',
  'reload',
  'footstep',
  'jump',
  'hurt',
  'explosion',
  'explosion_heavy',
  'c4_place',
  'c4_plant',
  'c4_beep',
  'bomb_whistle',
  'bomb_drop',
  'lock_beep',
  'lock_ready',
  'enemy_callout',
  'objective_complete',
  'pickup_health',
  'squad_order_confirm',
  'operator_downed_alarm',
  'ui_click',
  'engine',
  'nuke_alarm',
  'nuke_siren',
  'explosion_nuke',
  'nuke_detonation',
];

/**
 * TRN-08: Hybrid Layered Tactical Audio Pipeline.
 * - 4-layer stereo weapon & ordnance synthesis (Mechanical transient, Mid body, Sub-bass punch, Stereo tail)
 * - Stage-synchronized reload Foley (mag_out, mag_in, chamber, bolt_cycle, pump_cycle, drum_index) with instant cancellation
 * - Shared ConvolverNode impulse-response reverb bus
 * - 32-voice deterministic priority pool with category caps and distance attenuation
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private dialogueGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbReturnGain: GainNode | null = null;
  private buffers = new Map<SoundId, AudioBuffer>();
  private readonly voicePool = new AudioVoicePool();
  private voiceSeq = 0;
  private unlocked = false;
  private suspendedByLifecycle = false;
  private settings: AudioSettings;
  private listenerPos = { x: 0, y: 1.7, z: 0 };
  private readonly musicController: MusicPlayerController;

  private activeLoopNodes: Array<{ stop: () => void }> = [];
  private radioVoiceCueCount = 0;
  private spatialAcoustics: SpatialAcousticEngine | null = null;
  /** Mirror of `settings.radioDucking`; the only input the ducking decision needs from the store. */
  private radioDuckingEnabled: boolean;
  /** Seconds left in the current radio duck window; decayed by `tick` so it never needs a timer. */
  private radioDuckingRemainingSec = 0;
  /** Last value forwarded to the spatial mix, so a per-frame tick does not spam the engine. */
  private radioDuckingPublished = false;
  private readonly prewarmer = new AudioBufferPrewarmer({
    isReady: () => this.ctx !== null,
    hasBuffer: (id) => this.buffers.has(id),
    buildBuffer: (id) => {
      this.getOrCreateBuffer(id);
    },
  });
  private spatialOcclusionProbe:
    | ((lx: number, ly: number, lz: number, sx: number, sy: number, sz: number) => boolean)
    | null = null;
  private occlusionBudgetWindowStartMs = 0;
  private occlusionChecksInWindow = 0;
  private lastOccludedSpatialCount = 0;

  constructor(
    private readonly resourceManager: ResourceManager,
    initialSettings: Partial<AudioSettings>,
    onMusicPreferenceChange?: (prefs: {
      musicTrackId: string;
      musicShuffle: boolean;
      musicRepeatMode: 'all' | 'one' | 'off';
      musicEnabled: boolean;
    }) => void
  ) {
    const parsed = AudioSettingsSchema.parse(initialSettings);
    this.settings = parsed;
    this.radioDuckingEnabled = parsed.radioDucking;
    this.musicController = new MusicPlayerController({
      initialTrackId: parsed.musicTrackId,
      initialShuffle: parsed.musicShuffle,
      initialRepeatMode: parsed.musicRepeatMode,
      onPreferenceChange: onMusicPreferenceChange,
    });
    this.musicController.syncPreferences({
      musicEnabled: parsed.musicEnabled,
      musicTrackId: parsed.musicTrackId,
      musicShuffle: parsed.musicShuffle,
      musicRepeatMode: parsed.musicRepeatMode,
    });
  }

  public getMusicController(): MusicPlayerController {
    return this.musicController;
  }

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch((error: unknown) =>
          ignoreSafely('audio:unlock-resume', error)
        );
      }
      return;
    }

    try {
      const globalAudio = globalThis as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const AudioCtx = globalAudio.AudioContext || globalAudio.webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.dialogueGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.ambienceGain = this.ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.dialogueGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.ambienceGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.musicController.attachAudioContext(this.ctx, this.musicGain);
      this.setupSharedReverbBus();
      this.applySettings(this.settings);
      this.unlocked = true;
      this.schedulePrewarm();
    } catch (error) {
      ignoreSafely('audio:unlock', error);
    }
  }

  private setupSharedReverbBus(): void {
    if (!this.ctx || !this.sfxGain) return;
    try {
      const convolver = this.ctx.createConvolver();
      const returnGain = this.ctx.createGain();
      returnGain.gain.value = 0.22;
      convolver.buffer = buildImpulseResponseBuffer(this.ctx, 1.15);
      convolver.connect(returnGain);
      returnGain.connect(this.sfxGain);
      this.reverbNode = convolver;
      this.reverbReturnGain = returnGain;
    } catch {
      this.reverbNode = null;
      this.reverbReturnGain = null;
    }
  }

  public applySettings(settings: Partial<AudioSettings>): void {
    const parsed = AudioSettingsSchema.parse({ ...this.settings, ...settings });
    this.settings = parsed;
    // Ducking is a mix decision, not a gain ramp, so it must land even before the context unlocks
    // (and before the early return below) — the toggle has to take effect mid-cue.
    this.radioDuckingEnabled = parsed.radioDucking;
    this.publishRadioDucking();
    this.musicController.syncPreferences({
      musicEnabled: parsed.musicEnabled,
      musicTrackId: parsed.musicTrackId,
      musicShuffle: parsed.musicShuffle,
      musicRepeatMode: parsed.musicRepeatMode,
    });
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.musicGain || !this.ambienceGain) {
      return;
    }

    const now = this.ctx.currentTime;
    const master = this.suspendedByLifecycle || parsed.muted ? 0 : parsed.masterVolume;
    // Scale music bus slightly (0.58 headroom factor) so even high slider positions never drown out gunfire or callouts
    const effectiveMusic = parsed.musicEnabled ? parsed.musicVolume * 0.58 : 0;
    this.masterGain.gain.setTargetAtTime(master, now, 0.03);
    this.sfxGain.gain.setTargetAtTime(parsed.sfxVolume, now, 0.02);
    if (this.dialogueGain) {
      this.dialogueGain.gain.setTargetAtTime(parsed.dialogueVolume ?? 0.9, now, 0.02);
    }
    this.musicGain.gain.setTargetAtTime(effectiveMusic, now, 0.04);
    this.ambienceGain.gain.setTargetAtTime(parsed.ambienceVolume, now, 0.03);
  }

  public duckMusicForDialogue(durationSec = 2.6, duckLevel = 0.32): void {
    this.musicController.duckForDialogue(durationSec, duckLevel);
  }

  public applyAdaptiveMusicMood(mood: MusicMood, forceImmediate = false): Promise<boolean> {
    if (!this.settings.musicEnabled) return Promise.resolve(false);
    return this.musicController.applyAdaptiveMood(mood, forceImmediate);
  }

  /**
   * Attaches the spatial mix. Radio ducking is applied here so the setting has a single owner:
   * the audio manager decides when traffic owns the mix, the acoustics engine only renders it.
   */
  public attachSpatialAcoustics(acoustics: SpatialAcousticEngine | null): void {
    this.spatialAcoustics = acoustics;
    // A new engine starts unducked, so the published state must be republished rather than assumed.
    this.radioDuckingPublished = false;
    this.publishRadioDucking();
  }

  /** Forwards the duck decision only on change — `tick` calls this every frame. */
  private publishRadioDucking(): void {
    if (!this.spatialAcoustics) return;
    const active = this.radioDuckingEnabled && this.radioDuckingRemainingSec > 0;
    if (active === this.radioDuckingPublished) return;
    this.radioDuckingPublished = active;
    this.spatialAcoustics.setRadioDucking(active);
  }

  public tick(dt: number): void {
    this.musicController.tick(dt);
    if (this.radioDuckingRemainingSec > 0) {
      this.radioDuckingRemainingSec = Math.max(0, this.radioDuckingRemainingSec - Math.max(0, dt));
    }
    this.publishRadioDucking();
  }

  public isSuspendedByLifecycle(): boolean {
    return this.suspendedByLifecycle;
  }

  public getMaxVoiceCapacity(): number {
    return this.voicePool.getMaxVoiceCapacity();
  }

  public getActiveVoiceCount(): number {
    return this.voicePool.getActiveVoiceCount();
  }

  public getActiveVoicesSnapshot(): readonly ActiveVoice[] {
    return this.voicePool.getVoices();
  }

  public hasSharedReverbBus(): boolean {
    return this.reverbNode !== null && this.reverbReturnGain !== null;
  }

  public getRadioVoiceCueCount(): number {
    return this.radioVoiceCueCount;
  }

  public setSpatialOcclusionProbe(
    probe:
      | ((lx: number, ly: number, lz: number, sx: number, sy: number, sz: number) => boolean)
      | null
  ): void {
    this.spatialOcclusionProbe = probe;
  }

  public getOccludedSpatialCount(): number {
    return this.lastOccludedSpatialCount;
  }

  /**
   * TRN-46 / TRN-47 Procedural Tactical Radio Voice Signature.
   * Synthesizes a clean, non-fatiguing radio squelch + operator-distinct vocal cadence
   * strictly routed through dialogueGain (honoring dialogueVolume & mute) and gently
   * ducking background music on CRITICAL alerts without touching manual track selection.
   */
  public playOperatorRadioVoice(
    voiceProfile: {
      basePitchHz: number;
      formantPitchHz: number;
      cadenceMs: number;
      radioClickHz: number;
    },
    priority: 'CRITICAL' | 'TACTICAL' | 'BANTER' = 'TACTICAL'
  ): void {
    this.radioVoiceCueCount++;
    const duckWindowSec = RADIO_DUCK_WINDOW_SEC[priority];
    if (!this.settings.muted && duckWindowSec > 0) {
      this.duckMusicForDialogue(duckWindowSec, priority === 'CRITICAL' ? 0.34 : 0.52);
    }
    // Open (or extend) the radio duck window before the context guard: the window is a mix
    // decision and must track the cue even while the graph is still locked or headless.
    this.radioDuckingRemainingSec = Math.max(this.radioDuckingRemainingSec, duckWindowSec);
    this.publishRadioDucking();

    if (!this.ctx || !this.dialogueGain || this.settings.muted) {
      return;
    }

    try {
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const bandpass = this.ctx.createBiquadFilter();
      const env = this.ctx.createGain();

      bandpass.type = 'bandpass';
      bandpass.frequency.setValueAtTime(Math.max(400, Math.min(2600, voiceProfile.formantPitchHz)), now);
      bandpass.Q.setValueAtTime(2.6, now);

      const durSec = Math.max(0.14, Math.min(0.32, (voiceProfile.cadenceMs / 1000) * 1.4));
      const gainPeak = priority === 'CRITICAL' ? 0.24 : priority === 'TACTICAL' ? 0.17 : 0.12;

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(voiceProfile.radioClickHz, now);
      osc.frequency.setValueAtTime(voiceProfile.basePitchHz, now + 0.025);
      osc.frequency.linearRampToValueAtTime(voiceProfile.basePitchHz * 1.12, now + durSec * 0.55);
      osc.frequency.linearRampToValueAtTime(voiceProfile.basePitchHz * 0.94, now + durSec - 0.02);
      osc.frequency.setValueAtTime(voiceProfile.radioClickHz * 0.85, now + durSec - 0.015);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(gainPeak, now + 0.018);
      env.gain.setValueAtTime(gainPeak * 0.78, now + durSec * 0.65);
      env.gain.exponentialRampToValueAtTime(0.0001, now + durSec);

      osc.connect(bandpass);
      bandpass.connect(env);
      env.connect(this.dialogueGain);

      osc.start(now);
      osc.stop(now + durSec + 0.02);
      osc.onended = () => {
        try {
          osc.disconnect();
          bandpass.disconnect();
          env.disconnect();
        } catch (error) {
          ignoreSafely('audio:radio-voice-cleanup', error);
        }
      };
    } catch (error) {
      ignoreSafely('audio:radio-voice-graph', error);
    }
  }

  public updateListener(
    posX: number,
    posY: number,
    posZ: number,
    fwdX: number,
    fwdY: number,
    fwdZ: number
  ): void {
    this.listenerPos.x = posX;
    this.listenerPos.y = posY;
    this.listenerPos.z = posZ;
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = posX;
      l.positionY.value = posY;
      l.positionZ.value = posZ;
      l.forwardX.value = fwdX;
      l.forwardY.value = fwdY;
      l.forwardZ.value = fwdZ;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else if (typeof l.setPosition === 'function') {
      l.setPosition(posX, posY, posZ);
      l.setOrientation(fwdX, fwdY, fwdZ, 0, 1, 0);
    }
  }

  public hasCachedBuffer(id: SoundId): boolean {
    return this.buffers.has(id);
  }

  public getCachedBufferCount(): number {
    return this.buffers.size;
  }

  public schedulePrewarm(prioritySounds: readonly SoundId[] = CORE_PREWARM_SOUND_IDS): void {
    this.prewarmer.schedule(prioritySounds);
  }

  public prewarmBuffersSync(ids: readonly SoundId[] = CORE_PREWARM_SOUND_IDS): number {
    return this.prewarmer.prewarmSync(ids);
  }

  private cancelScheduledPrewarm(): void {
    this.prewarmer.cancel();
  }

  private getOrCreateBuffer(id: SoundId): AudioBuffer | null {
    if (!this.ctx) return null;
    const existing = this.buffers.get(id);
    if (existing) return existing;

    const created = synthesizeLayeredSound(this.ctx, id);
    this.buffers.set(id, created);
    return created;
  }

  private ensureVoiceSlot(category: VoiceCategory, priority: number): boolean {
    return this.voicePool.ensureVoiceSlot(category, priority);
  }

  public cancelReloadFoley(): number {
    return this.voicePool.cancelCategory('reload_foley');
  }

  public playReloadStageFoley(weaponId: WeaponId, stage: ReloadStageId): void {
    if (stage === 'MAG_OUT') {
      if (weaponId === 'grenade_launcher') {
        this.play2D('drum_index', 5, 0.52);
      } else if (weaponId === 'shotgun') {
        this.play2D('pump_cycle', 5, 0.5);
      } else {
        this.play2D('mag_out', 5, 0.54);
      }
    } else if (stage === 'MAG_IN') {
      if (weaponId === 'grenade_launcher') {
        this.play2D('drum_index', 5, 0.56);
      } else {
        this.play2D('mag_in', 5, 0.58);
      }
    } else if (stage === 'CHAMBER') {
      if (weaponId === 'sniper_rifle') {
        this.play2D('bolt_cycle', 6, 0.62);
      } else if (weaponId === 'shotgun') {
        this.play2D('pump_cycle', 6, 0.62);
      } else {
        this.play2D('chamber', 6, 0.58);
      }
    }
  }

  private getReverbSendLevel(id: SoundId, spatial: boolean): number {
    if (WEAPON_SHOT_SOUNDS.has(id)) return spatial ? 0.28 : 0.18;
    if (ORDNANCE_SOUNDS.has(id)) return 0.34;
    if (RELOAD_FOLEY_SOUNDS.has(id)) return 0.06;
    return 0;
  }

  public getContext(): AudioContext | null {
    return this.ctx;
  }

  public playMaterialEvent(
    acoustics: SpatialAcousticEngine,
    kind: 'footstep' | 'impact',
    surface: ImpactSurfaceMaterial,
    spatial: SpatialAudioComputeInput | null,
    volumeScale = 1.0
  ): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) {
      return;
    }
    acoustics.playMaterialEvent(this.ctx, this.sfxGain, kind, surface, spatial, volumeScale);
  }

  public play2D(id: SoundId, priority = 5, volume = 0.8, pitchJitter = 0.04): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) {
      return;
    }
    const buf = this.getOrCreateBuffer(id);
    if (!buf) return;

    const category = classifySoundCategory(id, false);
    if (!this.ensureVoiceSlot(category, priority)) return;

    const seq = ++this.voiceSeq;
    const voiceId = `${id}_${seq}`;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitchJitter;

    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(this.sfxGain);

    let reverbSendGain: GainNode | null = null;
    const sendAmt = this.getReverbSendLevel(id, false);
    if (sendAmt > 0 && this.reverbNode) {
      reverbSendGain = this.ctx.createGain();
      reverbSendGain.gain.value = volume * sendAmt;
      src.connect(reverbSendGain);
      reverbSendGain.connect(this.reverbNode);
    }

    let cleaned = false;
    const disconnectNodes = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        src.disconnect();
      } catch (error) {
        ignoreSafely('audio:voice-teardown-src', error);
      }
      try {
        gain.disconnect();
      } catch (error) {
        ignoreSafely('audio:voice-teardown-gain', error);
      }
      if (reverbSendGain) {
        try {
          reverbSendGain.disconnect();
        } catch (error) {
          ignoreSafely('audio:voice-teardown-reverb', error);
        }
      }
    };

    const voice: ActiveVoice = {
      id: voiceId,
      soundId: id,
      category,
      priority,
      startedAt: this.ctx.currentTime,
      seq,
      stop: () => {
        try {
          src.stop();
        } catch (error) {
          ignoreSafely('audio:voice-stop', error);
        }
        disconnectNodes();
      },
    };

    this.voicePool.addVoice(voice);
    src.onended = () => {
      this.voicePool.removeVoice(voice.id);
      disconnectNodes();
    };
    src.start(0);
  }

  public playSpatial(
    id: SoundId,
    x: number,
    y: number,
    z: number,
    priority = 5,
    volume = 0.85
  ): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) {
      return;
    }
    const dx = x - this.listenerPos.x;
    const dy = y - this.listenerPos.y;
    const dz = z - this.listenerPos.z;
    const dist = Math.hypot(dx, dy, dz);
    const maxDist = ORDNANCE_SOUNDS.has(id) ? 180 : 120;
    if (dist > maxDist) return;

    const buf = this.getOrCreateBuffer(id);
    if (!buf) return;

    const category = classifySoundCategory(id, true);
    if (!this.ensureVoiceSlot(category, priority)) return;

    const seq = ++this.voiceSeq;
    const voiceId = `${id}_sp_${seq}`;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.96 + Math.random() * 0.08;

    const panner = this.ctx.createPanner();
    // Use full binaural HRTF for close tactical cues and lightweight equalpower stereo beyond 35m
    panner.panningModel = dist < 35 ? 'HRTF' : 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = 5.0;
    panner.maxDistance = maxDist;
    panner.rolloffFactor = 1.25;
    panner.positionX.value = x;
    panner.positionY.value = y;
    panner.positionZ.value = z;

    // Budgeted wall-occlusion low-pass muffling (max 4 occlusion probes per 50ms window so large waves never spike CPU)
    let isOccluded = false;
    if (
      this.spatialOcclusionProbe &&
      dist > 3.5 &&
      (WEAPON_SHOT_SOUNDS.has(id) || ORDNANCE_SOUNDS.has(id) || id === 'enemy_callout' || id === 'enemy_bark_flank' || id === 'enemy_bark_frag')
    ) {
      const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (nowMs - this.occlusionBudgetWindowStartMs >= 50) {
        this.occlusionBudgetWindowStartMs = nowMs;
        this.occlusionChecksInWindow = 0;
      }
      if (this.occlusionChecksInWindow < 4) {
        this.occlusionChecksInWindow++;
        isOccluded = this.spatialOcclusionProbe(
          this.listenerPos.x,
          this.listenerPos.y,
          this.listenerPos.z,
          x,
          y,
          z
        );
        if (isOccluded) {
          this.lastOccludedSpatialCount++;
        }
      }
    }

    // Distance-attenuated gain scaling so distant fire retains presence without overpowering player cues
    const distAtten = 1 / (1 + Math.max(0, dist - 5) * 0.035);
    const occlusionGainMul = isOccluded ? 0.62 : 1.0;
    const gain = this.ctx.createGain();
    gain.gain.value = volume * Math.max(0.12, Math.min(1, distAtten)) * occlusionGainMul;

    let occlusionFilter: BiquadFilterNode | null = null;
    if (isOccluded && typeof this.ctx.createBiquadFilter === 'function') {
      occlusionFilter = this.ctx.createBiquadFilter();
      occlusionFilter.type = 'lowpass';
      occlusionFilter.frequency.value = ORDNANCE_SOUNDS.has(id) ? 620 : 950;
      occlusionFilter.Q.value = 0.7;
      src.connect(occlusionFilter);
      occlusionFilter.connect(panner);
    } else {
      src.connect(panner);
    }
    panner.connect(gain);
    gain.connect(this.sfxGain);

    let reverbSendGain: GainNode | null = null;
    const sendAmt = this.getReverbSendLevel(id, true);
    if (sendAmt > 0 && this.reverbNode) {
      reverbSendGain = this.ctx.createGain();
      // Slightly higher wet/dry reflection ratio at medium-to-long distance
      const distWetBoost = Math.min(1.6, 1 + dist / 65);
      reverbSendGain.gain.value =
        volume * sendAmt * distWetBoost * Math.max(0.2, distAtten) * occlusionGainMul;
      panner.connect(reverbSendGain);
      reverbSendGain.connect(this.reverbNode);
    }

    let cleaned = false;
    const disconnectNodes = () => {
      if (cleaned) return;
      cleaned = true;
      try {
        src.disconnect();
      } catch (error) {
        ignoreSafely('audio:spatial-teardown-src', error);
      }
      if (occlusionFilter) {
        try {
          occlusionFilter.disconnect();
        } catch (error) {
          ignoreSafely('audio:spatial-teardown-occlusion', error);
        }
      }
      try {
        panner.disconnect();
      } catch (error) {
        ignoreSafely('audio:spatial-teardown-panner', error);
      }
      try {
        gain.disconnect();
      } catch (error) {
        ignoreSafely('audio:spatial-teardown-gain', error);
      }
      if (reverbSendGain) {
        try {
          reverbSendGain.disconnect();
        } catch (error) {
          ignoreSafely('audio:spatial-teardown-reverb', error);
        }
      }
    };

    const voice: ActiveVoice = {
      id: voiceId,
      soundId: id,
      category,
      priority,
      startedAt: this.ctx.currentTime,
      seq,
      stop: () => {
        try {
          src.stop();
        } catch (error) {
          ignoreSafely('audio:spatial-voice-stop', error);
        }
        disconnectNodes();
      },
    };

    this.voicePool.addVoice(voice);
    src.onended = () => {
      this.voicePool.removeVoice(voice.id);
      disconnectNodes();
    };
    src.start(0);
  }

  public playWeaponSound(
    weaponId: WeaponId,
    spatialPos?: { x: number; y: number; z: number },
    suppressed = false
  ): void {
    const map: Record<WeaponId, SoundId> = {
      pistol: 'shot_pistol',
      smg: 'shot_smg',
      assault_rifle: 'shot_rifle',
      lmg: 'shot_lmg',
      shotgun: 'shot_shotgun',
      sniper_rifle: 'shot_sniper',
      grenade_launcher: 'shot_grenade_launcher',
      rocket_launcher: 'shot_rocket',
      guided_missile: 'shot_missile',
    };
    const sid: SoundId = suppressed && weaponId !== 'rocket_launcher' && weaponId !== 'guided_missile' && weaponId !== 'grenade_launcher'
      ? 'shot_suppressed'
      : map[weaponId];
    if (spatialPos) {
      this.playSpatial(sid, spatialPos.x, spatialPos.y, spatialPos.z, 6, suppressed ? 0.45 : 0.75);
    } else {
      this.play2D(sid, 9, suppressed ? 0.68 : 0.82);
    }
  }

  public startMissionAmbienceAndMusic(mood?: MusicMood): void {
    this.stopMissionLoops();
    this.schedulePrewarm();
    // Multi-track background music system (single-source guarantee, zero duplication on restart)
    if (this.settings.musicEnabled) {
      void this.musicController.startForMission(mood, false);
    }

    if (!this.ctx || !this.ambienceGain || this.settings.muted || this.settings.ambienceVolume <= 0) return;

    // Subtle battlefield atmospheric wind/rumble bed on ambienceGain (completely independent of music tracks)
    const sr = Math.min(22050, this.ctx.sampleRate || 22050);
    const len = Math.floor(sr * 2.5);
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    let seed = 0x243f6a88;
    let lp = 0;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      lp += (white - lp) * 0.04;
      const t = i / sr;
      data[i] = (lp * 0.55 + Math.sin(2 * Math.PI * 48 * t) * 0.14) * 0.16;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 160;

    const subGain = this.ctx.createGain();
    subGain.gain.value = 0.22;

    src.connect(filter);
    filter.connect(subGain);
    subGain.connect(this.ambienceGain);

    src.start(0);

    let stopped = false;
    const stopFn = () => {
      if (stopped) return;
      stopped = true;
      try {
        src.stop();
        src.disconnect();
        filter.disconnect();
        subGain.disconnect();
      } catch (error) {
        ignoreSafely('audio:ambience-stop', error);
      }
    };

    this.activeLoopNodes.push({ stop: stopFn });
    this.resourceManager.register('audioNode', 'mission:audio', stopFn, 'mission_ambience_bed');
  }

  public stopMissionLoops(): void {
    for (const n of this.activeLoopNodes) {
      n.stop();
    }
    this.activeLoopNodes = [];
    this.musicController.stop();
    this.resourceManager.unloadScope('mission:audio');
  }

  public suspend(): void {
    this.suspendedByLifecycle = true;
    this.musicController.suspendForLifecycle();
    this.applySettings(this.settings);
    if (this.ctx) {
      void this.ctx.suspend().catch((error: unknown) =>
        ignoreSafely('audio:suspend', error)
      );
    }
  }

  public resume(): void {
    this.suspendedByLifecycle = false;
    this.applySettings(this.settings);
    if (this.ctx) {
      void this.ctx.resume().catch((error: unknown) =>
        ignoreSafely('audio:resume', error)
      );
    }
    void this.musicController.resumeFromLifecycle();
  }

  public dispose(): void {
    this.cancelScheduledPrewarm();
    this.stopMissionLoops();
    this.spatialAcoustics = null;
    this.radioDuckingRemainingSec = 0;
    this.radioDuckingPublished = false;
    this.musicController.dispose();
    this.voicePool.clear();
    this.buffers.clear();
    try {
      this.reverbNode?.disconnect();
      this.reverbReturnGain?.disconnect();
      this.dialogueGain?.disconnect();
    } catch (error) {
      ignoreSafely('audio:dispose-teardown', error);
    }
    this.reverbNode = null;
    this.reverbReturnGain = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.dialogueGain = null;
    this.musicGain = null;
    this.ambienceGain = null;
    if (this.ctx) {
      void this.ctx.close().catch((error: unknown) =>
        ignoreSafely('audio:dispose-close', error)
      );
      this.ctx = null;
    }
    this.unlocked = false;
  }
}
