import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { GameEngineActionRouter } from '@/src/engine/input/GameEngineActionRouter';

function makeInput(overrides: Record<string, unknown> = {}) {
  return {
    isActionHeld: () => false,
    wasActionPressed: () => false,
    isKeyHeld: () => false,
    clearVirtualVehicleInputs: vi.fn(),
    ...overrides,
  };
}

function makeRouter(overrides: Record<string, unknown> = {}) {
  const togglePlayerVehicle = vi.fn();
  const setC4Priming = vi.fn();
  const handleC4Action = vi.fn();
  const callBombStrike = vi.fn();
  const requestStrategicNuke = vi.fn();
  const issueSquadCommand = vi.fn();
  const triggerSoloRecovery = vi.fn();
  const showAlert = vi.fn();
  const deps = {
    input: makeInput(),
    player: { alive: true } as never,
    vehicles: { getPlayerVehicle: () => null, togglePlayerVehicle, cycleCameraMode: () => 'chase' } as never,
    weapons: { selectWeapon: vi.fn(), requestReload: vi.fn(), isAds: false, fireOnce: vi.fn() } as never,
    explosives: {
      setC4Priming,
      handleC4Action,
      callBombStrike,
      requestStrategicNuke,
      cycleBombType: vi.fn(),
      cancelStrategicNuke: vi.fn(),
    } as never,
    audio: { play2D: vi.fn() } as never,
    camera: new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 100),
    collisionWorld: {} as never,
    isScreenPlaying: () => true,
    getMissionDirector: () => ({ showAlert, showSubtitle: vi.fn() }) as never,
    getActiveMission: () => ({ id: 1 }) as never,
    getDeploymentMode: () => 'fireteam' as const,
    getEntityScope: () => null,
    isDeveloperMode: () => false,
    isSandboxAuthorized: () => false,
    getRequisitionPoints: () => 0,
    spendRequisition: () => false,
    isDowned: () => false,
    triggerSoloRecovery,
    tryContextualInteract: () => false,
    showAlert,
    issueSquadCommand,
    getHitscanTargets: () => [],
    onWeaponDestructibleHit: vi.fn(),
    ...overrides,
  };
  return {
    router: new GameEngineActionRouter(deps as never),
    togglePlayerVehicle,
    setC4Priming,
    handleC4Action,
    callBombStrike,
    requestStrategicNuke,
    issueSquadCommand,
    triggerSoloRecovery,
    showAlert,
  };
}

describe('GameEngineActionRouter', () => {
  it('falls back to vehicle toggle when contextual interaction declines', () => {
    const fakes = makeRouter({
      input: makeInput({ wasActionPressed: (action: string) => action === 'interact' }),
    });
    fakes.router.routeSampleInput();
    expect(fakes.togglePlayerVehicle).toHaveBeenCalledTimes(1);
  });

  it('primes C4 while held without detonating', () => {
    const fakes = makeRouter({
      input: makeInput({
        isActionHeld: (action: string) => action === 'c4',
        wasActionPressed: () => false,
      }),
    });
    fakes.router.routeSampleInput();
    expect(fakes.setC4Priming).toHaveBeenCalledWith(true);
    expect(fakes.handleC4Action).not.toHaveBeenCalled();
  });

  it('detonates a primed charge exactly once on release', () => {
    let c4Held = true;
    const fakes = makeRouter({
      input: makeInput({
        isActionHeld: (action: string) => action === 'c4' && c4Held,
        wasActionPressed: () => false,
      }),
    });
    fakes.router.routeSampleInput();
    c4Held = false;
    fakes.router.routeSampleInput();
    expect(fakes.handleC4Action).toHaveBeenCalledTimes(1);
    fakes.router.routeSampleInput();
    expect(fakes.handleC4Action).toHaveBeenCalledTimes(1);
  });

  it('triggers solo self recovery on downed interact', () => {
    const fakes = makeRouter({
      input: makeInput({ wasActionPressed: (action: string) => action === 'interact' }),
      getDeploymentMode: () => 'solo' as const,
      isDowned: () => true,
    });
    fakes.router.routeSampleInput();
    expect(fakes.triggerSoloRecovery).toHaveBeenCalledTimes(1);
  });

  it('issues squad quick keys only outside developer mode for assault/regroup', () => {
    const fakes = makeRouter({
      input: makeInput({ wasActionPressed: (action: string) => action === 'squadOrderAssault' }),
      isDeveloperMode: () => true,
    });
    fakes.router.routeSampleInput();
    expect(fakes.issueSquadCommand).not.toHaveBeenCalled();

    const enabled = makeRouter({
      input: makeInput({ wasActionPressed: (action: string) => action === 'squadOrderAssault' }),
    });
    enabled.router.routeSampleInput();
    expect(enabled.issueSquadCommand).toHaveBeenCalledWith('ATTACK_TARGET', 'desktop_quick_key');
  });

  describe('while downed', () => {
    it('refuses C4 placement and clears any priming state', () => {
      const fakes = makeRouter({
        input: makeInput({ wasActionPressed: (action: string) => action === 'c4' }),
        isDowned: () => true,
      });
      fakes.router.routeSampleInput();
      expect(fakes.handleC4Action).not.toHaveBeenCalled();
      expect(fakes.setC4Priming).toHaveBeenCalledWith(false);
    });

    it('refuses conventional bomb strikes and strategic nuke requests', () => {
      const strike = makeRouter({
        input: makeInput({ wasActionPressed: (action: string) => action === 'bombStrike' }),
        isDowned: () => true,
      });
      strike.router.routeSampleInput();
      expect(strike.callBombStrike).not.toHaveBeenCalled();

      const nuke = makeRouter({
        input: makeInput({ wasActionPressed: (action: string) => action === 'strategicNuke' }),
        isDowned: () => true,
      });
      nuke.router.routeSampleInput();
      expect(nuke.requestStrategicNuke).not.toHaveBeenCalled();
    });

    it('refuses vehicle mounting through the interact fallback', () => {
      const fakes = makeRouter({
        input: makeInput({ wasActionPressed: (action: string) => action === 'interact' }),
        getDeploymentMode: () => 'fireteam' as const,
        isDowned: () => true,
      });
      fakes.router.routeSampleInput();
      expect(fakes.togglePlayerVehicle).not.toHaveBeenCalled();
    });

    it('does not fire contextual/objective interactions', () => {
      const tryContextualInteract = vi.fn(() => true);
      const fakes = makeRouter({
        input: makeInput({ wasActionPressed: (action: string) => action === 'interact' }),
        tryContextualInteract,
        isDowned: () => true,
      });
      fakes.router.routeSampleInput();
      expect(tryContextualInteract).not.toHaveBeenCalled();
      expect(fakes.togglePlayerVehicle).not.toHaveBeenCalled();
    });
  });

  it('still allows offensive, traversal and contextual actions while alive', () => {
    const interact = makeRouter({
      input: makeInput({ wasActionPressed: (action: string) => action === 'interact' }),
    });
    interact.router.routeSampleInput();
    expect(interact.togglePlayerVehicle).toHaveBeenCalledTimes(1);

    const c4 = makeRouter({
      input: makeInput({ wasActionPressed: (action: string) => action === 'c4' }),
    });
    c4.router.routeSampleInput();
    expect(c4.handleC4Action).toHaveBeenCalledTimes(1);

    const strike = makeRouter({
      input: makeInput({ wasActionPressed: (action: string) => action === 'bombStrike' }),
    });
    strike.router.routeSampleInput();
    expect(strike.callBombStrike).toHaveBeenCalledTimes(1);

    const nuke = makeRouter({
      input: makeInput({ wasActionPressed: (action: string) => action === 'strategicNuke' }),
    });
    nuke.router.routeSampleInput();
    expect(nuke.requestStrategicNuke).toHaveBeenCalledTimes(1);
  });
});
