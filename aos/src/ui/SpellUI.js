import { $ } from '../util/dom.js';
import { G } from '../core/state.js';
import { SPELL_DEFS, SPELL_KEYS, DEFAULT_SPELLS } from '../spells/defs.js';
import { castSpell } from '../spells/Spell.js';
import { viewToWorld } from '../util/constants.js';
import { AC, ac } from '../util/audio.js';
import { pxu } from './InputController.js';

/* ------------------------------ 소환사 스펠 UI ------------------------------
   HUD 버튼 #sp0(D) #sp1(F): 탭 = 점멸은 이동/바라보는 방향, 드래그 = 그 방향으로 조준. PC 키 Z / X.
   선택 UI(spellPickHtml/pickSpell)는 시작 메뉴(mountSpellPick)와 아레나 설정 화면이 공유한다. */
export const CHOSEN = { me: null };   // 사람 플레이어가 메뉴에서 고른 스펠 (null = 영웅 기본값)

export function setupSpellButtons() {
  for (let i = 0; i < 2; i++) {
    const b = $('sp' + i); let st = null;
    b.addEventListener('pointerdown', (e) => { ac(); AC && AC.resume && AC.resume(); st = { id: e.pointerId, x: e.clientX, y: e.clientY }; b.setPointerCapture(e.pointerId); b.classList.add('press'); });
    const end = (e, cast) => {
      if (!st || e.pointerId !== st.id) return; b.classList.remove('press');
      const ox = e.clientX - st.x, oz = e.clientY - st.y, l = Math.hypot(ox, oz); st = null;
      const h = G.player; if (!cast || !h || G.paused) return;
      if (l > 14 * pxu()) { const [dx, dz] = viewToWorld(ox / l, oz / l); castSpell(h, i, dx, dz); } else castSpell(h, i, null, null);
    };
    b.addEventListener('pointerup', (e) => end(e, true)); b.addEventListener('pointercancel', (e) => end(e, false));
  }
  window.addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.shiftKey) return; const i = { z: 0, x: 1 }[e.key.toLowerCase()]; if (i === undefined) return;
    const h = G.player; if (h && !G.paused) castSpell(h, i, null, null);
  });
}
const SC = {};
export function updateSpellHud(h) {
  for (let i = 0; i < 2; i++) {
    const s = h.spells[i], b = SC['b' + i] || (SC['b' + i] = { b: $('sp' + i), cd: $('sp' + i).querySelector('.cd'), ct: $('sp' + i).querySelector('.ct'), ic: $('sp' + i).querySelector('.ic'), nm: $('sp' + i).querySelector('.nm') });
    const ct = s.cd > 0 ? (s.cd > 9.9 ? String(Math.ceil(s.cd)) : s.cd.toFixed(1)) : '', hh = s.cd > 0 ? Math.round(s.cd / s.cdMax * 1000) / 10 + '%' : '0', key = s.id + '|' + ct + '|' + hh + '|' + h.dead;
    if (b.k === key) continue; b.k = key;
    b.ct.textContent = ct; b.cd.style.height = hh; b.ic.textContent = s.ic; b.nm.textContent = s.name; b.b.classList.toggle('locked', h.dead);
  }
}
/* ---- 선택 UI ---- */
export const pickSpell = (cur, slot, k) => { const n = cur.slice(); if (n[1 - slot] === k) n[1 - slot] = n[slot]; n[slot] = k; return n; };
/** cur = [D, F] 스펠 id, data = 버튼에 붙일 data 속성 문자열(예: 'data-side="blue"') */
export const spellPickHtml = (cur, data = '') => [0, 1].map((slot) => `<div class="sppick"><b>${'DF'[slot]}</b>${SPELL_KEYS.map((k) => `<button class="spb${cur[slot] === k ? ' on' : ''}" data-act="spell" ${data} data-slot="${slot}" data-v="${k}" title="${SPELL_DEFS[k].name}: ${SPELL_DEFS[k].desc}">${SPELL_DEFS[k].ic}<small>${SPELL_DEFS[k].name}</small></button>`).join('')}</div>`).join('');
/** 시작 메뉴: 내 영웅의 스펠 2개 고르기 (root = #spellSel, defKey() = 현재 고른 영웅) */
export function mountSpellPick(root, defKey) {
  const render = () => { root.innerHTML = '<div class="lbl">소환사 스펠</div>' + spellPickHtml(CHOSEN.me || DEFAULT_SPELLS[defKey()], '') + `<div class="spdesc">${root.__d || ''}</div>`; };
  root.addEventListener('click', (e) => { const t = e.target.closest('[data-act=spell]'); if (!t) return; CHOSEN.me = pickSpell(CHOSEN.me || DEFAULT_SPELLS[defKey()], +t.dataset.slot, t.dataset.v); root.__d = SPELL_DEFS[t.dataset.v].name + ' — ' + SPELL_DEFS[t.dataset.v].desc; render(); });
  $('pickMe').addEventListener('click', () => setTimeout(render)); render();
}
