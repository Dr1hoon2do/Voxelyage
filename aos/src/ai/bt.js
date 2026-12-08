import { G } from '../core/state.js';
import { rnd } from '../util/math.js';

/* ================= 행동 트리 (Behavior Tree) 코어 =================
   노드는 (s) => 상태 함수. s = 블랙보드(botSense가 매 틱 만든다). 상태: OK(성공) / FAIL(실패) / RUN(진행 중)
   Sel(a,b,..)   : 앞에서부터 FAIL이 아닌 첫 자식의 상태를 돌려준다 (우선순위 선택)
   Seq(a,b,..)   : 모두 OK여야 OK. 중간에 FAIL/RUN이면 그 상태에서 멈춘다
   Par(a,b,..)   : 모든 자식을 실행(채널 병행: 이동/공격/스킬). 하나라도 FAIL이 아니면 OK(RUN이 있으면 RUN)
   Cond(fn)      : fn(s)가 참이면 OK 아니면 FAIL          Act(fn): fn(s) 실행 후 항상 OK
   Run(fn)       : fn(s)가 직접 OK/FAIL/RUN을 돌려준다   Not(n) / Succeed(n): 결과 반전 / 항상 OK
   Cooldown(key,sec,n): n이 FAIL이 아닐 때 sec초 동안 재실행 막음
   Delay(key,lo,hi,n) : 사람 같은 반응 지연. 조건이 처음 도달한 뒤 lo~hi초 후에야 n 실행(그동안 RUN)
   Mode(name,enter,keep,minT,cool,act): '의지' 행동. 진입하면 minT 동안은 흔들리지 않고, 이후엔 keep 조건이 참인 동안만 RUN 유지 */
export const OK = 1, FAIL = 0, RUN = 2;
export const Sel = (...c) => (s) => { for (const f of c) { const r = f(s); if (r !== FAIL) return r; } return FAIL; };
export const Seq = (...c) => (s) => { for (const f of c) { const r = f(s); if (r !== OK) return r; } return OK; };
export const Par = (...c) => (s) => { let any = FAIL; for (const f of c) { const r = f(s); if (r === RUN) any = RUN; else if (r === OK && any === FAIL) any = OK; } return any; };
export const Cond = (fn) => (s) => (fn(s) ? OK : FAIL);
export const Act = (fn) => (s) => { fn(s); return OK; };
export const Run = (fn) => (s) => fn(s);
export const Not = (n) => (s) => { const r = n(s); return r === OK ? FAIL : r === FAIL ? OK : r; };
export const Succeed = (n) => (s) => { n(s); return OK; };
export const Cooldown = (key, sec, n) => (s) => { const B = s.B; if ((B.cdn[key] || 0) > G.t) return FAIL; const r = n(s); if (r !== FAIL) B.cdn[key] = G.t + sec; return r; };
export const Delay = (key, lo, hi, n) => (s) => {
  const B = s.B, d = B.dly[key]; s.seen[key] = 1;
  if (!d) { B.dly[key] = { at: G.t + rnd(lo, hi) }; return RUN; }
  if (G.t < d.at) return RUN;
  return n(s);
};
export const Mode = (name, enter, keep, minT, cool, act) => (s) => {
  const B = s.B;
  if (B.mode === name) {
    if ((G.t - B.modeT < minT && !s.abort) || keep(s)) { s.ran = name; act(s); return RUN; }
    B.mode = null; B.cd[name] = G.t + cool; return FAIL;
  }
  if ((B.cd[name] || 0) <= G.t && enter(s)) { B.mode = name; B.modeT = G.t; s.ran = name; act(s); return RUN; }
  return FAIL;
};
