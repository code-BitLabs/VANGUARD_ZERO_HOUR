import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyCameraPose } from '@/src/engine/frame/applyCameraPose';

function pose(x: number, y: number, z: number, fov: number) {
  return {
    position: new THREE.Vector3(x, y, z),
    quaternion: new THREE.Quaternion(),
    fov,
  };
}

describe('applyCameraPose', () => {
  it('copies the current pose at alpha = 1', () => {
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
    applyCameraPose(camera, pose(0, 0, 0, 75), pose(10, 2, -4, 90), 1);

    expect(camera.position.toArray()).toEqual([10, 2, -4]);
    expect(camera.fov).toBeCloseTo(90, 5);
  });

  it('interpolates between the previous and current pose', () => {
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
    applyCameraPose(camera, pose(0, 0, 0, 80), pose(10, 0, 0, 100), 0.5);

    expect(camera.position.x).toBeCloseTo(5, 5);
    expect(camera.fov).toBeCloseTo(90, 5);
  });

  it('clamps alpha outside [0,1] instead of extrapolating', () => {
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
    applyCameraPose(camera, pose(0, 0, 0, 75), pose(10, 0, 0, 75), 3);

    expect(camera.position.x).toBeCloseTo(10, 5);
  });

  it('does not replace the camera position object on repeat calls', () => {
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
    const prev = pose(0, 0, 0, 75);
    const cur = pose(1, 0, 0, 75);
    applyCameraPose(camera, prev, cur, 0.5);
    const identity = camera.position;
    applyCameraPose(camera, prev, cur, 0.5);

    expect(camera.position).toBe(identity);
  });

  it('treats a non-finite alpha as 0 instead of poisoning the camera', () => {
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
    applyCameraPose(camera, pose(0, 0, 0, 75), pose(10, 0, 0, 75), Number.NaN);

    expect(Number.isFinite(camera.position.x)).toBe(true);
    expect(camera.position.x).toBeCloseTo(0, 5);
  });

  it('slerps orientation between the previous and current pose', () => {
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
    const previous = pose(0, 0, 0, 75);
    const current = pose(0, 0, 0, 75);
    current.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);

    applyCameraPose(camera, previous, current, 0.5);

    const expected = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 4);
    expect(camera.quaternion.angleTo(expected)).toBeLessThan(1e-6);
  });
});
