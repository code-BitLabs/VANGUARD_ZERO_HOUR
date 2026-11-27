import * as THREE from 'three';
import type { AudioManager } from '@/src/audio/AudioManager';
import type { ResourceManager, ResourceScope } from '@/src/core/ResourceManager';
import type { VFXPool } from '@/src/effects/VFXPool';
import type {
  ExplosiveSurfaceNormal,
  IExplosiveVisualPresenter,
} from '@/src/gameplay/contracts/ExplosiveVisualContracts';

/** Scene names, also used by tests to find the visuals without reaching into presenter state. */
const PREVIEW_NAME = 'explosive_c4_preview';
const CHARGE_NAME = 'explosive_c4_charge';
const STRIKE_MARKER_NAME = 'explosive_strike_marker';

/** Local Y of the LED on a planted charge body. */
const CHARGE_LED_LOCAL_Y = 0.08;
/** Ground rings sit slightly above the surface they mark. */
const STRIKE_MARKER_LIFT_METERS = 0.2;
const STRIKE_MARKER_PULSE_RATE = 12;
const STRIKE_MARKER_PULSE_DEPTH = 0.16;

/** Visual scale of a placed charge's blast; the charge is a small, local effect next to a nuke. */
const CHARGE_DETONATION_SCALE = 1.8;
/** Spatial cue reach and loudness for that blast, in metres and 0..1. */
const CHARGE_DETONATION_CUE_MAX_DISTANCE = 9;
const CHARGE_DETONATION_CUE_VOLUME = 0.95;

/** Local up axis; only ever read (quaternion helpers do not mutate their arguments). */
const LOCAL_UP = new THREE.Vector3(0, 1, 0);

interface SharedExplosiveResources {
  previewGeo: THREE.BoxGeometry;
  previewMat: THREE.MeshBasicMaterial;
  bodyGeo: THREE.BoxGeometry;
  ledGeo: THREE.SphereGeometry;
  bodyMat: THREE.MeshStandardMaterial;
  ledMat: THREE.MeshBasicMaterial;
  markerGeo: THREE.RingGeometry;
  markerMat: THREE.MeshBasicMaterial;
  /** Registration ids in insertion order; `dispose` releases exactly what was registered. */
  registeredIds: string[];
}

interface PlantedC4Visual {
  group: THREE.Group;
  led: THREE.Mesh;
  /** Orientation derived from the placement surface normal, before any host-vehicle yaw. */
  baseQuat: THREE.Quaternion;
  resourceId: string | null;
}

interface StrikeMarkerVisual {
  mesh: THREE.Mesh;
  resourceId: string | null;
}

/**
 * Draws explosive ordnance: the C4 placement wireframe, planted C4 bodies and status LEDs, the
 * ground rings that mark an incoming airstrike, and the strategic-nuke detonation effect.
 *
 * This class owns everything the manager used to own on the render side — geometries, materials,
 * meshes, scene membership, the `ResourceManager` registrations (same keys, same lifecycle scopes)
 * and the detonation audio cue. `ExplosiveManager` keeps placement validity, fuses, detonation and
 * damage; it calls these methods with already-computed transforms and blast geometry.
 *
 * Per-tick calls reuse scratch vectors/quaternions and mutate existing meshes, so a steady state
 * allocates nothing here.
 */
export class ExplosiveVisualPresenter implements IExplosiveVisualPresenter {
  private shared: SharedExplosiveResources | null = null;
  private previewMesh: THREE.Mesh | null = null;
  private previewResourceId: string | null = null;
  private readonly planted = new Map<string, PlantedC4Visual>();
  private readonly strikeMarkers = new Map<string, StrikeMarkerVisual>();
  private readonly _normal = new THREE.Vector3();
  private readonly _yawQuat = new THREE.Quaternion();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly resourceManager: ResourceManager,
    /** Effect sink: the nuke fireball/shockwave pool lives here, not in the manager. */
    private readonly vfx: VFXPool,
    /** Cue sink: the detonation one-shot the manager used to fire itself. */
    private readonly audio: AudioManager
  ) {
    // Built eagerly so the scene holds the same (invisible) wireframe the manager used to add at
    // construction, and so the shared geometries/materials are registered at the same point.
    this.ensurePreviewMesh();
  }

  public showPreview(x: number, y: number, z: number, normal: ExplosiveSurfaceNormal): void {
    const mesh = this.ensurePreviewMesh();
    mesh.position.set(x, y, z);
    this._normal.set(normal.x, normal.y, normal.z);
    mesh.quaternion.setFromUnitVectors(LOCAL_UP, this._normal);
    mesh.visible = true;
  }

  public hidePreview(): void {
    if (this.previewMesh) this.previewMesh.visible = false;
  }

  public addPlantedC4(
    id: string,
    x: number,
    y: number,
    z: number,
    normal: ExplosiveSurfaceNormal,
    scope: ResourceScope | null
  ): void {
    // Replacing an id would orphan the previous mesh, so clear it first.
    this.removePlantedC4(id);

    const shared = this.ensureSharedResources();
    const group = new THREE.Group();
    group.name = CHARGE_NAME;
    const body = new THREE.Mesh(shared.bodyGeo, shared.bodyMat);
    const led = new THREE.Mesh(shared.ledGeo, shared.ledMat);
    led.position.set(0, CHARGE_LED_LOCAL_Y, 0);
    group.add(body, led);

    group.position.set(x, y, z);
    this._normal.set(normal.x, normal.y, normal.z);
    group.quaternion.setFromUnitVectors(LOCAL_UP, this._normal);
    this.scene.add(group);

    const baseQuat = group.quaternion.clone();
    const resourceId = scope
      ? this.resourceManager.register('object3d', scope, () => this.scene.remove(group))
      : null;

    this.planted.set(id, { group, led, baseQuat, resourceId });
  }

  public syncPlantedC4Transform(id: string, x: number, y: number, z: number, yaw: number): void {
    const visual = this.planted.get(id);
    if (!visual) return;
    visual.group.position.set(x, y, z);
    this._yawQuat.setFromAxisAngle(LOCAL_UP, yaw).multiply(visual.baseQuat);
    visual.group.quaternion.copy(this._yawQuat);
  }

  public setPlantedC4LedVisible(id: string, visible: boolean): void {
    const visual = this.planted.get(id);
    if (visual) visual.led.visible = visible;
  }

  public removePlantedC4(id: string): void {
    const visual = this.planted.get(id);
    if (!visual) return;
    this.scene.remove(visual.group);
    if (visual.resourceId) this.resourceManager.release(visual.resourceId);
    this.planted.delete(id);
  }

  public addStrikeMarker(
    id: string,
    x: number,
    y: number,
    z: number,
    scope: ResourceScope | null
  ): void {
    this.removeStrikeMarker(id);

    const shared = this.ensureSharedResources();
    const mesh = new THREE.Mesh(shared.markerGeo, shared.markerMat);
    mesh.name = STRIKE_MARKER_NAME;
    mesh.position.set(x, y + STRIKE_MARKER_LIFT_METERS, z);
    this.scene.add(mesh);

    const resourceId = scope
      ? this.resourceManager.register('object3d', scope, () => this.scene.remove(mesh))
      : null;

    this.strikeMarkers.set(id, { mesh, resourceId });
  }

  public pulseStrikeMarker(id: string, remainingSec: number): void {
    const visual = this.strikeMarkers.get(id);
    if (!visual) return;
    const pulse = 1 + Math.sin(remainingSec * STRIKE_MARKER_PULSE_RATE) * STRIKE_MARKER_PULSE_DEPTH;
    visual.mesh.scale.set(pulse, pulse, 1);
  }

  public removeStrikeMarker(id: string): void {
    const visual = this.strikeMarkers.get(id);
    if (!visual) return;
    this.scene.remove(visual.mesh);
    if (visual.resourceId) this.resourceManager.release(visual.resourceId);
    this.strikeMarkers.delete(id);
  }

  public spawnStrategicNukeBlast(
    x: number,
    y: number,
    z: number,
    falloutRadiusMeters: number,
    reducedMotion: boolean
  ): void {
    // The pooled fireball/shockwave sequence is engine-lifetime VFX, so nothing here is registered
    // or released by this presenter; `dispose` stays limited to what it registers itself.
    this.vfx.spawnStrategicNukeVfx(x, y, z, reducedMotion, falloutRadiusMeters);
    this.audio.play2D('nuke_detonation', 10, 0.96);
  }

  public spawnChargeDetonation(x: number, y: number, z: number): void {
    // Pooled effect, engine-lifetime: the presenter registers nothing for it, same as the nuke.
    this.vfx.spawnExplosion(x, y, z, CHARGE_DETONATION_SCALE);
    this.audio.playSpatial(
      'explosion',
      x,
      y,
      z,
      CHARGE_DETONATION_CUE_MAX_DISTANCE,
      CHARGE_DETONATION_CUE_VOLUME
    );
  }

  public dispose(): void {
    for (const id of Array.from(this.planted.keys())) {
      this.removePlantedC4(id);
    }
    for (const id of Array.from(this.strikeMarkers.keys())) {
      this.removeStrikeMarker(id);
    }
    if (this.previewMesh) {
      this.scene.remove(this.previewMesh);
      this.previewMesh = null;
    }
    if (this.previewResourceId) {
      this.resourceManager.release(this.previewResourceId);
      this.previewResourceId = null;
    }

    const shared = this.shared;
    if (!shared) return;
    for (const id of shared.registeredIds) {
      this.resourceManager.release(id);
    }
    this.shared = null;
  }

  private ensurePreviewMesh(): THREE.Mesh {
    if (this.previewMesh) return this.previewMesh;
    const shared = this.ensureSharedResources();
    const mesh = new THREE.Mesh(shared.previewGeo, shared.previewMat);
    mesh.name = PREVIEW_NAME;
    mesh.visible = false;
    this.scene.add(mesh);
    this.previewResourceId = this.resourceManager.register('object3d', 'shared', () =>
      this.scene.remove(mesh)
    );
    this.previewMesh = mesh;
    return mesh;
  }

  /** Builds and registers the shared resources on first use; the keys are the manager's originals. */
  private ensureSharedResources(): SharedExplosiveResources {
    if (this.shared) return this.shared;

    const previewGeo = new THREE.BoxGeometry(0.32, 0.14, 0.22);
    const previewMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      wireframe: true,
      transparent: true,
      opacity: 0.75,
    });
    const bodyGeo = new THREE.BoxGeometry(0.3, 0.12, 0.2);
    const ledGeo = new THREE.SphereGeometry(0.035, 6, 6);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x3f4d36,
      roughness: 0.7,
      metalness: 0.2,
    });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const markerGeo = new THREE.RingGeometry(2.4, 3.0, 32);
    markerGeo.rotateX(-Math.PI / 2);
    const markerMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });

    // Legacy registration keys: mission-scope unloads and `ResourceManager.disposeAll()` release
    // these ordnance visuals through the exact ids the manager used.
    const registeredIds = [
      this.resourceManager.registerGeometry(previewGeo, 'shared', 'c4_preview_geo'),
      this.resourceManager.registerMaterial(previewMat, 'shared', 'c4_preview_mat'),
      this.resourceManager.registerGeometry(bodyGeo, 'shared', 'c4_body_geo'),
      this.resourceManager.registerGeometry(ledGeo, 'shared', 'c4_led_geo'),
      this.resourceManager.registerMaterial(bodyMat, 'shared', 'c4_body_mat'),
      this.resourceManager.registerMaterial(ledMat, 'shared', 'c4_led_mat'),
      this.resourceManager.registerGeometry(markerGeo, 'shared', 'strike_marker_geo'),
      this.resourceManager.registerMaterial(markerMat, 'shared', 'strike_marker_mat'),
    ];

    this.shared = {
      previewGeo,
      previewMat,
      bodyGeo,
      ledGeo,
      bodyMat,
      ledMat,
      markerGeo,
      markerMat,
      registeredIds,
    };
    return this.shared;
  }
}
