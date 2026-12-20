import { slimeOut } from '../heroes/harinKit.js';
import { G } from '../core/state.js';
import { allyMinionsNear, targetable } from '../world/Queries.js';
import { dist } from '../util/math.js';
import { gridOf } from '../world/MapGrid.js';
import { canLearn } from '../units/Hero.js';
import { ITEM } from '../items/items.js';
import { INV_MAX, buyItem, buyQuote, isJungler, sellItem } from '../items/Inventory.js';

export function botLastHit(h) {
  const dmgBase = h.ad * (h.adMul || 1), melee = h.def.melee, res = { kill: null, soon: null };
  let ks = 1e9, ss = 1e9;
  for (const u of G.units) {
    if (u.dead || u.team === h.team || u.type !== 'minion' || !targetable(u)) continue;
    const d = dist(h, u) - u.r * 0.6; if (d > h.range + 7) continue;
    const mult = 100 / (100 + Math.max(0, u.armor)), my = dmgBase * mult;
    let inc = 0; for (const p of G.projs) if (p.target === u && !p.line) inc += p.dmg * mult;
    let dps = 0; for (const a of G.units) if (!a.dead && a.team === h.team && a.type === 'minion' && a.tgt === u) dps += a.dmg * a.as * mult;
    const eta = 0.3 + (melee ? 0 : Math.max(0, d) / h.def.pspeed), pred = u.hp - inc - dps * eta;
    if (gridOf().towerThreat(u.x, u.z, h.team, 0) && allyMinionsNear(h.team, u, 9) < 2) continue;   // 포탑 밑 미니언은 아군 없이 건드리지 않음
    if (pred > 0 && pred <= my * 1.0) { if (d <= h.range) { const sc = pred - (u.siege ? 400 : u.ranged ? 80 : 0); if (sc < ks) { ks = sc; res.kill = u; } } else if (pred < ss) { ss = pred; res.soon = u; } }
    else if (pred > my && pred <= my * 2.3 && pred < ss) { ss = pred; res.soon = u; }
  }
  return res;
}
/* 교전 승산: 서로의 초당 피해로 '상대/나를 잡는 데 걸리는 시간'을 비교 (CC 있는 영웅은 보너스) */
export const heroDps = (a, vs) => a.ad * (a.adMul || 1) * a.as * 100 / (100 + Math.max(0, vs.armor));
export function engageOdds(h, foe) {
  const myD = heroDps(h, foe) * (h.def.melee ? 1.5 : 1.2) + 30, foeD = (heroDps(foe, h) * (foe.def.melee ? 1 : 1.1) + 20) * (1 - slimeOut(foe.sl));   // 점액 중첩: 적이 주는 피해 감소
  return (h.hp + h.shield) / foeD / (foe.hp / myD);     // >1 이면 내가 유리
}
/* 이동 입력: 목표 (tx,tz) 로 걷는다. 정적 지형(정글 나무/바위, 경계)은 bot.nav(Navigator: 격자 A*)가 웨이포인트로 비껴 가고,
   여기서는 단거리 조향만 한다: 막고 있는 유닛(포탑/미니언/영웅)을 비껴 가고 위협 지도에서 목적지·현 위치보다 더 위험한 길목은 돌아간다(교전 중 제외).
   막혀서 멈추면 한동안 한쪽으로 우회한다 */
export function botMove(h, rx, rz, stop = 0.5) {
  const bot = h.bot, rd = Math.hypot(rx - h.x, rz - h.z);
  if (rd < stop) { h.in.mx = h.in.mz = 0; return; }
  const hb = bot && bot.goal !== 'trade' && bot.goal !== 'fight' ? bot : null;
  let wx = rx, wz = rz; if (bot && bot.nav) { const w = bot.nav.next(h, rx, rz, !hb); wx = w[0]; wz = w[1]; }
  const dx = wx - h.x, dz = wz - h.z, d = Math.hypot(dx, dz) || 1e-6, fin = wx === rx && wz === rz;
  const m = fin ? Math.min(1, d / 1.5) : 1; let ux = dx / d, uz = dz / d;
  const L = 2.6, obs = [], detour = bot && bot.detourT > G.t ? bot.detourSign : 0, map = gridOf();
  for (const o of G.units) {
    if (o === h || o.dead || o.dash) continue;
    const ox = o.x - h.x, oz = o.z - h.z; if (ox * ux + oz * uz < -0.3 || ox * ox + oz * oz > (L + o.r + 1.5) * (L + o.r + 1.5)) continue;
    if (Math.hypot(o.x - rx, o.z - rz) < o.r + stop + 0.9) continue;   // 목적지(공격 대상 등) 자체는 피하지 않음
    obs.push(o);
  }
  const hs = hb ? Math.max(40, h.hp + h.shield) : 0, tHere = hb ? map.threat(h.team, h.x, h.z) : 0, tDst = hb ? map.threat(h.team, rx, rz) : 0;
  if (obs.length || hb || detour) {
    const prev = h._sa || 0; let best = -9, ba = 0;
    for (let k = -6; k <= 6; k++) {
      const a = k * 0.42, c = Math.cos(a), s = Math.sin(a), vx = ux * c - uz * s, vz = ux * s + uz * c; let pen = 0;
      for (const o of obs) {
        const px = o.x - h.x, pz = o.z - h.z, t = px * vx + pz * vz; if (t < -o.r) continue;
        const perp = Math.abs(px * vz - pz * vx), cl = o.r + h.r + (o.structure ? 0.55 : o.type === 'hero' ? 0.35 : 0.2);
        if (perp < cl && t < L + o.r) pen += (1 - perp / cl) * (1 - Math.max(0, t) / (L + o.r)) * (o.structure ? 3.5 : 1.2);
      }
      if (hb) { const q = map.threat(h.team, h.x + vx * L, h.z + vz * L) - Math.max(tHere, tDst); if (q > 0) pen += Math.min(1.5, q * 3 / hs); }
      const sc = c - pen + (obs.length && k !== 0 && Math.sign(k) === Math.sign(prev) ? 0.3 : 0) - Math.abs(a) * 0.05 + (detour && Math.sign(k) === detour ? 0.5 : 0);
      if (sc > best) { best = sc; ba = a; }
    }
    h._sa = ba; const c = Math.cos(ba), s = Math.sin(ba), nx = ux * c - uz * s, nz = ux * s + uz * c; ux = nx; uz = nz;
  } else h._sa = 0;
  h.in.mx = ux * m; h.in.mz = uz * m;
}
export function botPickSkill(h) {
  if (canLearn(h, 3)) return 3;
  let best = -1, bs = 1e9;
  h.def.lw.forEach((w, i) => { if (w > 0 && canLearn(h, i)) { const sc = h.rank[i] / w; if (sc < bs) { bs = sc; best = i; } } });
  return best;
}
/** 봇 쇼핑: h.def.build(아이템 id 순서)를 차례로 구매. 목표가 비싸면 재료(구성품)를 먼저 사고, 인벤토리가 가득 차면 가치가 가장 낮은 아이템을 판다 */
export function botPlan(h) {
  const b = h.bot, path = isJungler(h) ? h.def.jungleItems : h.def.build;   // 정글러: 정글 시작템부터
  let id;
  for (let g = 0; g < 40; g++) {
    id = b.queue.length ? b.queue[0] : path[b.buyIdx];
    if (id === undefined) return null;
    const have = h.inv.includes(id) || (ITEM[id].jline && h.inv.some((x) => ITEM[x].jline)) ||   // 정글 업그레이드 라인은 자동 진화하므로 한 단계라도 가지면 보유로 본다
       (ITEM[id].tier === 'boots2' && h.inv.some((x) => ITEM[x].tier === 'boots2'));
    if (!have) break;
    if (b.queue.length) b.queue.shift(); else b.buyIdx++;
  }
  const q = buyQuote(h, id);
  if (q.price <= h.gold) return { id, adv: true };
  const pool = h.inv.slice(), missing = [];
  for (const c of ITEM[id].from) { const i = pool.indexOf(c); if (i >= 0) pool.splice(i, 1); else missing.push(c); }
  missing.sort((x, y) => ITEM[y].cost - ITEM[x].cost);
  for (const c of missing) { const cq = buyQuote(h, c); if (h.inv.length < INV_MAX - 1 && cq.price >= 100 && cq.price <= h.gold) return { id: c, adv: false }; }
  return null;
}
export function botBuy(h) {
  const b = h.bot; if (!b || !b.policy.shop) return;   // 상점을 쓰지 않는 정책(결투): 주어진 아이템만
  // 자주 죽으면(킬보다 데스가 2 이상 많음) 방어 아이템을 우선 끼워 넣는다 (최대 2회)
  if (h.deaths > h.kills + 1 && b.adaptN < 2 && G.t > 200) { b.queue.unshift(['hide', 'heart'][b.adaptN]); b.adaptN++; }
  for (let guard = 0; guard < 8; guard++) {
    const plan = botPlan(h); if (!plan) return;
    let q = buyQuote(h, plan.id);
    if (q.price > h.gold) return;
    if (q.slotsAfter > INV_MAX) {   // 가득 참 → 소모되지 않는 아이템 중 가장 싼 것을 판매
      let bi = -1; h.inv.forEach((x, i) => { if (!q.consumes.includes(x) && (bi < 0 || ITEM[x].cost < ITEM[h.inv[bi]].cost)) bi = i; });
      if (bi < 0) return;
      sellItem(h, bi); q = buyQuote(h, plan.id); if (!q.ok) return;
    }
    if (!buyItem(h, plan.id)) return;
    if (plan.adv) { if (b.queue.length) b.queue.shift(); else b.buyIdx++; }
  }
}
