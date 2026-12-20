import { G } from '../core/state.js';
import { dist } from '../util/math.js';
import { castSpell } from '../spells/Spell.js';
import { FLASH_DIST, igniteTotal, smiteDmg, SMITE_RANGE } from '../spells/defs.js';
import { heroDps } from './BotActions.js';

/* ======================================================================
   봇의 소환사 스펠 사용 (규칙 기반). BotController 가 매 틱 botSpells(s) 한 줄로 부른다 (0.15초마다만 판단).
   점멸: 위험 + 체력 낮음 → 적 반대/기지 쪽으로 / 거의 죽은 적을 따라잡기 · 점화: 점화+딜로 처치 가능 · 회복/방어막: 체력 낮고 교전 중
   탈진: 근접 적 영웅이 붙었고 내가 위험 · 유체화: 후퇴 / 추격 · 정화: CC 걸림 + 교전 중 · 강타: 몬스터 체력 <= 강타 피해
   ====================================================================== */
export function botSpells(s) {
  const h = s.h; if (h.dead || G.t < (h.spT || 0)) return; h.spT = G.t + 0.15;
  const ready = h.spells.filter((x) => x.cd <= 0); if (!ready.length) return;
  const has = (id) => ready.some((x) => x.id === id), use = (id, dx, dz) => { const i = h.spells.findIndex((x) => x.id === id); return castSpell(h, i, dx ?? null, dz ?? null); };
  const foe = s.foe, fd = s.fd, hpP = h.hp / h.maxhp, hurt = G.t - h.lastDmgT < 2.5, danger = hurt && foe && fd < 9, fleeing = s.bot.goal === 'retreat' || s.bot.goal === 'recall';
  if (has('smite')) {   // 몬스터가 강타로 죽는 순간 (보스/버프 우선: 가장 큰 것)
    let best = null; for (const u of G.units) if (u.type === 'monster' && !u.dead && dist(h, u) - u.r * 0.5 < SMITE_RANGE - 0.3 && u.hp <= smiteDmg(h, u) && (!best || u.hp > best.hp)) best = u;
    if (best && use('smite')) return;
  }
  if (has('cleanse') && (h.stunT > 0.4 || h.rootT > 0.6 || h.silT > 0.8) && foe && fd < 11 && use('cleanse')) return;
  if (has('ignite') && foe && fd < 5.5 && !foe.dead && foe.hp + foe.shield <= igniteTotal(h) + heroDps(h, foe) * 2 && use('ignite')) return;
  if (has('heal')) {
    let low = hpP < 0.4 && danger; for (const a of G.heroes) if (a !== h && a.team === h.team && !a.dead && dist(a, h) < 5.5 && a.hp / a.maxhp < 0.3 && G.t - a.lastDmgT < 2.5) low = true;
    if (low && use('heal')) return;
  }
  if (has('barrier') && (hpP < 0.35 && (danger || hurt)) && use('barrier')) return;
  if (has('exhaust') && foe && fd < 5 && (hpP < 0.55 || foe.hp / foe.maxhp > 0.7 && foe.ad > h.ad) && danger && use('exhaust')) return;
  if (has('ghost') && foe && ((fleeing && hpP < 0.5 && fd < 11) || (s.bot.goal === 'fight' && foe.hp / foe.maxhp < 0.3 && fd > h.range + 2 && fd < 12)) && use('ghost')) return;
  if (has('flash') && foe) {
    const dx = foe.x - h.x, dz = foe.z - h.z, d = Math.hypot(dx, dz) || 1;
    if (hpP < 0.25 && fd < 5 && danger && (fleeing || hpP < 0.18)) { const hm = s.map.home(h.team), hx = hm.x - h.x, hz = hm.z - h.z, hl = Math.hypot(hx, hz) || 1; if (use('flash', hx / hl * 0.6 - dx / d * 0.4, hz / hl * 0.6 - dz / d * 0.4)) return; }   // 도주: 기지 쪽 + 적 반대
    if (foe.hp / foe.maxhp < 0.2 && s.bot.goal === 'fight' && fd > h.range + 1.2 && fd - FLASH_DIST < h.range * 0.8 && hpP > 0.4 && use('flash', dx, dz)) return;   // 마무리 추격
  }
}
