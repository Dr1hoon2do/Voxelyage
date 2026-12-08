import { DIFF } from './difficulty.js';
import { G } from '../core/state.js';
import { botPickSkill } from './BotActions.js';
import { learnSkill } from '../units/Hero.js';
import { dist } from '../util/math.js';
import { botSense } from './Blackboard.js';
import { botRoot } from './RootTree.js';
import { SURV_STATE } from './SurvivalTree.js';

export function botUpdate(h, dt) {
  const B = h.bot, D = DIFF[G.diff], I = h.in;
  I.atk = false; I.prefer = null; B.t += dt; B.think -= dt; B.dodgeT -= dt; B.aggrT = (B.aggrT || 0) - dt;
  if (B.aggrT <= 0) { B.aggrT = 2; B.aggr = Math.random() < D.aggro; }
  while (h.sp > 0) { const k = botPickSkill(h); if (k < 0 || !learnSkill(h, k)) break; }
  if (!B.cd) { B.cd = {}; B.cdn = {}; B.dly = {}; }
  let foe = null, fd = 1e9;
  for (const e of G.heroes) { if (e.team === h.team || e.dead) continue; const d = dist(h, e); if (d < fd) { fd = d; foe = e; } }
  const hpP = h.hp / h.maxhp;
  if (B.px === undefined || Math.hypot(h.x - B.px, h.z - B.pz) > 0.03 || B.atkPrev) B.actT = G.t;
  B.px = h.x; B.pz = h.z;
  const S = botSense(h, foe, fd, hpP); S.dt = dt;
  botRoot(S);
  B.atkPrev = !!I.atk;
  if (B.mode !== S.ran && !SURV_STATE[B.mode]) B.mode = null;         // 이번 틱에 실행되지 않은 모드는 해제 (생존 모드는 회피 등에 잠깐 밀려도 유지)
  if (!h.dead) B.state = SURV_STATE[B.mode] || 'lane';
  for (const k in B.dly) if (!S.seen[k]) delete B.dly[k];
}

/* 봇 컨트롤러: 영웅 한 명의 한 틱 판단(센서 → 유틸리티 모드 → 행동 트리 → h.in 입력). UnitSystem 이 영웅 갱신 직전에 호출한다. */
export class BotController {
  constructor(game) { this.game = game; }
  update(h, dt) { botUpdate(h, dt); }
}
