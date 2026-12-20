import { ST, ref } from '../core/state.js';
import { burst, floater } from '../render/Fx.js';
import { slimeOut } from '../heroes/harinKit.js';
import { wHit } from '../heroes/luminaKit.js';
import { applySlow } from '../units/StatusEffects.js';
import { cancelRecall } from '../heroes/Skills.js';
import { SND } from '../util/audio.js';
import { BLUE, COL, MAX_LV, TEAM_NAME, xpNeed } from '../util/constants.js';
import { $ } from '../util/dom.js';
import { gainShield, itemHit, itemPre } from '../items/ItemFx.js';
import { Projectiles } from './Projectiles.js';

/* ------------------------------ 전투 ------------------------------
   Combat = 피해 파이프라인(아이템 훅 포함) · 평타 · 사망 처리(보상) · 경험치/골드 · 구조물 보호 체인 · 종료.
   game 을 주입받아 game.state / game.world / game.hud 로 접근한다. 투사체는 this.proj(Projectiles). 유닛별 사망 보상은 u.onDeath(killer) 가 맡는다. */
export const LATE_LV = 6, LATE_AMP = 0.05, FATIGUE_T = 12, FATIGUE_AMP = 0.08, OVERTIME_T = 900;
export class Combat {
  constructor(game) { this.game = game; this.proj = new Projectiles(game, this); }
  get state() { return this.game.state; }
  faceTo(u, dx, dz) { u.faceT = Math.atan2(dx, dz); }
  popText(src, tgt, amount, type) {
    const involved = (src && src.type === 'hero') || tgt.type === 'hero';
    if (!involved) return;
    const toPlayer = tgt === this.state.player;
    floater(tgt.x, tgt.h + 0.3, tgt.z, String(Math.round(amount)), type === 'magic' ? '#b58cff' : type === 'true' ? '#ffffff' : toPlayer ? '#ff6b5e' : tgt.type === 'hero' ? '#ffe27a' : '#ffffff', tgt.type === 'hero');
  }
  /* 피해 파이프라인: 버프/중첩 → 아이템 pre → 방어/마저 → 감소/보호막 → 적용 → 흡혈·가시·보호막 훅 → 팝업 → 아이템 hit → 사망 */
  damage(src, tgt, raw, opt = {}) {
    const t = this.state.t;
    if (tgt.dead || tgt.protected) return 0;
    if (src && src.bfPow > t) raw *= 1.1;   // 정글 버프(화염 골렘/나무정령): 주는 피해 +10%
    if (src && src.sl > 0) raw *= 1 - slimeOut(src.sl);   // 점액 중첩: 주는 피해 감소(단일 배율)
    if (tgt.type === 'hero' && src && src.type !== 'hero') tgt.lastMinHitT = t;   // 미니언·포탑에게 맞은 시각 (봇의 대응 판단용)
    if (ST.statBasic && src && src.onHit && !opt.thorn) raw += src.onHit;   // ITEM-HOOK: 평타 추가 피해
    if (tgt.structure && src && src.type !== 'tower' && t > OVERTIME_T) raw *= 1 + Math.min(1, (t - OVERTIME_T) / 900);   // 연장전: 15분 이후 구조물이 받는 피해가 점점 늘어(30분에 x2) 방어 쪽 교착에서도 게임이 끝난다
    if (src && src.type === 'hero' && tgt.type === 'hero' && src.level > LATE_LV) raw *= 1 + LATE_AMP * (src.level - LATE_LV);   // 후반 교전 단축: 레벨 7부터 영웅→영웅 피해 레벨당 +5% (12레벨 +30%)
    if (src && src.type === 'hero' && tgt.type === 'hero') {   // 교착 방지(교전 피로): 영웅끼리 6초 넘게 끊김 없이 싸운 지 12초가 지나면 초당 +8% (최대 +600%)
      if (t - (src.hfLast ?? -99) > 6) src.hfStart = t;
      src.hfLast = t; raw *= 1 + Math.min(6, Math.max(0, t - src.hfStart - FATIGUE_T) * FATIGUE_AMP);
    }
    raw = itemPre(src, tgt, raw, opt);   // ITEM-HOOK: 받는 피해 감소 / 방어력 감소 보정
    const type = opt.pure ? 'true' : opt.type || 'phys';   // 피해 유형: phys(방어력) / magic(마법저항력) / true(무시)
    let d = type === 'true' ? raw : type === 'magic' ? raw * 100 / (100 + Math.max(0, tgt.mr * (src && src.magicPen ? 1 - src.magicPen : 1)))
      : raw * 100 / (100 + Math.max(0, tgt.armor * (src && src.armorPen ? 1 - src.armorPen : 1)));   // ITEM-HOOK: 방어 관통 / 마법 관통
    if (tgt.drT > 0) d *= 1 - tgt.dr;
    if (tgt.shield > 0) { const a = Math.min(tgt.shield, d); tgt.shield -= a; d -= a; if (d <= 0.001) { if (a > 1 && (src && src.type === 'hero' || tgt.type === 'hero')) floater(tgt.x, tgt.h + 0.3, tgt.z, '방어', '#c9e8ff', false); return 0; } }   // 보호막이 전부 막은 피해는 피해로 취급하지 않음
    tgt.hp -= d; tgt.lastDmgT = t; if (src) src.lastDealT = t;
    if (this.state.arena && tgt.type === 'hero') this.game.arena.onDamage(src, tgt, d);   // 아레나: 피해 집계 / 무적 허수아비
    // ITEM-HOOK: 흡혈(평타 생명력 흡수 + 모든 피해 흡혈) / 슬로우 / 반사 / 저체력 보호막
    if (src && src.type === 'hero' && d > 0 && !opt.thorn && (src.ls || src.omni)) { const lsx = src.hp < src.maxhp * 0.5 && src.lsDbl ? 2 : 1; src.hp = Math.min(src.maxhp, src.hp + d * ((ST.statBasic ? src.ls * lsx : 0) + src.omni) * (tgt.type === 'hero' || tgt.structure ? 1 : 0.33)); }
    if (ST.statBasic && src && src.onHitSlow && tgt.hp > 0) applySlow(tgt, src.onHitSlow, 1.2, src);
    if (tgt.thorns && src && !src.structure && !src.dead && d > 0 && !opt.thorn) this.damage(tgt, src, d * tgt.thorns, { pure: true, thorn: true });
    if (tgt.lowShield && tgt.hp > 0 && tgt.hp < tgt.maxhp * 0.3 && t >= (tgt.lowShieldCd || 0)) { tgt.lowShieldCd = t + 60; gainShield(tgt, 200 + 0.12 * tgt.maxhp, 3); }
    if (tgt.type === 'hero') { cancelRecall(tgt); if (src && src.type === 'hero') { tgt.lastHeroHitT = t; } if (src && tgt.def.passive.onHurt) tgt.def.passive.onHurt(tgt, src, d); }
    if (src && src.type === 'hero' && tgt.type === 'hero') { src.towerAggro = t + 3.2; src.drawT = t + 2.2; src.drawTeam = tgt.team; }   // 영웅을 때리면 피해자 팀 미니언이 그 영웅을 노린다(어그로)
    if (src && src.type === 'hero' && tgt.type !== 'hero') tgt.lastHeroHitBy = src;
    if (src && src.type === 'hero' && tgt.type === 'hero') tgt.lastHeroAtk = src;
    if (d > 0 && !opt.quiet) this.popText(src, tgt, d, type);
    if (d > 0) itemHit(src, tgt, d, opt);   // ITEM-HOOK: 적중 시 고유 효과
    if (tgt.hp <= 0) { tgt.hp = 0; this.die(tgt, src); }
    if (src && (src.wBuf || src.wLast) && !tgt.dead) wHit(src, tgt, opt);   // 루미나 W 강화
    return d;
  }
  /* 평타: 근접은 즉시 피해, 원거리/영웅/포탑은 투사체 */
  attack(a, t) {
    const hero = a.type === 'hero', P = hero ? a.def.passive : null;
    a.atkCd = 1 / (a.as || 1); a.act = 1; this.faceTo(a, t.x - a.x, t.z - a.z); a.face = a.faceT;
    let dmg = hero ? a.ad * (a.adMul || 1) : a.dmg;
    if (a.siege && t.structure) dmg *= 2.4;
    if (hero) { SND.shoot(a.x); if (P.onAttack) P.onAttack(a, t); }
    if (hero && a.def.melee) {
      ST.statBasic = true; this.damage(a, t, dmg); ST.statBasic = false; burst(t.x, 1.1, t.z, 0xffffff, 5, 3, 0.3, 0.9); SND.hit(t.x); if (P.onHit) P.onHit(a, t); return;
    }
    if (hero) burst(a.x + Math.sin(a.face) * 0.7, 1.4, a.z + Math.cos(a.face) * 0.7, 0xffffff, 3, 2, 0.15, 1.4);
    if (a.ranged || hero || a.type === 'tower') {
      const fx = a.type === 'tower' ? 0 : Math.sin(a.face) * 0.6, fz = a.type === 'tower' ? 0 : Math.cos(a.face) * 0.6;
      this.proj.add({ x: a.x + fx, y: a.type === 'tower' ? 4.3 : hero ? 1.45 : 1.15, z: a.z + fz, team: a.team, owner: a, target: t, dmg, dtype: a.type === 'minion' && !a.siege ? 'magic' : 'phys', speed: a.type === 'tower' ? 20 : hero ? a.def.pspeed : 12, color: hero ? a.def.proj[a.team] : COL[a.team], size: a.type === 'tower' ? 0.38 : hero ? 0.17 : 0.15 });
    } else {
      this.damage(a, t, dmg); burst(t.x, 1.1, t.z, 0xffffff, 3, 2, 0.25, 0.7); if (a.type === 'minion') SND.hit(t.x);
    }
  }
  xpFor(team, x, amount, z) {
    const near = this.state.heroes.filter((h) => h.team === team && !h.dead && (z === undefined ? Math.abs(h.x - x) < 20 : Math.hypot(h.x - x, h.z - z) < 21));
    if (!near.length) return;
    near.forEach((h) => this.gainXp(h, amount / near.length));
  }
  gainXp(h, a) {
    if (h.level >= MAX_LV) return;
    h.xp += a;
    while (h.level < MAX_LV && h.xp >= xpNeed(h.level)) {
      h.xp -= xpNeed(h.level); h.level++; h.sp++; h.recalc();
      if (h === this.state.player) { this.game.hud.banner('레벨 ' + h.level + '! 스킬 포인트 +1', '#ffe27a'); SND.lvl(); }
      burst(h.x, 1, h.z, 0xffe27a, 14, 5, 0.7);
    }
  }
  giveGold(h, g) { h.gold += g; h.goldEarned += g; }
  /* 사망: 공통 상태 + 통계 훅, 보상/연출은 유닛 클래스의 onDeath */
  die(u, killer) {
    const G = this.state;
    u.dead = true; u.deadT = 0;
    // STATS (optional, read by aos/tools/bt-bench.js): minion kills by killer team and source; inert unless G.stats.mk is set
    if (u.type === 'minion' && killer && G.stats.mk) G.stats.mk[killer.team][killer.type === 'hero' ? (ST.statBasic ? 'atk' : 'skill') : killer.type === 'minion' || killer.type === 'tower' ? killer.type : 'other']++;
    u.onDeath(killer);
  }
  /* 보호 체인: t1 → t2 → t3 → 억제기 → 쌍둥이(둘 다) → 넥서스. fallen(한 번이라도 무너짐) 기준이라 억제기가 부활해도 뒤쪽 보호는 다시 걸리지 않는다 */
  refreshProtection() {
    const G = this.state;
    for (const t of [0, 1]) {
      const [twA, twB] = G.chains[t][1].slice(4, 6), nx = G.nexus[t];
      for (const [t1, t2, t3, ih] of G.chains[t]) { t1.protected = false; t2.protected = !t1.fallen; t3.protected = !t2.fallen; ih.protected = !t3.fallen; }   // 라인별 사슬
      twA.protected = twB.protected = !G.inhibs[t].some((ih) => ih.fallen); nx.protected = !(twA.fallen && twB.fallen);   // 쌍둥이 = 어느 라인이든 억제기가 한 번 무너지면, 넥서스 = 쌍둥이 둘
      for (const s of G.chain[t]) if (s.obj && s.obj.glowMat && !(s.type === 'inhib' && s.dead)) s.obj.glowMat.color.setHex(s.protected ? 0x777777 : COL[s.team]);
    }
  }
  endGame(winner) {
    const G = this.state;
    G.over = true; G.winner = winner;
    const pt = G.player ? G.player.team : BLUE;
    const win = winner === pt;
    setTimeout(() => {
      const p = G.player || G.heroes[0];
      $('endt').textContent = win ? '승리!' : '패배…'; $('endt').style.color = win ? '#ffe27a' : '#ff8a8a';
      $('endsub').textContent = `${TEAM_NAME[winner]} 팀이 상대 넥서스를 파괴했습니다.`;
      $('endstats').innerHTML = `<div><b>${p.kills} / ${p.deaths}</b>처치 / 사망</div><div><b>${p.cs}</b>미니언 처치</div><div><b>${p.level}</b>레벨</div><div><b>${fmtT(G.t)}</b>플레이 시간</div>`;
      $('end').classList.add('show'); if (win) SND.win(); else SND.lose();
    }, 1600);
  }
}
export const fmtT = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');

/* 호환 래퍼: 영웅 스킬/AI/아이템/툴이 함수형으로 부른다 (현재 게임의 Combat 으로 위임) */
const C = () => ref.game.combat;
export const faceTo = (u, dx, dz) => { u.faceT = Math.atan2(dx, dz); };
export const damage = (src, tgt, raw, opt) => C().damage(src, tgt, raw, opt);
export const doAttack = (a, t) => C().attack(a, t);
export const giveGold = (h, g) => C().giveGold(h, g);
export const refreshProtection = () => C().refreshProtection();
export const endGame = (winner) => C().endGame(winner);
