import { G, ST } from '../core/state.js';
import { burst, floater } from '../render/Fx.js';
import { SL_OUT } from '../heroes/harinKit.js';
import { applySlow, clearStatus } from '../units/StatusEffects.js';
import { cancelRecall } from '../heroes/Skills.js';
import { MAX_LV, recalc, xpNeed } from '../units/Hero.js';
import { banner } from '../ui/Hud.js';
import { SND } from '../util/audio.js';
import { BLUE, COL, INHIB_RESPAWN, RED, TEAM_NAME } from '../util/constants.js';
import { $ } from '../util/dom.js';
import { gainShield, itemHit, itemKill, itemPre } from '../items/ItemFx.js';
import { BUFF_T } from '../units/Monster.js';

/* ------------------------------ 전투 ------------------------------ */
export function popText(src, tgt, amount, type) {
  const involved = (src && src.type === 'hero') || tgt.type === 'hero';
  if (!involved) return;
  const toPlayer = tgt === G.player;
  floater(tgt.x, tgt.h + 0.3, tgt.z, String(Math.round(amount)), type === 'magic' ? '#b58cff' : type === 'true' ? '#ffffff' : toPlayer ? '#ff6b5e' : tgt.type === 'hero' ? '#ffe27a' : '#ffffff', tgt.type === 'hero');
}
export function damage(src, tgt, raw, opt = {}) {
  if (tgt.dead || tgt.protected) return 0;
  if (src && src.bfPow > G.t) raw *= 1.1;   // 정글 버프(화염 골렘/나무정령): 주는 피해 +10%
  if (src && src.sl > 0) raw *= 1 - SL_OUT * src.sl;   // 점액 중첩: 주는 피해 감소(단일 배율)
  if (tgt.type === 'hero' && src && src.type !== 'hero') tgt.lastMinHitT = G.t;   // 미니언·포탑에게 맞은 시각 (봇의 대응 판단용)
  if (ST.statBasic && src && src.onHit && !opt.thorn) raw += src.onHit;   // ITEM-HOOK: 평타 추가 피해
  raw = itemPre(src, tgt, raw, opt);   // ITEM-HOOK: 받는 피해 감소 / 방어력 감소 보정
  const type = opt.pure ? 'true' : opt.type || 'phys';   // 피해 유형: phys(방어력) / magic(마법저항력) / true(무시)
  let d = type === 'true' ? raw : type === 'magic' ? raw * 100 / (100 + Math.max(0, tgt.mr * (src && src.magicPen ? 1 - src.magicPen : 1)))
    : raw * 100 / (100 + Math.max(0, tgt.armor * (src && src.armorPen ? 1 - src.armorPen : 1)));   // ITEM-HOOK: 방어 관통 / 마법 관통
  if (tgt.drT > 0) d *= 1 - tgt.dr;
  if (tgt.shield > 0) { const a = Math.min(tgt.shield, d); tgt.shield -= a; d -= a; if (d <= 0.001) { if (a > 1 && (src && src.type === 'hero' || tgt.type === 'hero')) floater(tgt.x, tgt.h + 0.3, tgt.z, '방어', '#c9e8ff', false); return 0; } }   // 보호막이 전부 막은 피해는 피해로 취급하지 않음
  tgt.hp -= d; tgt.lastDmgT = G.t; if (src) src.lastDealT = G.t;
  // ITEM-HOOK: 흡혈(평타 생명력 흡수 + 모든 피해 흡혈) / 슬로우 / 반사 / 저체력 보호막
  if (src && src.type === 'hero' && d > 0 && !opt.thorn && (src.ls || src.omni)) { const lsx = src.hp < src.maxhp * 0.5 && src.lsDbl ? 2 : 1; src.hp = Math.min(src.maxhp, src.hp + d * ((ST.statBasic ? src.ls * lsx : 0) + src.omni) * (tgt.type === 'hero' || tgt.structure ? 1 : 0.33)); }
  if (ST.statBasic && src && src.onHitSlow && tgt.hp > 0) applySlow(tgt, src.onHitSlow, 1.2, src);
  if (tgt.thorns && src && !src.structure && !src.dead && d > 0 && !opt.thorn) damage(tgt, src, d * tgt.thorns, { pure: true, thorn: true });
  if (tgt.lowShield && tgt.hp > 0 && tgt.hp < tgt.maxhp * 0.3 && G.t >= (tgt.lowShieldCd || 0)) { tgt.lowShieldCd = G.t + 60; gainShield(tgt, 200 + 0.12 * tgt.maxhp, 3); }
  if (tgt.type === 'hero') { cancelRecall(tgt); if (src && src.type === 'hero') { tgt.lastHeroHitT = G.t; } if (src && tgt.def.passive.onHurt) tgt.def.passive.onHurt(tgt, src, d); }
  if (src && src.type === 'hero' && tgt.type === 'hero') { src.towerAggro = G.t + 3.2; src.drawT = G.t + 2.2; src.drawTeam = tgt.team; }   // 영웅을 때리면 피해자 팀 미니언이 그 영웅을 노린다(어그로)
  if (src && src.type === 'hero' && tgt.type !== 'hero') tgt.lastHeroHitBy = src;
  if (src && src.type === 'hero' && tgt.type === 'hero') tgt.lastHeroAtk = src;
  if (d > 0 && !opt.quiet) popText(src, tgt, d, type);
  if (d > 0) itemHit(src, tgt, d, opt);   // ITEM-HOOK: 적중 시 고유 효과
  if (tgt.hp <= 0) { tgt.hp = 0; die(tgt, src); }
  return d;
}
export function xpFor(team, x, amount, z) {
  const near = G.heroes.filter((h) => h.team === team && !h.dead && (z === undefined ? Math.abs(h.x - x) < 20 : Math.hypot(h.x - x, h.z - z) < 21));
  if (!near.length) return;
  near.forEach((h) => gainXp(h, amount / near.length));
}
export function gainXp(h, a) {
  if (h.level >= MAX_LV) return;
  h.xp += a;
  while (h.level < MAX_LV && h.xp >= xpNeed(h.level)) {
    h.xp -= xpNeed(h.level); h.level++; h.sp++; recalc(h);
    if (h === G.player) { banner('레벨 ' + h.level + '! 스킬 포인트 +1', '#ffe27a'); SND.lvl(); }
    burst(h.x, 1, h.z, 0xffe27a, 14, 5, 0.7);
  }
}
export function giveGold(h, g) { h.gold += g; h.goldEarned += g; }
export function die(u, killer) {
  u.dead = true; u.deadT = 0;
  // STATS (optional, read by aos/tools/bt-bench.js): minion kills by killer team and source; inert unless G.stats.mk is set
  if (u.type === 'minion' && killer && G.stats.mk) G.stats.mk[killer.team][killer.type === 'hero' ? (ST.statBasic ? 'atk' : 'skill') : killer.type === 'minion' || killer.type === 'tower' ? killer.type : 'other']++;
  const kh = killer && killer.type === 'hero' ? killer : (u.lastHeroHitBy && G.t - u.lastDmgT < 4 ? u.lastHeroHitBy : null);
  if (u.type === 'minion') {
    if (kh && kh.fxN) itemKill(kh);
    if (kh) { giveGold(kh, u.gold); kh.cs++; floater(u.x, u.h + 0.8, u.z, '+' + u.gold, '#ffd24a', false); }
    xpFor(1 - u.team, u.x, u.xp);
    burst(u.x, 1, u.z, COL[u.team], 6, 3, 0.5);
  } else if (u.type === 'monster') {
    const kh = killer && killer.type === 'hero' ? killer : (u.lastHeroHitBy && G.t - u.lastDmgT < 6 ? u.lastHeroHitBy : null), c = u.camp;
    if (G.stats.jg) G.stats.jg[kh ? kh.team : 2] += u.gold;
    if (kh) {
      giveGold(kh, u.gold); floater(u.x, u.h + 0.8, u.z, '+' + u.gold, '#ffd24a', false); xpFor(kh.team, u.x, u.xp, u.z); if (kh.fxN) itemKill(kh);
      if (u.boss) G.heroes.filter((h) => h.team === kh.team).forEach((h) => giveGold(h, 100));
    }
    burst(u.x, 1, u.z, 0x9be06a, 8, 3, 0.5);
    if (c.members.every((m) => m.dead)) {
      c.alive = false; c.respawnAt = G.t + c.respawn;
      if (kh && c.buff) {
        const who = c.buff === 'team' ? G.heroes.filter((h) => h.team === kh.team) : [kh];
        for (const h of who) { if (c.buff !== 'power') h.bfMana = G.t + BUFF_T; if (c.buff !== 'mana') h.bfPow = G.t + BUFF_T; }
        if (G.player && who.includes(G.player)) banner(c.buff === 'mana' ? '마나 버프 획득! (마나 재생 ↑)' : c.buff === 'power' ? '화염 버프 획득! (피해 +10%)' : '나무정령 처치! 팀 버프 + 골드', '#ffe27a');
      }
    }
  } else if (u.type === 'hero') {
    u.deaths++; u.respawn = 8 + u.level * 2.6; cancelRecall(u); u.dash = null; u.cast = null; u.aw = null; u.rec = null; u.pose = null; clearStatus(u);
    const k2 = u.lastHeroAtk && G.t - u.lastHeroHitT < 6 ? u.lastHeroAtk : (killer && killer.type === 'hero' ? killer : null);
    if (k2) { k2.kills++; giveGold(k2, 300 + 20 * u.level); xpFor(k2.team, u.x, 100 + 30 * u.level); }
    else { xpFor(1 - u.team, u.x, 60); }
    const kn = k2 ? k2.name : (killer ? (killer.type === 'minion' ? '미니언' : killer.type === 'monster' ? '정글 몬스터' : '타워') : '?');
    banner(`${TEAM_NAME[1 - u.team]} ${kn} → ${TEAM_NAME[u.team]} ${u.name}`, k2 && k2.team === BLUE ? '#7cc4ff' : '#ff8a8a');
    SND.kill(u.x); burst(u.x, 1, u.z, 0xffffff, 18, 6, 0.8);
    G.shake = Math.max(G.shake, 0.25);
  } else if (u.structure) {
    burst(u.x, 3, u.z, COL[u.team], 40, 9, 1.2, 1.6); burst(u.x, 3, u.z, 0xffffff, 20, 6, 1, 1.2);
    SND.boom(u.x); G.shake = 0.7; u.fallen = true;
    if (u.type === 'tower' || u.type === 'inhib') {
      banner(`${TEAM_NAME[u.team]} ${u.type === 'inhib' ? '억제기' : '타워'} 파괴!`, u.team === RED ? '#7cc4ff' : '#ff8a8a');
      G.heroes.filter((h) => h.team !== u.team).forEach((h) => giveGold(h, u.type === 'inhib' ? 150 : 150 + 25 * (u.tier || 1)));
      if (u.type === 'inhib') { u.respawnAt = G.t + INHIB_RESPAWN; u.obj.crystal.visible = false; u.obj.glowMat.color.setHex(0x555555); if (G.player && G.player.team !== u.team) banner('억제기 파괴! 슈퍼 미니언이 합류합니다', '#ffe27a'); }
      refreshProtection();
    } else { endGame(1 - u.team); }
    if (u.obj && u.type !== 'inhib') u.obj.visible = false;
  }
}
/* 보호 체인: t1 → t2 → t3 → 억제기 → 쌍둥이(둘 다) → 넥서스. fallen(한 번이라도 무너짐) 기준이라 억제기가 부활해도 뒤쪽 보호는 다시 걸리지 않는다 */
export function refreshProtection() {
  for (const t of [BLUE, RED]) {
    const [t1, t2, t3] = G.towers[t], ih = G.inhib[t], [twA, twB] = [G.towers[t][3], G.towers[t][4]], nx = G.nexus[t];
    t1.protected = false; t2.protected = !t1.fallen; t3.protected = !t2.fallen; ih.protected = !t3.fallen; twA.protected = twB.protected = !ih.fallen; nx.protected = !(twA.fallen && twB.fallen);
    for (const s of G.chain[t]) if (s.obj && s.obj.glowMat && !(s.type === 'inhib' && s.dead)) s.obj.glowMat.color.setHex(s.protected ? 0x777777 : COL[s.team]);
  }
}
export function endGame(winner) {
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
export const fmtT = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');

export function faceTo(u, dx, dz) { u.faceT = Math.atan2(dx, dz); }
