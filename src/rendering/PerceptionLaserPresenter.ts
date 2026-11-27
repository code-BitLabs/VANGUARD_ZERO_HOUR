import * as THREE from 'three';
import type { ResourceManager } from '@/src/core/ResourceManager';
import type {
  IPerceptionLaserPresenter,
  PerceptionLaserSight,
} from '@/src/gameplay/contracts/PerceptionLaserContracts';

const LASER_COLOR = 0xef4444;
const LASER_OPACITY = 0.82;

/**
 * Renders the sniper telegraph laser.
 *
 * A single two-vertex line is allocated once for the lifetime of the presenter and re-positioned
 * from authoritative endpoints every AI step, so this never allocates on the hot path. The
 * geometry, material and scene-registration keys are unchanged from when gameplay owned them, so
 * `ResourceManager.disposeAll()` still releases the line through the same shared-scope entries.
 */
export class PerceptionLaserPresenter implements IPerceptionLaserPresenter {
  private readonly geometry: THREE.BufferGeometry;
  private readonly positions: Float32Array;
  private readonly line: THREE.Line;

  constructor(scene: THREE.Scene, resourceManager: ResourceManager) {
    const positions = new Float32Array(6);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({
      color: LASER_COLOR,
      transparent: true,
      opacity: LASER_OPACITY,
    });
    resourceManager.registerGeometry(geometry, 'shared', 'sniper_laser_geo');
    resourceManager.registerMaterial(material, 'shared', 'sniper_laser_mat');
    const line = new THREE.Line(geometry, material);
    line.frustumCulled = false;
    line.visible = false;
    scene.add(line);
    resourceManager.register('object3d', 'shared', () => scene.remove(line));

    this.geometry = geometry;
    this.positions = positions;
    this.line = line;
  }

  public update(sight: PerceptionLaserSight | null): void {
    if (!sight) {
      this.line.visible = false;
      return;
    }

    this.positions[0] = sight.startX;
    this.positions[1] = sight.startY;
    this.positions[2] = sight.startZ;
    this.positions[3] = sight.endX;
    this.positions[4] = sight.endY;
    this.positions[5] = sight.endZ;
    this.geometry.getAttribute('position').needsUpdate = true;
    this.line.visible = true;
  }
}
