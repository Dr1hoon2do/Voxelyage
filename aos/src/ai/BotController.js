import { DIFF } from './difficulty.js';
import { G } from '../core/state.js';
import { botBuy, botPickSkill } from './BotActions.js';
import { learnSkill } from '../units/Hero.js';
import { rnd, rand } from '../util/math.js';
import { OK } from './bt.js';
import { Perception } from './Perception.js';
import { Strategist } from './Strategist.js';
import { Navigator } from './Navigator.js';
import { policyOf } from './GoalPolicy.js';
import { gridOf } from '../world/MapGrid.js';
import { nodeDodge, runTactics } from './Tactics.js';
import { botSpells } from './Spells.js';

/* ======================================================================
   봇 컨트롤러: 봇 영웅 한 명당 하나(h.bot). UnitSystem 이 영웅 갱신 직전에 update(dt)를 호출한다.
   계층:  Perception(블랙보드 s) → Strategist(효용 점수로 goal 선택, 히스테리시스/반응 지연) → Tactics(goal 별 행동 트리)
          → 실행(h.in: mx,mz,atk,prefer + 스킬/구매/귀환 호출)
   즉시 반응(사망·스킬 회피)은 전략 계층 위에서 가로챈다. 영웅별 스킬 로직은 def.tree 훅(skills/clear/push/escape)이 맡는다.
   외부(테스트/HUD)용 읽기: goal, state('lane'|'retreat'|'base'), mode('engage' = trade/fight), camp, stats(goal 별 시간·귀환·캠프 처치)
   ====================================================================== */
export class BotController {
  constructor(h) {
    this.h = h; this.flips = []; this.calmT = 0; this.goal = 'farm'; this.goalT = 0; this.camp = null; this.t = 0; this.think = 0; this.dodgeT = 0; this.dodgeDir = [0, 0];
    this.buyIdx = 0; this.queue = []; this.adaptN = 0; this.lastRecall = -99; this.jgDoneT = -99; this.laneOff = rnd(-0.6, 0.6);
    this.modes = {}; this.dly = {}; this.cd = {}; this.cdn = {}; this.sus = false; this.aggrT = 0; this.stuckT = 0; this.detourT = 0; this.recallCd = 0;
    this.stats = { goalT: {}, camps: 0, recalls: 0, switches: 0 };
    this.perception = new Perception(this); this.strategist = new Strategist(this); this.nav = new Navigator(this);
    this.policy = policyOf(gridOf());   // 모드의 목표 정책 (맵은 영웅 생성 전에 구워져 있다)
  }
  get state() { return this.h.dead || this.goal === 'base' ? 'base' : this.goal === 'recall' || this.goal === 'retreat' ? 'retreat' : 'lane'; }
  set state(_) { /* 파생값 (테스트가 대입해도 무시) */ }
  get mode() { return this.goal === 'trade' || this.goal === 'fight' ? 'engage' : this.goal; }
  set mode(_) { }
  update(dt) {
    const h = this.h, D = DIFF[G.diff], I = h.in, st = this.stats.goalT;
    I.atk = false; I.prefer = null; this.t += dt; this.think -= dt; this.dodgeT -= dt; this.aggrT -= dt;
    st[this.goal] = (st[this.goal] || 0) + dt;
    if (this.policy.frozen(h)) { I.mx = I.mz = 0; return; }   // 정책이 멈추라는 상태 (결투: 죽었거나 라운드 종료)
    if (h.dead) {   // 죽은 동안엔 구매만 (부활 후 바로 출발)
      this.goal = 'base'; this.camp = null; this.modes = {}; I.mx = I.mz = 0; if (G.t >= (this.buyT || 0)) { this.buyT = G.t + 1; botBuy(h); } return;
    }
    if (this.aggrT <= 0) { this.aggrT = 2; this.aggr = rand() < D.aggro; }
    if (G.t >= (this.hrT || 0)) { this.hrT = G.t + 1; this.hr = rand() < D.harass * 0.9 + 0.1; }   // 견제 의지: 1초 단위로 갱신
    while (h.sp > 0) { const k = botPickSkill(h); if (k < 0 || !learnSkill(h, k)) break; }
    // 진행 추적: 움직이지 않고 공격도 안 한 시간(idle), 이동 입력이 있는데 막혀서 멈춘 시간(stuck → 우회)
    const moved = this.px === undefined ? 1 : Math.hypot(h.x - this.px, h.z - this.pz);
    if (moved > 0.03 || this.atkPrev) this.actT = G.t;
    const wanted = Math.hypot(I.mx, I.mz) > 0.3 && !h.cast && !h.dash && h.stunT <= 0 && !h.recall && !h.aw;
    this.stuckT = wanted && moved < 0.01 ? this.stuckT + dt : 0;
    if (this.stuckT > 0.7) { this.detourT = G.t + 0.9; this.detourSign = rand() < 0.5 ? 1 : -1; this.stuckT = 0; }
    this.px = h.x; this.pz = h.z;
    const s = this.perception.sense(dt, D);
    s.tx = h.x; s.tz = h.z; s.goal = this.goal;
    botSpells(s);   // 소환사 스펠 (ai/Spells.js)
    if (nodeDodge(s) === OK) { this.atkPrev = !!I.atk; return; }
    this.strategist.decide(s);
    runTactics(s);
    this.atkPrev = !!I.atk;
    // 진동 방지(프레임 속도와 무관): 1초 안에 이동 방향이 4번 이상 뒤집히면 0.8초간 제자리에 선다. 급박한 상황(후퇴·큰 위험)은 제외
    const mv = Math.hypot(I.mx, I.mz) > 0.3;
    if (mv) { if (this.pmx !== undefined && I.mx * this.pmx + I.mz * this.pmz < 0) this.flips.push(this.t); this.pmx = I.mx; this.pmz = I.mz; }
    while (this.flips.length && this.t - this.flips[0] > 1) this.flips.shift();
    if (this.flips.length >= 4) { this.calmT = this.t + 0.8; this.flips.length = 0; }
    if (this.t < this.calmT && this.goal !== 'retreat' && this.goal !== 'recall' && s.dangerHere < s.hpAbs * 0.3) I.mx = I.mz = 0;
    // 귀환 기록: 채널이 끝나 분수에 도착하면 완료, 4초 안에 끊기면 5초간 재시도 금지
    if (h.recall) { this.recallOn = true; }
    else if (this.recallOn) { this.recallOn = false; if (s.inB) this.stats.recalls++; else this.recallCd = G.t + 5; }
    for (const k in this.dly) if (!s.seen[k]) delete this.dly[k];
  }
}
