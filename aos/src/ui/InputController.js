import { $ } from '../util/dom.js';
import { AC, ac } from '../util/audio.js';
import { G } from '../core/state.js';
import { learnSkill, skRange, skS } from '../units/Hero.js';
import { cancelRecall, castSkill, startRecall } from '../heroes/Skills.js';
import { togglePause, toggleShop } from './ShopUI.js';
import { canvas } from '../render/Renderer.js';
import { screenToGround } from '../systems/CameraSystem.js';
import { viewToWorld } from '../util/constants.js';
import { targetable } from '../world/Queries.js';
import { setupSpellButtons } from './SpellUI.js';

/* ------------------------------ 입력 ------------------------------ */
export const keys = {}, mouse = { x: 0, z: 0, down: false, has: false };
export const joy = { id: null, ox: 0, oy: 0, x: 0, z: 0 };
export const aim = { i: -1, id: null, sx: 0, sy: 0, dx: null, dz: null, power: null, drag: false };
export const atkBtn = { id: null };
export let uMul = 1;
export function pxu() { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 1; }
export function setupInput() {
  const jz = $('joyzone'), jb = $('joybase'), jk = $('joyknob');
  jz.addEventListener('pointerdown', (e) => {
    if (joy.id !== null) return; ac(); AC && AC.resume && AC.resume();
    joy.id = e.pointerId; jz.setPointerCapture(e.pointerId); joy.ox = e.clientX; joy.oy = e.clientY;
    const r = jz.getBoundingClientRect(); jb.style.display = 'block'; jb.style.left = (e.clientX - r.left) + 'px'; jb.style.top = (e.clientY - r.top) + 'px'; jk.style.transform = 'translate(0,0)';
    $('joyhint').style.display = 'none';
  });
  jz.addEventListener('pointermove', (e) => {
    if (e.pointerId !== joy.id) return;
    const R = 58 * pxu() * 1.0; let dx = e.clientX - joy.ox, dz = e.clientY - joy.oy; const l = Math.hypot(dx, dz);
    if (l > R) { dx = dx / l * R; dz = dz / l * R; }
    jk.style.transform = `translate(${dx}px,${dz}px)`;
    let mx = dx / R, mz = dz / R; const m = Math.hypot(mx, mz); if (m < 0.14) { mx = mz = 0; } joy.x = mx; joy.z = mz;
  });
  const jend = (e) => { if (e.pointerId !== joy.id) return; joy.id = null; joy.x = joy.z = 0; jb.style.display = 'none'; $('joyhint').style.display = 'grid'; };
  jz.addEventListener('pointerup', jend); jz.addEventListener('pointercancel', jend);

  // 공격 버튼
  const ab = $('atk');
  ab.addEventListener('pointerdown', (e) => { ac(); AC && AC.resume && AC.resume(); atkBtn.id = e.pointerId; ab.setPointerCapture(e.pointerId); ab.classList.add('press'); });
  const aend = (e) => { if (e.pointerId === atkBtn.id) { atkBtn.id = null; ab.classList.remove('press'); } };
  ab.addEventListener('pointerup', aend); ab.addEventListener('pointercancel', aend);

  // 스킬 버튼 (탭 = 자동 조준, 드래그 = 직접 조준, 우측 상단 취소 버튼 위에서 놓으면 취소)
  const overCancel = (e) => { const r = $('skcancel').getBoundingClientRect(), p = 12; return e.clientX >= r.left - p && e.clientX <= r.right + p && e.clientY >= r.top - p && e.clientY <= r.bottom + p; };
  for (let i = 0; i < 4; i++) {
    const b = $('b' + i);
    b.addEventListener('pointerdown', (e) => { ac(); AC && AC.resume && AC.resume(); if (e.target.classList && e.target.classList.contains('up')) return; if (aim.id !== null) return; aim.i = i; aim.id = e.pointerId; b.setPointerCapture(e.pointerId); aim.sx = e.clientX; aim.sy = e.clientY; aim.dx = aim.dz = null; aim.power = null; aim.drag = false; b.classList.add('press'); $('skcancel').classList.add('show'); });
    b.addEventListener('pointermove', (e) => {
      if (e.pointerId !== aim.id || aim.i !== i) return;
      const ox = e.clientX - aim.sx, oz = e.clientY - aim.sy, l = Math.hypot(ox, oz), u = pxu();
      if (l > 14) { aim.drag = true; [aim.dx, aim.dz] = viewToWorld(ox / l, oz / l); aim.power = Math.min(1, l / (90 * u)); }
      $('skcancel').classList.toggle('hot', overCancel(e));
    });
    const end = (e) => {
      if (e.pointerId !== aim.id || aim.i !== i) return; b.classList.remove('press');
      const cx = overCancel(e); $('skcancel').classList.remove('show', 'hot');
      const h = G.player; if (cx) { /* 취소 */ } else if (h && !G.paused) { if (aim.drag && skS(h, i).aim !== 'self') castSkill(h, i, aim.dx, aim.dz, aim.power); else castSkill(h, i, null, null, null); }
      aim.i = -1; aim.id = null; aim.drag = false;
    };
    b.addEventListener('pointerup', end); b.addEventListener('pointercancel', (e) => { if (e.pointerId === aim.id) { aim.i = -1; aim.id = null; aim.drag = false; b.classList.remove('press'); $('skcancel').classList.remove('show', 'hot'); } });
  }
  for (let i = 0; i < 4; i++) {
    const up = $('b' + i).querySelector('.up');
    up.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); const h = G.player; if (h && !G.paused) learnSkill(h, i); });
  }
  $('rcl').addEventListener('pointerdown', () => { ac(); AC && AC.resume && AC.resume(); const h = G.player; if (h && !G.paused) { if (h.recall) cancelRecall(h); else startRecall(h); } });

  // 키보드/마우스 (PC)
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return; const k = e.key.toLowerCase(); keys[k] = true; ac(); AC && AC.resume && AC.resume();
    const h = G.player; if (!h || G.paused) { if (k === 'escape' && G.running && !G.over) togglePause(true); return; }
    const sk = { q: 0, w: 1, e: 2, r: 3 }[k];
    if (sk !== undefined && (e.ctrlKey || e.shiftKey)) { learnSkill(h, sk); e.preventDefault(); return; }
    if (sk !== undefined) {
      if (mouse.has && skS(h, sk).aim !== 'self') { const dx = mouse.x - h.x, dz = mouse.z - h.z, l = Math.hypot(dx, dz) || 1; castSkill(h, sk, dx / l, dz / l, Math.min(1, l / (skRange(h, sk) || 10))); } else castSkill(h, sk, null, null, null);
    }
    if (k === 'b') { if (h.recall) cancelRecall(h); else startRecall(h); }
    if (k === 'p') toggleShop();
    if (k === 'escape') togglePause(true);
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  canvas.addEventListener('pointermove', (e) => { if (e.pointerType !== 'mouse') return; const g = screenToGround(e.clientX, e.clientY); if (g) { mouse.x = g.x; mouse.z = g.z; mouse.has = true; } });
  canvas.addEventListener('pointerdown', (e) => {
    const h = G.player, g = h && !h.dead && !G.paused ? screenToGround(e.clientX, e.clientY) : null; if (!g) return;
    let best = null, bd = 1e9; for (const u of G.units) { if (u.team === h.team || !targetable(u)) continue; const d = Math.hypot(u.x - g.x, u.z - g.z) - u.r; if (d < 1.4 && d < bd) { bd = d; best = u; } }
    h.lock = best;                                 // 적 탭 = 고정, 빈 곳 탭 = 해제
  });
  canvas.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') { mouse.down = true; ac(); AC && AC.resume && AC.resume(); } });
  window.addEventListener('pointerup', (e) => { if (e.pointerType === 'mouse') mouse.down = false; });
  window.addEventListener('contextmenu', (e) => e.preventDefault());
}
export function playerInput() {
  const h = G.player; if (!h) return;
  let mx = joy.x, mz = joy.z;
  if (keys['a'] || keys['arrowleft']) mx -= 1; if (keys['d'] || keys['arrowright']) mx += 1;
  if (keys['w'] || keys['arrowup']) mz -= 1; if (keys['s'] || keys['arrowdown']) mz += 1;
  const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
  [mx, mz] = viewToWorld(mx, mz);   // 화면 기준 입력 → 월드(카메라가 45° 돌아 있음)
  h.in.mx = mx; h.in.mz = mz; h.in.atk = atkBtn.id !== null || keys[' '] || mouse.down; h.in.prefer = null;
}


/* 입력 컨트롤러: 조이스틱/스킬 버튼/조준/탭 고정/키보드 → 플레이어 영웅의 h.in */
export class InputController {
  constructor(game) { this.game = game; }
  setup() { setupInput(); setupSpellButtons(); }
  update() { playerInput(); }
}
