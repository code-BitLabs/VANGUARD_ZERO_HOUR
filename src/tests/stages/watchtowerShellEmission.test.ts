import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AssetManager } from '@/src/core/AssetManager';
import { ResourceManager } from '@/src/core/ResourceManager';
import { CollisionWorld } from '@/src/physics/CollisionWorld';
import { globalStructureReconciliation } from '@/src/world/StructureReconciliationRegistry';
import { WorldChunkManager } from '@/src/world/WorldChunkManager';
import { buildWalkableWatchtower } from '@/src/world/builders/structures/BuildingShellBuilder';
import type { VerticalWorldContext } from '@/src/world/contracts/VerticalWorldContracts';

/**
 * Exact-emission guard for the walkable watchtower shell.
 *
 * The watchtower is assembled from merged static meshes, static colliders, cover nodes, an
 * elevated nav surface, a switchback staircase, a climbable ladder and a reconciliation record.
 * Unit tests cannot reasonably assert every vertex, so this test serialises the ENTIRE emitted
 * output — including per-attribute geometry hashes, in emission order — and digests each section
 * exactly. Any geometry, dimension, material, collider or ordering change alters a digest.
 *
 * Emission order is part of the contract: collider indexing and any seeded variation depend on
 * the order in which parts and colliders are produced.
 *
 * Regenerate the fixture only for an intentional geometry change:
 *   WATCHTOWER_EMISSION_OUT=src/tests/stages/fixtures/watchtowerShellEmission.json \
 *     bunx vitest run src/tests/stages/watchtowerShellEmission.test.ts
 * Dump the undigested emission (for a mechanical before/after diff):
 *   WATCHTOWER_EMISSION_RAW_OUT=/tmp/watchtower-emission.json \
 *     bunx vitest run src/tests/stages/watchtowerShellEmission.test.ts
 */

const FIXTURE_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'fixtures/watchtowerShellEmission.json'
);

interface WatchtowerConfig {
  id: string;
  x: number;
  z: number;
  baseY: number;
  rampSide: '+x' | '-x';
  runDirZ: 1 | -1;
  slopedTerrain: boolean;
  wireColliderMeshes: boolean;
}

const CONFIGS: readonly WatchtowerConfig[] = [
  {
    id: 'wt_a',
    x: 0,
    z: 0,
    baseY: 0,
    rampSide: '+x',
    runDirZ: 1,
    slopedTerrain: false,
    wireColliderMeshes: false,
  },
  {
    id: 'wt_b',
    x: 0,
    z: 0,
    baseY: 0,
    rampSide: '+x',
    runDirZ: -1,
    slopedTerrain: false,
    wireColliderMeshes: true,
  },
  {
    id: 'wt_c',
    x: 0,
    z: 0,
    baseY: 0,
    rampSide: '-x',
    runDirZ: 1,
    slopedTerrain: false,
    wireColliderMeshes: false,
  },
  {
    id: 'wt_d',
    x: 0,
    z: 0,
    baseY: 0,
    rampSide: '-x',
    runDirZ: -1,
    slopedTerrain: false,
    wireColliderMeshes: true,
  },
  {
    id: 'wt_e',
    x: 123.5,
    z: -88.25,
    baseY: -1.35,
    rampSide: '+x',
    runDirZ: 1,
    slopedTerrain: true,
    wireColliderMeshes: true,
  },
  {
    id: 'wt_f',
    x: -64.75,
    z: 141.5,
    baseY: 2.25,
    rampSide: '-x',
    runDirZ: -1,
    slopedTerrain: true,
    wireColliderMeshes: true,
  },
  {
    id: 'wt_g',
    x: 17.125,
    z: 9.0625,
    baseY: -6.5,
    rampSide: '+x',
    runDirZ: -1,
    slopedTerrain: true,
    wireColliderMeshes: false,
  },
  {
    id: 'wt_h',
    x: -3.5,
    z: 44.25,
    baseY: 11.75,
    rampSide: '-x',
    runDirZ: 1,
    slopedTerrain: false,
    wireColliderMeshes: true,
  },
];

const MISSION_ID = 42;

function hashFloat32(values: ArrayLike<number>): string {
  const copy = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) copy[i] = values[i];
  return createHash('sha256').update(Buffer.from(copy.buffer)).digest('hex');
}

function hashUint32(values: ArrayLike<number>): string {
  const copy = new Uint32Array(values.length);
  for (let i = 0; i < values.length; i++) copy[i] = values[i];
  return createHash('sha256').update(Buffer.from(copy.buffer)).digest('hex');
}

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function vec3(v: THREE.Vector3): [number, number, number] {
  return [v.x, v.y, v.z];
}

function describeGeometry(geometry: THREE.BufferGeometry): unknown {
  const attributes = Object.keys(geometry.attributes)
    .sort()
    .map((name) => {
      const attr = geometry.getAttribute(name);
      return {
        name,
        itemSize: attr.itemSize,
        count: attr.count,
        normalized: attr.normalized,
        hash: hashFloat32(attr.array),
      };
    });
  const index = geometry.getIndex();
  return {
    attributes,
    index: index ? { count: index.count, hash: hashUint32(index.array) } : null,
  };
}

interface ObjectRecord {
  type: string;
  name: string;
  position: [number, number, number];
  rotation: [number, number, number];
  quaternion: [number, number, number, number];
  scale: [number, number, number];
  visible: boolean;
  matrixAutoUpdate: boolean;
  mesh: {
    castShadow: boolean;
    receiveShadow: boolean;
    materialIndex: number;
    skipBvh: boolean;
    geometry: unknown;
  } | null;
  children: ObjectRecord[];
}

function describeObject(obj: THREE.Object3D, materials: readonly THREE.Material[]): ObjectRecord {
  let mesh: ObjectRecord['mesh'] = null;
  if (obj instanceof THREE.Mesh) {
    const material = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const materialIndex = materials.indexOf(material);
    if (materialIndex < 0) {
      throw new Error(`Mesh "${obj.name}" uses a material never requested from AssetManager`);
    }
    mesh = {
      castShadow: obj.castShadow,
      receiveShadow: obj.receiveShadow,
      materialIndex,
      skipBvh: obj.userData.skipBvh === true,
      geometry: describeGeometry(obj.geometry),
    };
  }
  return {
    type: obj.type,
    name: obj.name,
    position: vec3(obj.position),
    rotation: [obj.rotation.x, obj.rotation.y, obj.rotation.z],
    quaternion: [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w],
    scale: vec3(obj.scale),
    visible: obj.visible,
    matrixAutoUpdate: obj.matrixAutoUpdate,
    mesh,
    children: obj.children.map((child) => describeObject(child, materials)),
  };
}

interface WatchtowerEmission {
  config: WatchtowerConfig;
  surfaceId: number;
  materialRequests: Array<{ key: string; opts: unknown; scope: string }>;
  chunkRecords: unknown[];
  staticBoxes: unknown[];
  ladders: unknown[];
  bvhGeometryCount: number;
  coverNodes: Array<[number, number, number]>;
  elevatedSurfaces: unknown[];
  navPortals: unknown[];
  cargoLifts: unknown[];
  colliderMeshes: Array<[string, string]> | null;
  reconciliation: unknown[];
}

function captureWatchtowerEmission(config: WatchtowerConfig): WatchtowerEmission {
  const scene = new THREE.Scene();
  const resourceManager = new ResourceManager();
  const assetManager = new AssetManager(resourceManager);
  const collisionWorld = new CollisionWorld();
  const chunkManager = new WorldChunkManager();

  collisionWorld.setTerrainHeightFn((tx, tz) =>
    config.slopedTerrain ? 0.05 * tx - 0.03 * tz + (tx > 40 ? 1.5 : 0) : 0
  );

  const materialSpy = vi.spyOn(assetManager, 'getSharedMaterial');

  const coverNodes: THREE.Vector3[] = [];
  const elevatedSurfaces: VerticalWorldContext['elevatedSurfaces'] = [];
  const navPortals: VerticalWorldContext['navPortals'] = [];
  const cargoLifts: VerticalWorldContext['cargoLifts'] = [];
  const colliderMeshes = config.wireColliderMeshes ? new Map<string, THREE.Mesh>() : undefined;

  let nextSurface = 100;
  let nextPortal = 500;

  const ctx: VerticalWorldContext = {
    missionId: MISSION_ID,
    scene,
    assetManager,
    resourceManager,
    collisionWorld,
    chunkManager,
    scope: 'shared',
    coverNodes,
    elevatedSurfaces,
    navPortals,
    cargoLifts,
    nextSurfaceId: () => nextSurface++,
    nextPortalId: () => nextPortal++,
    colliderMeshes,
  };

  globalStructureReconciliation.clearMission(MISSION_ID);
  const surfaceId = buildWalkableWatchtower(
    ctx,
    config.id,
    config.x,
    config.z,
    config.baseY,
    config.rampSide,
    config.runDirZ
  );

  const materials = materialSpy.mock.results.map((result) => result.value);
  const materialRequests = materialSpy.mock.calls.map((call) => ({
    key: call[0],
    opts: call[1],
    scope: call[2] ?? 'shared',
  }));

  const chunkRecords = Array.from(chunkManager.getChunks()).map((chunk) => ({
    key: chunk.key,
    cx: chunk.cx,
    cz: chunk.cz,
    bounds: [vec3(chunk.bounds.min), vec3(chunk.bounds.max)],
    children: chunk.group.children.map((child) => describeObject(child, materials)),
  }));

  const emission: WatchtowerEmission = {
    config,
    surfaceId,
    materialRequests,
    chunkRecords,
    staticBoxes: JSON.parse(JSON.stringify(collisionWorld.getStaticBoxes())),
    ladders: JSON.parse(JSON.stringify(collisionWorld.getLadders())),
    bvhGeometryCount: collisionWorld.getBvhGeometryCount(),
    coverNodes: coverNodes.map(vec3),
    elevatedSurfaces: JSON.parse(JSON.stringify(elevatedSurfaces)),
    navPortals: JSON.parse(JSON.stringify(navPortals)),
    cargoLifts: JSON.parse(JSON.stringify(cargoLifts)),
    colliderMeshes: colliderMeshes
      ? Array.from(colliderMeshes.entries()).map(([cid, mesh]) => [cid, mesh.name])
      : null,
    reconciliation: JSON.parse(
      JSON.stringify(globalStructureReconciliation.getMissionRecords(MISSION_ID))
    ),
  };

  materialSpy.mockRestore();
  globalStructureReconciliation.clearMission(MISSION_ID);
  return emission;
}

/** Exact per-section digests keep the fixture small while still comparing every emitted value. */
function digestEmission(emission: WatchtowerEmission): unknown {
  return {
    config: emission.config,
    surfaceId: emission.surfaceId,
    materialRequests: {
      count: emission.materialRequests.length,
      digest: digest(emission.materialRequests),
    },
    scene: {
      chunks: emission.chunkRecords.length,
      digest: digest(emission.chunkRecords),
    },
    staticBoxes: {
      count: emission.staticBoxes.length,
      digest: digest(emission.staticBoxes),
    },
    ladders: {
      count: emission.ladders.length,
      digest: digest(emission.ladders),
    },
    bvhGeometryCount: emission.bvhGeometryCount,
    coverNodes: emission.coverNodes,
    elevatedSurfaces: {
      count: emission.elevatedSurfaces.length,
      digest: digest(emission.elevatedSurfaces),
    },
    navPortals: {
      count: emission.navPortals.length,
      digest: digest(emission.navPortals),
    },
    cargoLifts: {
      count: emission.cargoLifts.length,
      digest: digest(emission.cargoLifts),
    },
    colliderMeshes: emission.colliderMeshes,
    reconciliation: {
      count: emission.reconciliation.length,
      digest: digest(emission.reconciliation),
    },
  };
}

function captureAll(): WatchtowerEmission[] {
  return CONFIGS.map(captureWatchtowerEmission);
}

describe('Watchtower shell emission (exact)', () => {
  it('emits identical structure, geometry, colliders, nav and reconciliation records for every config', () => {
    const emissions = captureAll();

    const rawOutPath = process.env.WATCHTOWER_EMISSION_RAW_OUT;
    if (rawOutPath) {
      mkdirSync(dirname(resolve(rawOutPath)), { recursive: true });
      writeFileSync(resolve(rawOutPath), `${JSON.stringify(emissions, null, 2)}\n`);
    }

    const actual = emissions.map(digestEmission);
    const outPath = process.env.WATCHTOWER_EMISSION_OUT;
    if (outPath) {
      mkdirSync(dirname(resolve(outPath)), { recursive: true });
      writeFileSync(resolve(outPath), `${JSON.stringify(actual, null, 2)}\n`);
      return;
    }
    const expected = JSON.parse(readFileSync(FIXTURE_PATH, 'utf8'));
    expect(actual).toEqual(expected);
  });
});
