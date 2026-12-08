import * as THREE from 'three';
import { $ } from '../util/dom.js';
import { CSS, LANE_HALF } from '../util/constants.js';
import { G } from '../core/state.js';
import { UI, camera } from './Renderer.js';
import { skS, validLock } from '../units/Hero.js';
import { clamp } from '../util/math.js';
import { SL_MAX, isSilenced } from '../heroes/harinKit.js';
import { isRooted, slowSum } from '../units/StatusEffects.js';
import { FX } from './Fx.js';

export const mini = $('mini'), mctx = mini.getContext('2d');
export function drawMini() {
  const W = mini.width, H = mini.height; mctx.clearRect(0, 0, W, H);
  const X = (x) => (x + LANE_HALF) / (LANE_HALF * 2) * (W - 28) + 14, ZS = 5, Z = (z) => H / 2 + z * ZS;
  mctx.fillStyle = 'rgba(255,255,255,.16)'; mctx.fillRect(14, H / 2 - 8.2 * ZS, W - 28, 16.4 * ZS);
  mctx.strokeStyle = 'rgba(255,255,255,.12)'; mctx.strokeRect(1, 1, W - 2, H - 2);
  for (const u of G.units) {
    if (u.dead) continue;
    mctx.fillStyle = CSS[u.team];
    if (u.structure) { const s = u.type === 'nexus' ? 22 : 14; mctx.fillRect(X(u.x) - s / 2, Z(u.z) - s / 2, s, s); mctx.strokeStyle = u.protected ? 'rgba(255,255,255,.6)' : 'rgba(0,0,0,0)'; mctx.strokeRect(X(u.x) - s / 2, Z(u.z) - s / 2, s, s); }
    else if (u.type === 'minion') { mctx.beginPath(); mctx.arc(X(u.x), Z(u.z), 3, 0, 7); mctx.fill(); }
  }
  for (const h of G.heroes) { if (h.dead) continue; mctx.fillStyle = CSS[h.team]; mctx.beginPath(); mctx.arc(X(h.x), Z(h.z), h === G.player ? 9 : 7, 0, 7); mctx.fill(); mctx.lineWidth = 3; mctx.strokeStyle = h === G.player ? '#fff' : 'rgba(0,0,0,.6)'; mctx.stroke(); }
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
export function drawUI() {
  const c = UI.ctx; c.setTransform(UI.dpr, 0, 0, UI.dpr, 0, 0); c.clearRect(0, 0, UI.w, UI.h);
  const sc = clamp(UI.h / 420, 0.8, 1.6);
  for (const u of G.units) {
    if (u.dead || (u.type === 'hero' && false)) continue;
    if (Math.abs(u.x - G.cam.x) > 36) continue;
    const p = proj(u.x, u.h + 0.35 + (u.airY || 0), u.z); if (!p) continue;
    const w = (u.type === 'hero' ? 74 : u.structure ? 82 : 38) * sc, hh = (u.type === 'hero' ? 9 : u.structure ? 10 : 5) * sc;
    const x = p.x - w / 2, y = p.y - hh;
    c.fillStyle = 'rgba(0,0,0,.65)'; c.fillRect(x - 1, y - 1, w + 2, hh + 2);
    c.fillStyle = u.protected ? '#888' : (u === G.player ? '#4de07a' : CSS[u.team]); c.fillRect(x, y, w * clamp(u.hp / u.maxhp, 0, 1), hh);
    if (u.shield > 0) { c.fillStyle = 'rgba(255,255,255,.85)'; c.fillRect(x, y, w * clamp(u.shield / u.maxhp, 0, 1), hh * 0.35); }
    if (u.type === 'hero') {
      c.fillStyle = 'rgba(0,0,0,.8)'; c.beginPath(); c.arc(x - 9 * sc, y + hh / 2, 9 * sc, 0, 7); c.fill();
      c.fillStyle = '#fff'; c.font = `bold ${11 * sc}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(u.level, x - 9 * sc, y + hh / 2 + 1);
      c.font = `bold ${11 * sc}px sans-serif`; c.fillStyle = CSS[u.team]; c.fillText(u.name, p.x, y - 8 * sc);
      if (u.sl > 0) {   // 하린: 점액 중첩 n/5
        const t = '🟢' + u.sl + '/' + SL_MAX + (u.sl >= SL_MAX ? ' 이동기 봉인' : '');
        c.font = `bold ${10 * sc}px sans-serif`; c.strokeStyle = '#000'; c.lineWidth = 3; c.strokeText(t, p.x, y - 21 * sc); c.fillStyle = u.sl >= SL_MAX ? '#6fe8b0' : '#c8f8e0'; c.fillText(t, p.x, y - 21 * sc);
      }
      const ic = []; if (u.stunT > 0) ic.push(u.airDur > 0 ? '⬆' : '💫'); if (isRooted(u)) ic.push('⛓'); if (isSilenced(u)) ic.push('🤐'); if (u.sl > 0) ic.push('🟢' + u.sl); if (slowSum(u) > 0) ic.push('❄'); if (u.shield > 0) ic.push('🛡'); if (u.drT > 0) ic.push('🔰');  if (u.asbT > 0) ic.push('⏩'); if (u.msb.length) ic.push('👟');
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
  draw() { drawUI(); }
}
