import * as THREE from 'three';
import { G } from '../core/state.js';
import { clamp } from '../util/math.js';
import { LANE_HALF } from '../util/constants.js';
import { UI, camera, sun } from '../render/Renderer.js';

/* ------------------------------ 카메라 ------------------------------ */
export const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _v = new THREE.Vector3();
export function updateCamera(dt) {
  const f = G.player || G.heroes[0]; if (!f) return;
  const k = 1 - Math.exp(-dt * 7);
  G.cam.x += (f.x - G.cam.x) * k; G.cam.z += (f.z * 0.55 - G.cam.z) * k;
  const sh = G.shake * 0.5, sx = (Math.random() - 0.5) * sh, sz = (Math.random() - 0.5) * sh;
  const cx = clamp(G.cam.x, -LANE_HALF + 14, LANE_HALF - 14);
  if (G.camOverride) return;
  camera.position.set(cx + sx, 15.5, G.cam.z + 11.5 + sz);
  camera.lookAt(cx + sx, 0.3, G.cam.z - 0.3 + sz);
  sun.position.set(cx - 14, 30, G.cam.z + 12); sun.target.position.set(cx, 0, G.cam.z); sun.target.updateMatrixWorld();
}
export function screenToGround(cx, cy) {
  ray.setFromCamera({ x: ((cx - UI.vx) / UI.vw) * 2 - 1, y: -((cy - UI.vy) / UI.vh) * 2 + 1 }, camera);
  return ray.ray.intersectPlane(ground, _v) ? { x: _v.x, z: _v.z } : null;
}


/* 프레임 시스템: 추적 카메라 + 메뉴 배경 카메라 */
export class CameraSystem {
  constructor(game) { this.game = game; }
  update(dt) { updateCamera(dt); }
  menuIdle(now) { const G = this.game.state; G.cam.x = Math.sin(now / 6000) * 20; camera.position.set(G.cam.x, 15.5, 11.5); camera.lookAt(G.cam.x, 0.3, 0); }
}
