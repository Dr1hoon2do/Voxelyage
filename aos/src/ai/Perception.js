import { slimeOut } from '../heroes/harinKit.js';
import { G } from '../core/state.js';
import { HALF_W } from '../util/constants.js';
import { clamp, dist } from '../util/math.js';
import { skMana } from '../units/Hero.js';
import { isRooted } from '../units/StatusEffects.js';
import { inFountain } from '../heroes/Skills.js';
import { baseX } from '../util/constants.js';
import { laneProg, lanePoint, projectToLane } from '../world/Lane.js';
import { botLastHit, engageOdds, heroDps, botPlan } from './BotActions.js';
import { TeamIntel } from './TeamIntel.js';
import { ThreatMap, towerThreat } from './ThreatMap.js';
import { buyQuote } from '../items/Inventory.js';

/* ======================================================================
   인식 계층(Perception / Blackboard): 영웅 한 명이 '아는 것'을 매 틱 하나의 객체 s(블랙보드)로 모은다.
   안개는 모델링하지 않으므로 적 위치를 그대로 읽되, 반응은 난이도별 지연/오차(Strategist 의 반응 지연, 스킬 조준 오차)로 둔다.
   라인 좌표: pr = laneProg(team, h) = 내 쪽 라인 끝에서의 호 길이, off = 라인에서의 법선 거리. fx,fz = 지금 위치에서 적 기지 쪽 단위 방향.
   영웅 트리 훅이 읽는 필드: h B(=컨트롤러) D foe fd fp has hpP hpAbs danger underTower pushStance roll dx dz ang missileLive killable foeRanged
                              foeFleeing lethal retaliate engaging foeDanger fx fz (+ cornered ready odds)
   ====================================================================== */
export class Perception {
  constructor(bot) { this.bot = bot; }
  sense(dt, D) {
    const bot = this.bot, h = bot.h, team = h.team, I = TeamIntel.of(team).refresh(), W = I.W, melee = !!h.def.melee;
    let foe = null, fd = 1e9;
    for (const e of I.foes) { const d = dist(h, e); if (d < fd) { fd = d; foe = e; } }
    const has = !!foe, hpP = h.hp / h.maxhp, mpP = h.mp / h.maxmp;
    const lp = projectToLane(h), pr = laneProg(team, h), here = lanePoint(team, pr, 0);
    const s = { h, B: bot, bot, D, dt, I, W, melee, foe, fd: has ? fd : 1e9, has, hpP, mpP, hpAbs: h.hp + h.shield, pr, off: lp.off, fx: here.fx, fz: here.fz, nx: team === 0 ? -here.fz : here.fz, nz: team === 0 ? here.fx : -here.fx, seen: {}, level: h.level };
    s.engaging = bot.goal === 'trade' || bot.goal === 'fight';
    s.inB = inFountain(h, team); s.baseD = Math.hypot(h.x - baseX(team), h.z);
    s.underTower = towerThreat(h.x, h.z, team, 0.5);
    s.ownTowerNear = G.towers[team].some((t) => !t.dead && Math.hypot(h.x - t.x, h.z - t.z) < t.range + 1);
    // 웨이브 기준 서는 위치(진행 거리): 아군 선두 뒤. 미니언이 없으면 내 가장 바깥 구조물 앞
    s.front = W.aFront;
    s.stand = W.aFront !== null ? W.aFront - (melee ? (h.level < 3 ? 2.0 : 0.8) : 2.6) : W.oP + 3;
    let enemyMin = null, bms = 1e9, anyEnemyMin = null, mind = 1e9, enN = 0, alN = 0, enD = 0;
    for (const u of G.units) {
      if (u.dead || u.type !== 'minion') continue;
      const d = dist(h, u);
      if (d < 9) { if (u.team === team) alN++; else enN++; }
      if (u.team !== team && d < 7.5) enD++;   // 어그로 반경 안의 적 미니언 (영웅을 때리면 이들이 나를 노린다)
      if (u.team === team) continue;
      const sc = u.hp + d * 8; if (d - u.r * 0.6 <= h.range && sc < bms) { bms = sc; enemyMin = u; }
      if (d < mind) { mind = d; anyEnemyMin = u; }
    }
    Object.assign(s, { enemyMin, anyEnemyMin, enN, alN, enD });
    s.LH = botLastHit(h);
    s.ready = melee ? !!h.def.ready(h) : true;
    s.idle = G.t - (bot.actT || 0);   // 아무것도 안 하고(이동·공격 없이) 버틴 시간
    s.early = melee && (h.level < 3 || (h.level < 5 && !s.ready)) && s.idle < 5;   // 근접 초반 교리: 진입 스킬이 없으면 사거리 긴 적에게 맞기만 하므로 몸을 사린다(5초 교착되면 해제)
    // 체력 관리(sustain): 55% 이하로 떨어지면 70% 회복할 때까지 웨이브 뒤에서 버틴다 (히스테리시스)
    if (hpP < 0.55) bot.sus = true; else if (hpP > 0.7) bot.sus = false;
    s.sustain = !!bot.sus && h.level < 10;
    if (has) {
      s.fp = foe.hp / foe.maxhp;
      s.foeSafe = !towerThreat(foe.x, foe.z, team, 0.8) && !s.underTower;
      s.foeRanged = !foe.def.melee;
      s.inFoeRange = fd < foe.range + (s.early && !foe.def.melee ? 1.6 : 0.8);
      s.foeBeyondWave = W.aFront === null ? G.t > 30 : laneProg(team, foe) - W.aFront > 5.5;   // 적이 우리 웨이브 앞쪽 깊숙이 있음 → 쫓아가면 적 웨이브에 노출
      s.odds = engageOdds(h, foe);
      s.grip = h.def.grip ? h.def.grip(h, foe) : 0;   // 영웅 교리: 상대를 붙잡아 둔 정도 (하린: 점액 중첩 비율)
      s.foeReady = 0; for (let i = 0; i < 4; i++) if (foe.rank[i] > 0 && foe.cd[i] <= 0.5 && foe.mp >= skMana(foe, i)) s.foeReady++;   // 적의 사용 가능한 스킬 수
      if (bot.pReady !== undefined && s.foeReady < bot.pReady) bot.foeCastT = G.t;                                                      // 적이 스킬을 방금 썼다 → 그 직후가 파고들 틈
      bot.pReady = s.foeReady;
      s.foeWindow = G.t - (bot.foeCastT || -99) < 2.5 && s.foeReady <= 1;
      s.burst = (heroDps(foe, h) * 3 + s.foeReady * (45 + foe.level * 14)) * (1 - slimeOut(foe.sl));   // 치명 피해 예측
      s.lethal = s.hpAbs <= s.burst * 1.2;
      { const dtt = Math.max(1e-3, G.t - (bot.pfdT === undefined ? G.t - 0.033 : bot.pfdT)); let raw = bot.pfd === undefined ? 0 : (bot.pfd - fd) / dtt; raw = clamp(raw, -15, 15); bot.cr = (bot.cr || 0) * 0.8 + raw * 0.2; bot.pfd = fd; bot.pfdT = G.t; }   // 접근 속도(+ = 다가옴) 지수 평활
      s.foeFleeing = s.fp < 0.45 && bot.cr < -1.2 && fd > 2.2 && (D.skillProb >= 0.7 || !!bot.aggr);
      s.foeCC = isRooted(foe) || foe.stunT > 0;
      { const mult = 100 / (100 + Math.max(0, h.defKey === 'harin' ? foe.mr : foe.armor)); let sk = 0;   // 하린 스킬은 마법 피해
        for (let i = 0; i < 4; i++) if (h.rank[i] > 0 && h.cd[i] <= 0.4 && h.mp >= skMana(h, i)) sk += i === 3 ? 100 + 100 * h.rank[3] + h.ad * 0.8 : 40 + h.level * 12 + h.ad * 0.3;
        s.myBurst = heroDps(h, foe) * 2 + sk * mult; }
      s.killable = foe.hp + foe.shield <= s.myBurst * 0.9 && (D.skillProb >= 0.7 || !!bot.aggr);
      { let my = 0; for (let i = 0; i < 4; i++) if (h.rank[i] > 0 && h.cd[i] <= 0.5 && h.mp >= skMana(h, i)) my++; s.myReady = my;
        s.disadv = h.level < 8 && !s.killable && (foe.level > h.level || s.odds < 0.8 || s.foeReady > my + 1); }
      s.wallZ = Math.abs(lp.off) < HALF_W + 1 ? HALF_W - Math.abs(lp.off) : 9;   // 정글에선 라인 벽 없음
      s.backRoom = s.baseD - 6; s.cornered = s.wallZ < 2.2 || s.backRoom < 5;
      s.foeAtOwnTower = G.towers[team].some((tw) => !tw.dead && Math.hypot(foe.x - tw.x, foe.z - tw.z) < tw.range + 1.2);
    }
    // 주변 위협 평가: 지점 (x,z)에서 3초간 적 미니언·포탑에게 받을 예상 피해
    s.danger = (x, z) => {
      let dps = 0;
      for (const u of G.units) { if (u.dead || u.team === team || u.type !== 'minion') continue; const dd = Math.hypot(u.x - x, u.z - z), rr = u.range + 1.0, w = dd < rr ? 1 : dd < rr + 4 ? 0.4 : 0; if (w) dps += w * u.dmg * u.as * 100 / (100 + Math.max(0, h.armor)); }
      if (towerThreat(x, z, team, 0.3)) dps += 110;
      return dps * 3;
    };
    s.foeDanger = has ? s.danger(foe.x, foe.z) : 0;
    s.dangerHere = s.danger(h.x, h.z);
    s.threatHere = ThreatMap.of(team).at(h.x, h.z) * 3;
    s.retaliate = G.t - (h.lastHeroHitT || -99) < 2.5;                  // 최근 적 영웅에게 맞았다
    s.minHeat = !s.retaliate && G.t - (h.lastMinHitT || -99) < 1.5;     // 미니언/포탑에게만 맞고 있다
    s.recentHit = G.t - (h.lastDmgT || -99) < 2.5;
    s.hunted = has && fd < 15 && !foe.recall;
    s.cau = h.level < 9 && (s.sustain || !!s.disadv || hpP < 0.7);       // 신중 모드: 체력이 깎였거나 열세일 때만 라인 피해 회피 규칙을 켠다
    s.abort = !has || (s.underTower && hpP < 0.5) || s.dangerHere > s.hpAbs * 0.55;   // 위급하면 의지(최소 유지 시간)를 끊는다
    s.pushStance = hpP > 0.45 && (!has || fd > 20 || !!foe.recall);
    // 상점: 다음 구매 계획이 있고 살 수 있다 (구성품 포함) → 귀환 가치
    if (G.t >= (bot.planT || 0)) { bot.planT = G.t + 0.5; const plan = botPlan(h); bot.canBuy = !!plan; bot.planPrice = plan ? buyQuote(h, plan.id).price : 0; }
    s.canBuy = bot.canBuy; s.planPrice = bot.planPrice;
    return s;
  }
}
