import * as THREE from 'three';
import { $ } from '../util/dom.js';
import { BLUE, CSS, FOUNTAIN_R, HALF_W, MAP_R, RED, RIVER_HALF, baseX, worldToView } from '../util/constants.js';
import { LANES } from '../world/Lane.js';
import { G } from '../core/state.js';
import { UI, camera } from './Renderer.js';
import { skS, validLock } from '../units/Hero.js';
import { clamp } from '../util/math.js';
import { SL_MAX, isSilenced } from '../heroes/harinKit.js';
import { isRooted, slowSum } from '../units/StatusEffects.js';
import { FX } from './Fx.js';

export const mini = $('mini'), mctx = mini.getContext('2d');
/* 미니맵: 화면과 같은 45° 회전(블루 기지 좌하 → 레드 기지 우상). 정사각형 캔버스에 마름모 플레이 영역이 꽉 찬다 */
/** 미니맵 영웅 점 테두리: 나 = 흰색, 아군 = 밝은 하늘색 얇은 링, 적 = 검정 (정글 캠프 점과 구분) */
const heroRing = (h) => (h === G.player ? '#fff' : h.team === (G.player || G.heroes[0]).team ? 'rgba(210,235,255,.9)' : 'rgba(0,0,0,.75)');
export function drawMini() {
  const W = mini.width, H = mini.height; mctx.clearRect(0, 0, W, H);
  const k = (W / 2 - 5) / (MAP_R * Math.SQRT1_2), M = (x, z) => { const [vx, vy] = worldToView(x, z); return [W / 2 + vx * k, H / 2 + vy * k]; };
  if (G.arena) {   // 아레나: 빈 원형 경기장 + 영웅만
    const ka = (W / 2 - 6) / G.arena.R; mctx.fillStyle = 'rgba(20,30,52,.92)'; mctx.fillRect(0, 0, W, H);
    mctx.strokeStyle = 'rgba(140,190,255,.6)'; mctx.lineWidth = 2; mctx.beginPath(); mctx.arc(W / 2, H / 2, G.arena.R * ka, 0, 7); mctx.stroke();
    for (const h of G.heroes) { if (h.dead) continue; const [vx, vy] = worldToView(h.x, h.z); mctx.fillStyle = CSS[h.team]; mctx.beginPath(); mctx.arc(W / 2 + vx * ka, H / 2 + vy * ka, h === G.player ? 9 : 7.5, 0, 7); mctx.fill(); mctx.lineWidth = 3; mctx.strokeStyle = heroRing(h); mctx.stroke(); }
    return;
  }
  mctx.fillStyle = 'rgba(40,78,38,.92)'; mctx.fillRect(0, 0, W, H);
  mctx.strokeStyle = 'rgba(255,255,255,.25)'; mctx.lineWidth = 2; mctx.strokeRect(1, 1, W - 2, H - 2);
  // 강 (x≈0 세로 띠) → 라인 3개 (폴리라인)
  mctx.fillStyle = 'rgba(60,130,215,.85)'; mctx.beginPath(); [[-RIVER_HALF, -74], [RIVER_HALF, -74], [RIVER_HALF, 74], [-RIVER_HALF, 74]].forEach(([x, z], i) => { const [px, py] = M(x, z); if (i) mctx.lineTo(px, py); else mctx.moveTo(px, py); }); mctx.closePath(); mctx.fill();
  mctx.lineCap = 'round'; mctx.lineJoin = 'round'; mctx.strokeStyle = 'rgba(214,200,150,.8)'; mctx.lineWidth = HALF_W * 2 * k * 0.7;
  for (const L of LANES) { mctx.beginPath(); L.path.forEach((p, i) => { const [px, py] = M(p.x, p.z); if (i) mctx.lineTo(px, py); else mctx.moveTo(px, py); }); mctx.stroke(); }
  for (const t of [BLUE, RED]) { const [px, py] = M(baseX(t) + (t === BLUE ? 2 : -2), 0); mctx.fillStyle = t === BLUE ? 'rgba(53,167,255,.35)' : 'rgba(255,75,75,.35)'; mctx.beginPath(); mctx.arc(px, py, FOUNTAIN_R * k, 0, 7); mctx.fill(); }
  for (const c of G.camps || []) {   // 정글 캠프: 살아 있음 = 색 채움, 처치됨 = 속 빈 회색 (곧 부활하면 점선 링)
    const [px, py] = M(c.x, c.z), r = c.kind === 'boss' ? 8 : c.buff ? 6 : 5;
    if (c.alive) { mctx.fillStyle = c.ic; mctx.beginPath(); mctx.arc(px, py, r, 0, 7); mctx.fill(); mctx.lineWidth = 1.5; mctx.strokeStyle = 'rgba(0,0,0,.6)'; mctx.stroke(); }
    else { mctx.lineWidth = 2; mctx.strokeStyle = G.t > c.respawnAt - 10 ? 'rgba(255,226,122,.9)' : 'rgba(200,200,200,.45)'; mctx.beginPath(); mctx.arc(px, py, r, 0, 7); mctx.stroke(); }
  }
  for (const u of G.units) {
    if (u.structure) {
      const [px, py] = M(u.x, u.z), s = u.type === 'nexus' ? 13 : u.type === 'inhib' ? 9 : 8; mctx.fillStyle = CSS[u.team]; mctx.strokeStyle = u.protected ? 'rgba(255,255,255,.7)' : 'rgba(0,0,0,.7)'; mctx.lineWidth = 2;
      if (u.type === 'inhib') { mctx.beginPath(); mctx.moveTo(px, py - s / 2 - 1); mctx.lineTo(px + s / 2 + 1, py); mctx.lineTo(px, py + s / 2 + 1); mctx.lineTo(px - s / 2 - 1, py); mctx.closePath(); if (u.dead) { mctx.strokeStyle = CSS[u.team]; mctx.stroke(); } else { mctx.fill(); mctx.stroke(); } }
      else if (!u.dead) { mctx.fillRect(px - s / 2, py - s / 2, s, s); mctx.strokeRect(px - s / 2, py - s / 2, s, s); }
    } else if (u.type === 'minion' && !u.dead) { const [px, py] = M(u.x, u.z); mctx.fillStyle = CSS[u.team]; mctx.beginPath(); mctx.arc(px, py, 2.6, 0, 7); mctx.fill(); }
  }
  if (G.player) { const [px, py] = M(G.cam.x, G.cam.z), w = 26 * k, hh = 13 * k; mctx.strokeStyle = 'rgba(255,255,255,.5)'; mctx.lineWidth = 1; mctx.strokeRect(px - w / 2, py - hh / 2, w, hh); }
  for (const h of G.heroes) { if (h.dead) continue; const [px, py] = M(h.x, h.z); mctx.fillStyle = CSS[h.team]; mctx.beginPath(); mctx.arc(px, py, h === G.player ? 9 : 7.5, 0, 7); mctx.fill(); mctx.lineWidth = 3; mctx.strokeStyle = heroRing(h); mctx.stroke(); }
}
export const _p = new THREE.Vector3();
export function proj(x, y, z) { _p.set(x, y, z).project(camera); return _p.z > 1 ? null : { x: UI.vx + (_p.x * 0.5 + 0.5) * UI.vw, y: UI.vy + (-_p.y * 0.5 + 0.5) * UI.vh }; }
export function drawLockRing(c, sc) {
  const h = G.player, t = h && !h.dead ? validLock(h) : null; if (!t) return;
  const p = proj(t.x, 0.06, t.z), px = proj(t.x + t.r + 0.5, 0.06, t.z), pz = proj(t.x, 0.06, t.z + t.r + 0.5); if (!p || !px || !pz) return;
  c.save(); c.strokeStyle = 'rgba(255,90,90,.9)'; c.lineWidth = 2 * sc; c.setLineDash([6 * sc, 4 * sc]); c.lineDashOffset = -G.t * 20;
  c.beginPath(); c.ellipse(p.x, p.y, Math.abs(px.x - p.x) || 6, Math.abs(pz.y - p.y) || 4, 0, 0, 7); c.stroke(); c.restore();
}
// 플레이어 본인의 시전 시간 바 (화면 하단 중앙, 롤 스타일)
export function drawCastBar(c, sc) {
  const h = G.player; if (!h || h.dead) return;
  const cs = h.cast && h.cast.dur >= 0.15 ? h.cast : null, rc = !cs && h.recall ? { t: h.recall.t, dur: 4 } : null; if (!cs && !rc) return;
  const S = cs ? skS(h, cs.i) : { ic: '🏠', name: '귀환' }, ca = cs || rc, pr = clamp(ca.t / ca.dur, 0, 1);
  const w = 190 * sc, bh = 11 * sc, cx = UI.vx + UI.vw / 2, x = cx - w / 2, y = UI.vy + UI.vh - 74 * sc;
  c.save(); c.textBaseline = 'middle';
  c.fillStyle = 'rgba(8,12,22,.78)'; c.fillRect(x - 3, y - 3, w + 6, bh + 6);
  c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(x, y, w, bh);
  const g = c.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, '#ffb43a'); g.addColorStop(1, '#ffe27a'); c.fillStyle = g; c.fillRect(x, y, w * pr, bh);
  c.strokeStyle = 'rgba(255,226,122,.9)'; c.lineWidth = 1; c.strokeRect(x - 3.5, y - 3.5, w + 7, bh + 7);
  c.fillStyle = '#fff'; c.font = `bold ${11 * sc}px sans-serif`; c.textAlign = 'center'; c.strokeStyle = '#000'; c.lineWidth = 3;
  const label = `${S.ic} ${S.name}`; c.strokeText(label, cx, y - 11 * sc); c.fillText(label, cx, y - 11 * sc);
  c.textAlign = 'right'; c.font = `bold ${10 * sc}px sans-serif`; const tm = Math.max(0, ca.dur - ca.t).toFixed(1); c.strokeText(tm, x + w - 3, y + bh / 2); c.fillText(tm, x + w - 3, y + bh / 2);
  c.restore();
}
/* 체력 잔상(렌더 전용 상태): 실제 체력은 즉시, 잔상은 0.4초 머문 뒤 ~0.6초에 걸쳐 따라 내려온다. 회복은 즉시 */
export function ghostStep(r, f, dt) {
  if (r.f === undefined || f >= r.g) { r.g = f; r.hold = 0.4; }
  else { if (f < r.f - 1e-4) r.hold = 0.4; if ((r.hold -= dt) <= 0) r.g += (f - r.g) * (1 - Math.exp(-dt * 5)); if (r.g - f < 0.002) r.g = f; }
  r.f = f; return r.g;
}
const GH = new WeakMap();
export function drawUI(dt = 0.016) {
  const c = UI.ctx; c.setTransform(UI.dpr, 0, 0, UI.dpr, 0, 0); c.clearRect(0, 0, UI.w, UI.h);
  const sc = clamp(UI.h / 420, 0.8, 1.6);
  for (const u of G.units) {
    if (u.dead || (u.type === 'hero' && false)) continue;
    if (Math.hypot(u.x - G.cam.x, u.z - G.cam.z) > 38) continue;
    if (u.type === 'monster' && u.hp >= u.maxhp - 1 && !u.boss) continue;   // 정글 몬스터는 맞은 뒤에만 체력바 (보스는 항상)
    const p = proj(u.x, u.h + 0.35 + (u.airY || 0), u.z); if (!p) continue;
    const w = (u.type === 'hero' ? 74 : u.structure ? 82 : u.boss ? 80 : u.type === 'monster' ? 44 : 38) * sc, hh = (u.type === 'hero' ? 9 : u.structure ? 10 : 5) * sc;
    const x = p.x - w / 2, y = p.y - hh;
    c.fillStyle = 'rgba(0,0,0,.65)'; c.fillRect(x - 1, y - 1, w + 2, hh + 2);
    let gr = GH.get(u); if (!gr) GH.set(u, gr = {});
    const hf = clamp(u.hp / u.maxhp, 0, 1), gf = ghostStep(gr, hf, dt);
    if (gf > hf) { c.fillStyle = '#ffd9a0'; c.fillRect(x + w * hf, y, w * (gf - hf), hh); }
    c.fillStyle = u.protected ? '#888' : (u === G.player ? '#4de07a' : CSS[u.team]); c.fillRect(x, y, w * hf, hh);
    if (u.shield > 0) { c.fillStyle = '#7fd8ff'; c.fillRect(x + w * hf, y, w * Math.min(1 - hf, u.shield / u.maxhp), hh); }
    if (u.type === 'hero' && w * 250 / u.maxhp >= 3) { c.fillStyle = 'rgba(0,0,0,.55)'; for (let k = 250; k < u.maxhp; k += 250) c.fillRect(x + w * k / u.maxhp, y, 1, hh); }   // 체력 250마다 눈금
    if (u.maxmp > 0) { const mh = hh * 0.4, my = y + hh + 1; c.fillStyle = 'rgba(0,0,0,.65)'; c.fillRect(x - 1, my, w + 2, mh + 1); c.fillStyle = '#3d86ff'; c.fillRect(x, my, w * clamp(u.mp / u.maxmp, 0, 1), mh); }
    if (u.type === 'hero') {
      c.fillStyle = 'rgba(0,0,0,.8)'; c.beginPath(); c.arc(x - 9 * sc, y + hh / 2, 9 * sc, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.font = `bold ${11 * sc}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(u.level, x - 9 * sc, y + hh / 2 + 1);
      c.font = `bold ${11 * sc}px sans-serif`; c.fillStyle = CSS[u.team]; c.fillText(u.name, p.x, y - 8 * sc);
      if (u.sl > 0) {   // 하린: 점액 중첩 n/5
        const t = '🟢' + u.sl + '/' + SL_MAX + (u.sl >= SL_MAX ? ' 이동기 봉인' : '');
        c.font = `bold ${10 * sc}px sans-serif`; c.strokeStyle = '#000'; c.lineWidth = 3; c.strokeText(t, p.x, y - 21 * sc); c.fillStyle = u.sl >= SL_MAX ? '#6fe8b0' : '#c8f8e0'; c.fillText(t, p.x, y - 21 * sc);
      }
      const ic = []; if (u.bfMana > G.t) ic.push('💧'); if (u.bfPow > G.t) ic.push('🔥'); if (u.stunT > 0) ic.push(u.airDur > 0 ? '⬆' : '💫'); if (isRooted(u)) ic.push('⛓'); if (isSilenced(u)) ic.push('🤐'); if (u.sl > 0) ic.push('🟢' + u.sl); if (slowSum(u) > 0) ic.push('❄'); if (u.shield > 0) ic.push('🛡'); if (u.drT > 0) ic.push('🔰');  if (u.asbT > 0) ic.push('⏩'); if (u.msb.length) ic.push('👟');
      c.font = `${12 * sc}px sans-serif`; if (ic.length && u !== G.player) c.fillText(ic.join(''), p.x, y + hh + 15 * sc);
      if (u === G.player && u.def.passive.text) { const t = u.def.passive.text(u); if (t) { c.font = `bold ${10 * sc}px sans-serif`; c.fillStyle = '#ffe27a'; c.strokeStyle = '#000'; c.lineWidth = 3; c.strokeText(t, p.x, y + hh + 28 * sc); c.fillText(t, p.x, y + hh + 28 * sc); } }
    }
    if (u.type === 'hero' || u.structure) { /* 마나/구분선 생략 */ }
  }
  for (const hh of G.heroes) {   // 점액 포옹(굵은 직선) / 점액 연결(구불구불한 점선 밧줄)
    if (hh.dead || (!hh.att && !hh.link)) continue;
    const tg = (hh.att || hh.link).tgt, a = proj(hh.x, 1.4, hh.z), b2 = proj(tg.x, 1.4, tg.z); if (!a || !b2) continue;
    c.strokeStyle = 'rgba(111,232,176,.9)'; c.lineWidth = (hh.att ? 6 : 4) * sc; c.setLineDash(hh.att ? [] : [8 * sc, 5 * sc]); c.lineDashOffset = -G.t * 40; c.beginPath(); c.moveTo(a.x, a.y);
    if (hh.att) c.lineTo(b2.x, b2.y); else { const n = 14, nx = -(b2.y - a.y), ny = b2.x - a.x, nl = Math.hypot(nx, ny) || 1; for (let k = 1; k <= n; k++) { const t = k / n, w = Math.sin(t * Math.PI) * Math.sin(t * 18 - G.t * 8) * 7 * sc; c.lineTo(a.x + (b2.x - a.x) * t + nx / nl * w, a.y + (b2.y - a.y) * t + ny / nl * w); } }
    c.stroke(); c.setLineDash([]);
  }
  drawLockRing(c, sc); drawCastBar(c, sc);
  // 대미지 숫자
  c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const f of FX.floaters) {
    const p = proj(f.x, f.y + f.t * 1.4, f.z); if (!p) continue; const a = 1 - f.t / 0.9;
    c.globalAlpha = Math.max(0, a); c.font = `900 ${(f.big ? 17 : 13) * sc}px sans-serif`; c.lineWidth = 3; c.strokeStyle = '#000'; c.strokeText(f.text, p.x, p.y); c.fillStyle = f.color; c.fillText(f.text, p.x, p.y);
  }
  c.globalAlpha = 1;
}

/* 프레임 시스템: 캔버스 오버레이(체력바/플로터/조준·시전 표시/미니맵) */
export class OverlayRenderer {
  constructor(game) { this.game = game; }
  draw(dt) { drawUI(dt); }
}
