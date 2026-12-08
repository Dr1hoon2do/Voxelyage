import { ref } from '../core/state.js';
import { angDiff, clamp } from '../util/math.js';
import { MODELS } from '../render/assets.js';
import { BLUE } from '../util/constants.js';
import { setRigAnim } from '../render/RigFactory.js';
import { animMonster } from '../units/Monster.js';
import { poseOverlay } from '../render/Poses.js';

/* ------------------------------ 시각 동기화 ------------------------------ */
function sync(G, dt) {
  for (const u of G.units) {
    if (!u.obj) continue;
    if (u.rig) {
      const rg = u.rig;
      // 방향 보간
      const tf = u.faceT !== undefined ? u.faceT : u.face;
      u.face += angDiff(u.face, tf) * Math.min(1, dt * 16);
      rg.grp.position.set(u.x, u.airY || 0, u.z); rg.grp.rotation.y = u.face;
      if (u.dead) {
        rg.mixer.update(0);
        const k = Math.min(1, u.deadT / 0.5);
        rg.obj.rotation.x = -k * Math.PI / 2 * 0.97; rg.obj.position.y = (-MODELS[u.type === 'hero' ? u.def.model : (u.team === BLUE ? 'soldier' : 'xbot')].minY * rg.scale) * (1 - k) + 0.15 * k;
        if (u.type === 'minion') { const s = clamp(1.1 - u.deadT, 0.0001, 1); rg.grp.scale.setScalar(s * 0 + (u.deadT > 0.7 ? clamp((1.1 - u.deadT) / 0.4, 0.01, 1) : 1)); }
        if (u.type === 'hero' && u.deadT > 1.6) rg.grp.visible = false;
      } else {
        if (Math.abs(u.x - G.cam.x) < 46) { setRigAnim(u, u.spd, dt); poseOverlay(u); }
      }
      if (rg.vrm) rg.vrm.update(dt);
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
