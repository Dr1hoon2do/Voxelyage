import * as THREE from 'three';
import { ref } from '../core/state.js';
import { clamp } from '../util/math.js';
import { VIEW_YAW } from '../util/constants.js';
import { clampMap } from '../world/Lane.js';
import { UI, camera, sun } from '../render/Renderer.js';

/* ------------------------------ 카메라 ------------------------------ */
export const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _v = new THREE.Vector3();
/* 카메라는 45° 회전해서 라인이 화면에서 좌하(블루) → 우상(레드) 대각선으로 보인다. 카메라 위치 = 목표 + (-sinYaw*11.5, 15.5, cosYaw*11.5) */
const CO_X = -Math.sin(VIEW_YAW) * 11.5, CO_Z = Math.cos(VIEW_YAW) * 11.5;
function follow(G, dt) {
  const f = G.player || G.heroes[0]; if (!f) return;
  const k = 1 - Math.exp(-dt * 7);
  G.cam.x += (f.x - G.cam.x) * k; G.cam.z += (f.z - G.cam.z) * k;
  const sh = G.shake * 0.5, sx = (Math.random() - 0.5) * sh, sz = (Math.random() - 0.5) * sh;
  const c = clampMap({ x: G.cam.x, z: G.cam.z }, 12), cx = c.x, cz = c.z;
  if (G.camOverride) return;
  camera.position.set(cx + CO_X + sx, 15.5, cz + CO_Z + sz);
  camera.lookAt(cx + sx, 0.3, cz + sz);
  sun.position.set(cx - 14, 30, cz + 12); sun.target.position.set(cx, 0, cz); sun.target.updateMatrixWorld();
}
export function screenToGround(cx, cy) {
  ray.setFromCamera({ x: ((cx - UI.vx) / UI.vw) * 2 - 1, y: -((cy - UI.vy) / UI.vh) * 2 + 1 }, camera);
  return ray.ray.intersectPlane(ground, _v) ? { x: _v.x, z: _v.z } : null;
}


/* 프레임 시스템: 추적 카메라 + 메뉴 배경 카메라 */
export class CameraSystem {
  constructor(game) { this.game = game; }
  update(dt) { follow(this.game.state, dt); }
  menuIdle(now) { const G = this.game.state; G.cam.x = Math.sin(now / 6000) * 20; camera.position.set(G.cam.x + CO_X, 15.5, CO_Z); camera.lookAt(G.cam.x, 0.3, 0); }
}
/* 호환 래퍼 (툴/테스트: __aos.updateCamera) */
export const updateCamera = (dt) => follow(ref.game.state, dt);
