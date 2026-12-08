import { G } from '../core/state.js';

/* ================= 행동 트리 (Behavior Tree) 코어 =================
   노드는 (s) => 상태 함수. s = 블랙보드(Perception 이 매 틱 만든다). 상태: OK(성공) / FAIL(실패) / RUN(진행 중)
   Sel(a,b,..)   : 앞에서부터 FAIL이 아닌 첫 자식의 상태를 돌려준다 (우선순위 선택)
   Seq(a,b,..)   : 모두 OK여야 OK. 중간에 FAIL/RUN이면 그 상태에서 멈춘다
   Par(a,b,..)   : 모든 자식을 실행(채널 병행: 이동/공격/스킬). 하나라도 FAIL이 아니면 OK(RUN이 있으면 RUN)
   Cond(fn)      : fn(s)가 참이면 OK 아니면 FAIL          Act(fn): fn(s) 실행 후 항상 OK
   Run(fn)       : fn(s)가 직접 OK/FAIL/RUN을 돌려준다   Not(n) / Succeed(n): 결과 반전 / 항상 OK
   Cooldown(key,sec,n): n이 FAIL이 아닐 때 sec초 동안 재실행 막음
   Mode(name,enter,keep,minT,cool,act): '의지' 행동(전술 하위 모드). 진입하면 minT 동안은 흔들리지 않고, 이후엔 keep 조건이 참인 동안만 RUN 유지. 상태는 s.bot.modes 에 */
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
export const Mode = (name, enter, keep, minT, cool, act) => (s) => {
  const B = s.bot, m = B.modes[name] || (B.modes[name] = { on: false, t: 0, cd: 0, seen: 0 });
  if (m.on && G.t - m.seen > 0.3) m.on = false;   // 한동안 평가되지 않았으면 해제 (목표가 바뀐 경우)
  if (m.on) {
    if ((G.t - m.t < minT && !s.abort) || keep(s)) { m.seen = G.t; act(s); return RUN; }
    m.on = false; m.cd = G.t + cool; return FAIL;
  }
  if (m.cd <= G.t && enter(s)) { m.on = true; m.t = G.t; m.seen = G.t; act(s); return RUN; }
  return FAIL;
};
