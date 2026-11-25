import * as THREE from 'three';
import { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import { AirUnitType } from '@/src/schemas/mission.schema';
import { ScopedVisualPalette } from './ScopedVisualPalette';

export interface AirRigBuild {
  root: THREE.Group;
  rotor: THREE.Object3D | null;
}

export class AirRigVisualPalette extends ScopedVisualPalette {
  constructor(resourceManager: ResourceManager, scope: ResourceScope) {
    super(resourceManager, scope, 'air_rig');
  }

  getMaterials(type: AirUnitType): { hullMat: THREE.MeshStandardMaterial; accentMat: THREE.MeshStandardMaterial } {
    const hullMat = this.getOrCreateMaterial(`hull:${type}`, () => new THREE.MeshStandardMaterial({
      color: type === 'attack_drone' ? 0x1e293b : type === 'gunship' ? 0x292524 : 0x374151,
      metalness: 0.72,
      roughness: 0.35,
    }));
    const accentMat = this.getOrCreateMaterial('accent:red', () => new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.8,
    }));
    return { hullMat, accentMat };
  }
}

const airPaletteCache = new WeakMap<ResourceManager, Map<ResourceScope, AirRigVisualPalette>>();

export function getOrCreateAirRigPalette(
  resourceManager: ResourceManager,
  scope: ResourceScope
): AirRigVisualPalette {
  let byScope = airPaletteCache.get(resourceManager);
  if (!byScope) {
    byScope = new Map();
    airPaletteCache.set(resourceManager, byScope);
  }
  let palette = byScope.get(scope);
  if (!palette) {
    palette = new AirRigVisualPalette(resourceManager, scope);
    byScope.set(scope, palette);
    const scopeMapRef = byScope;
    const paletteRef = palette;
    resourceManager.register(
      'other',
      scope,
      () => {
        paletteRef.clear();
        if (scopeMapRef.get(scope) === paletteRef) {
          scopeMapRef.delete(scope);
        }
      },
      `air_palette_cache:${scope}`
    );
  }
  return palette;
}

export function buildAirRig(
  type: AirUnitType,
  scope: ResourceScope,
  resourceManager: ResourceManager
): AirRigBuild {
  const root = new THREE.Group();
  const palette = getOrCreateAirRigPalette(resourceManager, scope);
  const { hullMat, accentMat } = palette.getMaterials(type);

  let rotor: THREE.Object3D | null = null;

  if (type === 'attack_drone') {
    const coreGeo = palette.getOrCreateGeometry('core:drone', () => new THREE.BoxGeometry(1.1, 0.35, 1.4));
    const armGeo = palette.getOrCreateGeometry('arm:drone', () => new THREE.BoxGeometry(2.6, 0.1, 0.14));
    const eyeGeo = palette.getOrCreateGeometry('eye:drone', () => new THREE.SphereGeometry(0.18, 8, 8));
    root.add(new THREE.Mesh(coreGeo, hullMat));
    const arms = new THREE.Mesh(armGeo, hullMat);
    arms.rotation.y = Math.PI / 4;
    const arms2 = new THREE.Mesh(armGeo, hullMat);
    arms2.rotation.y = -Math.PI / 4;
    const eye = new THREE.Mesh(eyeGeo, accentMat);
    eye.position.set(0, -0.08, 0.72);
    root.add(arms, arms2, eye);
    rotor = arms;
  } else if (type === 'fighter_jet' || type === 'transport') {
    const scale = type === 'transport' ? 1.5 : 1.0;
    const fuseGeo = palette.getOrCreateGeometry(`fuse:${type}`, () => {
      const g = new THREE.CylinderGeometry(0.65 * scale, 0.85 * scale, 8.5 * scale, 10);
      g.rotateX(Math.PI / 2);
      return g;
    });
    const wingGeo = palette.getOrCreateGeometry(`wing:${type}`, () => new THREE.BoxGeometry(9.6 * scale, 0.16, 2.4 * scale));
    const tailGeo = palette.getOrCreateGeometry(`tail:${type}`, () => new THREE.BoxGeometry(0.18, 1.9 * scale, 1.5 * scale));
    root.add(new THREE.Mesh(fuseGeo, hullMat));
    const wing = new THREE.Mesh(wingGeo, hullMat);
    wing.position.z = -0.4;
    const tail = new THREE.Mesh(tailGeo, hullMat);
    tail.position.set(0, 1.0 * scale, -3.4 * scale);
    const burnerGeo = palette.getOrCreateGeometry(`burner:${type}`, () => new THREE.SphereGeometry(0.45 * scale, 8, 8));
    const burner = new THREE.Mesh(burnerGeo, accentMat);
    burner.position.z = -4.3 * scale;
    root.add(wing, tail, burner);
  } else {
    const scale = type === 'gunship' ? 1.45 : 1.0;
    const bodyGeo = palette.getOrCreateGeometry(`body:${type}`, () => new THREE.BoxGeometry(1.9 * scale, 1.8 * scale, 6.2 * scale));
    const boomGeo = palette.getOrCreateGeometry(`boom:${type}`, () => new THREE.BoxGeometry(0.55 * scale, 0.55 * scale, 4.8 * scale));
    const wingGeo = palette.getOrCreateGeometry(`wing:${type}`, () => new THREE.BoxGeometry(4.4 * scale, 0.22, 1.1 * scale));
    const bladeGeo = palette.getOrCreateGeometry(`blade:${type}`, () => new THREE.BoxGeometry(9.2 * scale, 0.08, 0.35 * scale));

    root.add(new THREE.Mesh(bodyGeo, hullMat));
    const boom = new THREE.Mesh(boomGeo, hullMat);
    boom.position.set(0, 0.3 * scale, -4.6 * scale);
    const stubWing = new THREE.Mesh(wingGeo, hullMat);
    stubWing.position.set(0, -0.2 * scale, 0.4 * scale);
    const podGeo = palette.getOrCreateGeometry(`pod:${type}`, () => new THREE.SphereGeometry(0.28 * scale, 8, 8));
    const podL = new THREE.Mesh(podGeo, accentMat);
    podL.position.set(0, -0.8 * scale, 2.4 * scale);

    const rotorGroup = new THREE.Group();
    rotorGroup.position.set(0, 1.15 * scale, 0);
    const b1 = new THREE.Mesh(bladeGeo, hullMat);
    const b2 = new THREE.Mesh(bladeGeo, hullMat);
    b2.rotation.y = Math.PI / 2;
    rotorGroup.add(b1, b2);
    rotor = rotorGroup;

    root.add(boom, stubWing, podL, rotorGroup);
  }

  return { root, rotor };
}
