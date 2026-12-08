import { ref } from '../core/state.js';
import { angDiff, clamp } from '../util/math.js';
import { MODELS } from '../render/assets.js';
import { BLUE } from '../util/constants.js';
import { setRigAnim } from '../render/RigFactory.js';
import { animMonster } from '../units/Monster.js';
import { poseOverlay } from '../render/Poses.js';

/* ------------------------------ 시각 동기화 ------------------------------ */
/* 카메라 목표점에서 이 거리 밖의 리그(스키닝 메시)는 숨긴다: 화면 가장자리까지 대각선으로도 ~20 이내라 안전 여유를 둔 값.
   frustumCulled=false 인 리그가 라인 전체(미니언 수십 기)를 메인/그림자 패스에 모두 그리던 것을 막고, 애니메이션/VRM 갱신도 건너뛴다. */
export const CULL_R = 30;
function sync(G, dt) {
  const cx = G.cam.x, cz = G.cam.z, all = !!G.camOverride;
  for (const u of G.units) {
    if (!u.obj) continue;
    if (u.rig) {
      const rg = u.rig, near = all || Math.hypot(u.x - cx, u.z - cz) < CULL_R;
      rg.grp.visible = near && !(u.dead && u.type === 'hero' && u.deadT > 1.6);
      // 방향 보간
      const tf = u.faceT !== undefined ? u.faceT : u.face;
      u.face += angDiff(u.face, tf) * Math.min(1, dt * 16);
      rg.grp.position.set(u.x, u.airY || 0, u.z); rg.grp.rotation.y = u.face;
      if (u.dead) {
        rg.mixer.update(0);
        const k = Math.min(1, u.deadT / 0.5);
        rg.obj.rotation.x = -k * Math.PI / 2 * 0.97; rg.obj.position.y = (-MODELS[u.type === 'hero' ? u.def.model : (u.team === BLUE ? 'soldier' : 'xbot')].minY * rg.scale) * (1 - k) + 0.15 * k;
        if (u.type === 'minion') { const s = clamp(1.1 - u.deadT, 0.0001, 1); rg.grp.scale.setScalar(s * 0 + (u.deadT > 0.7 ? clamp((1.1 - u.deadT) / 0.4, 0.01, 1) : 1)); }
      } else {
        if (near) { setRigAnim(u, u.spd, dt); poseOverlay(u); }
      }
      if (rg.vrm && near) rg.vrm.update(dt);
    } else if (u.type === 'monster') animMonster(u, dt, G.t);
    else { u.obj.position.set(u.x, 0, u.z); }
  }
}


/* 프레임 시스템: 리그 애니메이션/포즈를 유닛 상태에 맞춰 동기화 (일시정지 중에는 dt=0) */
export class VisualSystem {
  constructor(game) { this.game = game; }
  update(dt, paused) { this.sync(paused ? 0 : dt); }
  sync(dt) { sync(this.game.state, dt); }
}
/* 호환 래퍼 (툴/테스트: __aos.syncVisual) */
export const syncVisual = (dt) => ref.game.visual.sync(dt);
