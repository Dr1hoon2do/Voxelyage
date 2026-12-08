import * as THREE from 'three';
import { scene } from '../render/Renderer.js';
import { G } from '../core/state.js';
import { aim } from './InputController.js';
import { skRange, skS } from '../units/Hero.js';
import { clamp } from '../util/math.js';

/* ---- 조준선 ---- */
export const aimGeo = new THREE.PlaneGeometry(1, 1); aimGeo.rotateX(-Math.PI / 2);
export const aimLine = new THREE.Mesh(aimGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
aimLine.visible = false; aimLine.renderOrder = 5;
export const aimDisc = new THREE.Mesh(new THREE.CircleGeometry(1, 36), new THREE.MeshBasicMaterial({ color: 0xff5577, transparent: true, opacity: 0.3, depthWrite: false })); aimDisc.rotation.x = -Math.PI / 2; aimDisc.visible = false; aimDisc.renderOrder = 5;
scene.add(aimLine, aimDisc);
export function updateAimIndicator() {
  const h = G.player; aimLine.visible = aimDisc.visible = false;
  if (!h || h.dead || aim.i < 0 || !aim.drag) return;
  const S = skS(h, aim.i), rng = skRange(h, aim.i);
  if (S.aim === 'line' || S.aim === 'dash') {
    const len = S.aim === 'dash' ? rng * clamp(0.35 + aim.power * 0.65, 0.35, 1) : rng, w = S.w || 1.2;
    aimLine.visible = true; aimLine.scale.set(w, 1, len);
    aimLine.position.set(h.x + aim.dx * len / 2, 0.08, h.z + aim.dz * len / 2); aimLine.rotation.y = Math.atan2(aim.dx, aim.dz);
    aimLine.material.color.setHex(S.aim === 'dash' ? 0xffffff : 0x7fdcff);
  } else if (S.aim === 'ground') {
    const d = rng * clamp(aim.power, 0.15, 1);
    aimDisc.visible = true; aimDisc.scale.set(S.radius, S.radius, 1); aimDisc.position.set(h.x + aim.dx * d, 0.08, h.z + aim.dz * d);
  }
}


export class AimIndicator {
  constructor(game) { this.game = game; }
  update() { updateAimIndicator(); }
}
