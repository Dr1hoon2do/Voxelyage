import { SL_CONTACT, SL_HOLD, SL_STEP, slimeSlow } from '../heroes/harinKit.js';
import { cancelRecall } from '../heroes/Skills.js';
import { ease } from '../render/Poses.js';
import { clamp } from '../util/math.js';
import { burnTick } from '../items/ItemFx.js';
import { cleanseCC, igniteTick } from '../spells/kit.js';

/* ---- 상태 이상 / 버프 ----
   StatusEffects = 유닛이 소유한 컴포넌트(u.status). 값(slows, stunT, rootT, shield …)은 기존 필드명 그대로 유닛에 있고(툴/시나리오가 직접 읽는다),
   틱/적용/해제 로직만 이 클래스가 맡는다. 아래 모듈 함수들은 호환용 얇은 래퍼. */
export class StatusEffects {
  constructor(u) { this.u = u; }
  get t() { return this.u.game.state.t; }
  rooted() { return this.u.rootT > 0; }
  /* 둔화는 합산(상한 없음, 이동속도는 0 아래로 내려가지 않음) */
  slowSum() { const u = this.u; let s = slimeSlow(u) + (u.fslowT > 0 ? u.fslow : 0) + (u.chillT > this.t ? 0.15 : 0); for (const e of u.slows) s += e.amt; return s; }
  msMul() {
    const u = this.u, t = this.t; let b = 0; for (const e of u.msb) b += e.amt;
    if (u.oocMs && t - Math.max(u.lastDmgT || -99, u.lastDealT || -99) > 5) b += u.oocMs; /* ITEM-HOOK */ if (u.walled > t) b += 0.15;
    if (u.fx) { if (u.fx.l_quiver && u.hp < u.maxhp * 0.4) b += 0.15; if (u.clockT > t) b += 0.15; }
    return (1 + b) * Math.max(0, 1 - this.slowSum());
  }
  applySlow(amt, t, src) { const u = this.u; if (u.structure || u.dead || u.cleanT > this.t) return; if (u.slowRes) amt *= 1 - u.slowRes; /* ITEM-HOOK */ if (u.slows.length < 12) u.slows.push({ amt, t, src }); }
  applyStun(t, air) { const u = this.u; if (u.structure || u.dead || u.cleanT > this.t) return;   // 정화: 면역 중에는 걸리지 않는다
    u.stunT = Math.max(u.stunT, t); if (air) u.airDur = u.stunT; if (u.type === 'hero') { u.aw = null; u.cast = null; u.dash = null; u.rec = null; } cancelRecall(u); }
  clear() { const u = this.u; u.slows.length = 0; u.msb.length = 0; u.rootT = 0; u.stunT = 0; u.airDur = 0; u.airY = 0; u.pull = null; u.dr = 0; u.drT = 0; u.asbT = 0; u.shield = 0; u.shieldT = 0; u.sl = 0; u.slSrc = null; u.slDec = 0; u.fslow = 0; u.fslowT = 0; u.silT = 0; u.att = null; u.link = null; u.igT = 0; u.grvT = 0; u.exhT = 0; u.cleanT = 0; u.ghostT = 0; }
  tick(dt) {
    const u = this.u, t = this.t;
    if (u.burnT > 0) burnTick(u, dt);
    if (u.igT > 0) igniteTick(u, dt);   // 점화
    if (u.cleanT > t) cleanseCC(u);   // 정화 면역: 직접 대입되는 속박/침묵 등도 다음 틱에 제거
    for (let i = u.slows.length - 1; i >= 0; i--) if ((u.slows[i].t -= dt) <= 0) u.slows.splice(i, 1);
    for (let i = u.msb.length - 1; i >= 0; i--) if ((u.msb[i].t -= dt) <= 0) u.msb.splice(i, 1);
    if (u.rootT > 0) u.rootT -= dt;
    if (u.silT > 0) u.silT -= dt;
    if (u.fslowT > 0 && (u.fslowT -= dt) <= 0) u.fslow = 0;
    if (u.sl > 0) {   // 점액 중첩 감소: 하린이 계속 영향을 주면(3.5 이내 접촉 포함) 유지, 4초 지나면 0.2초마다 1중첩
      const hs = u.slSrc;
      if (hs && !hs.dead && Math.hypot(hs.x - u.x, hs.z - u.z) < SL_CONTACT) u.slT = t;
      if (t - u.slT <= SL_HOLD) u.slDec = 0; else if ((u.slDec += dt) >= SL_STEP) { u.slDec = 0; u.sl--; }
    }
    if (u.stunT > 0) { u.stunT -= dt; if (u.stunT <= 0) { u.stunT = 0; u.airDur = 0; } }
    if (u.pull) { const p = u.pull; p.t += dt; const k = ease(p.t / p.dur); u.x = p.sx + (p.tx - p.sx) * k; u.z = p.sz + (p.tz - p.sz) * k; if (p.t >= p.dur) u.pull = null; }
    u.airY = (u.airDur > 0 && u.stunT > 0 ? 2.2 * Math.sin(Math.PI * clamp(1 - u.stunT / u.airDur, 0, 1)) : 0) + (u.dash && u.dash.leap ? 1.7 * Math.sin(Math.PI * clamp(u.dash.t / u.dash.dur, 0, 1)) : 0);
    if (u.drT > 0) { u.drT -= dt; if (u.drT <= 0) u.dr = 0; }
    if (u.asbT > 0) u.asbT -= dt;
  }
}
/* 호환 래퍼 (스킬/AI/아이템 모듈이 함수형으로 호출) */
export const isRooted = (u) => u.rootT > 0;
export const slowSum = (u) => u.status.slowSum();
export const msMul = (u) => u.status.msMul();
export const applySlow = (u, amt, t, src) => u.status.applySlow(amt, t, src);
export const applyStun = (u, t, air) => u.status.applyStun(t, air);
export const clearStatus = (u) => u.status.clear();
export const tickStatus = (u, dt) => u.status.tick(dt);
