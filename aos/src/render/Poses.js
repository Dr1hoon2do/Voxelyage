import * as THREE from 'three';
import { clamp } from '../util/math.js';

export const _q = new THREE.Quaternion(), _e = new THREE.Euler();
export function addRot(b, x, y, z) { if (!b) return; _q.setFromEuler(_e.set(x, y, z)); b.quaternion.multiply(_q); }
/* 공격/시전 모션: 팔·척추를 '기준 자세(T) 대비 월드 회전'으로 목표 지정해 애니메이션 위에 덮어쓴다 */
export const D2R = Math.PI / 180;
export const qE = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * D2R, y * D2R, z * D2R, 'YXZ'));
export const IDQ = new THREE.Quaternion();
export const POSES = {
  atk: { R: qE(0, 80, -8), L: qE(0, -48, 6), S: qE(0, -10, 0) },
  q: { R: qE(0, 88, 0), L: qE(0, -88, 0), S: qE(10, 0, 0) },
  w: { R: qE(0, -65, 0), L: qE(0, 65, 0), S: qE(30, 0, 0) },
  e: { R: qE(0, 0, -105), L: qE(0, 0, 105), S: qE(-7, 0, 0) },
  r1: { R: qE(0, 12, -128), L: qE(0, -70, 0), S: qE(-12, 0, 0) },
  r2: { R: qE(0, 88, 0), L: qE(0, -60, 0), S: qE(16, 0, 0) },
};
export const _T = new THREE.Quaternion(), _A = new THREE.Quaternion(), _B = new THREE.Quaternion();
export function applyAbs(rg, name, D, w) {
  const r = rg.rest && rg.rest[name], b = rg.bones[name]; if (!r || !b || w < 0.002) return;
  _T.copy(r.PrInv).multiply(D).multiply(r.Wr); b.quaternion.slerp(_T, w);
}
export const ease = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export function poseOverlay(u) {
  const rg = u.rig, P = u.pose; if (!rg || u.type !== 'hero' || !P) return;
  let sp = POSES[P.type], R, L, S;
  if (P.type === 'r') {
    const k = ease((P.p - 0.62) / 0.3);
    R = _A.copy(POSES.r1.R).slerp(POSES.r2.R, k).clone(); L = _B.copy(POSES.r1.L).slerp(POSES.r2.L, k).clone(); S = POSES.r1.S.clone().slerp(POSES.r2.S, k);
  } else { R = sp.R; L = sp.L; S = sp.S; }
  applyAbs(rg, 'RightArm', R, P.e * 0.95); applyAbs(rg, 'LeftArm', L, P.e * 0.95); applyAbs(rg, 'Spine1', S, P.e * 0.8);
}
