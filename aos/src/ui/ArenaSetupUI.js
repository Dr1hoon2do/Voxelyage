import { HERO_DEFS, HERO_KEYS } from '../heroes/registry.js';
import { MAX_LV } from '../util/constants.js';
import { $ } from '../util/dom.js';
import { ST } from '../core/state.js';
import { ITEM } from '../items/items.js';
import { Inventory } from '../items/Inventory.js';
import { arenaDefault } from '../core/ArenaMode.js';
import { renderShop } from './ShopUI.js';
import { AC, ac } from '../util/audio.js';
import { DEFAULT_SPELLS } from '../spells/defs.js';
import { pickSpell, spellPickHtml } from './SpellUI.js';

const CTL = [['d1', '봇 보통'], ['d2', '봇 어려움'], ['dummy', '허수아비']];
const SIDES = [['blue', 'b', '내 영웅 (블루)'], ['red', 'r', '상대 (레드)']];

/* ------------------------------ 아레나 설정 화면 ------------------------------
   메뉴의 '아레나' 버튼 → 이 화면: 양쪽 영웅/레벨/상대 조종(봇 d1·d2/허수아비)/아이템 6칸을 고르고 '전투 시작'.
   아이템 편집은 상점 모달을 '로드아웃 모드'(ST.loadout)로 재사용한다: 탭/포지션 필터/카드/조합식은 그대로, 카드를 누르면 편집 중인 쪽의 다음 빈 칸에 추가(골드 없음,
   Inventory.quote 규칙 + strictBoots), 칸을 누르면 제거. 설정은 이 모듈이 들고 있어 전투 후 '설정으로' 돌아와도 유지된다. */
export class ArenaSetupUI {
  constructor(game) {
    this.game = game; this.S = arenaDefault(); this.edit = 0; this.msg = '';
    this.draft = SIDES.map(([k]) => { const h = { gold: 1e9, recalc() { }, get inv() { return this.inventory.items; } }; h.inventory = new Inventory(h); h.inventory.strictBoots = true; return h; });
    this.bound = false;
  }
  show() { this.bind(); $('menu').classList.remove('show'); $('arena').classList.add('show'); this.render(); }
  /** 편집기가 쓰는 임시 영웅: 편집 중인 쪽의 아이템 배열을 그대로 쓴다 */
  hero() { const s = this.S[SIDES[this.edit][0]], d = this.draft[this.edit]; d.defKey = s.def; d.inventory.items = s.items; return d; }
  bind() {
    if (this.bound) return; this.bound = true;
    const root = $('arena');
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-act]'); if (!t) return;
      const side = this.S[t.dataset.side], a = t.dataset.act;
      if (a === 'hero') side.def = t.dataset.v;
      else if (a === 'lv') side.level = Math.max(1, Math.min(MAX_LV, side.level + +t.dataset.v));
      else if (a === 'ctl') side.bot = t.dataset.v;
      else if (a === 'spell') side.spells = pickSpell(side.spells || DEFAULT_SPELLS[side.def], +t.dataset.slot, t.dataset.v);
      else if (a === 'edit' || a === 'slot') { this.openEditor(t.dataset.side === 'red' ? 1 : 0); return; }
      this.render();
    });
    $('arCopy').addEventListener('click', () => { this.act('copy'); this.render(); });
    $('arClear').addEventListener('click', () => { this.S.blue.items.length = 0; this.S.red.items.length = 0; this.render(); });
    $('arStart').addEventListener('click', () => this.start());
    $('arBack').addEventListener('click', () => { $('arena').classList.remove('show'); $('menu').classList.add('show'); });
    $('arenab').addEventListener('click', () => { ac(); AC && AC.resume && AC.resume(); this.show(); });
    $('arReset').addEventListener('click', () => this.game.arena.reset());
    $('arSetup').addEventListener('click', () => this.game.toArenaSetup());
    $('aAgain').addEventListener('click', () => this.game.arena.reset());
    $('aSetup').addEventListener('click', () => this.game.toArenaSetup());
    $('aMenu').addEventListener('click', () => this.game.toMenu());
  }
  async start() {
    if (this.starting) return; this.starting = true; const b = $('arStart'); b.textContent = '불러오는 중…';
    try { const S = this.S; await this.game.newGame({ mode: 'arena', blue: { ...S.blue, items: S.blue.items.slice() }, red: { ...S.red, items: S.red.items.slice() } }); }
    finally { this.starting = false; b.textContent = '전투 시작'; }
  }
  slotsHtml(sk) {
    const items = this.S[sk].items; let s = '';
    for (let i = 0; i < 6; i++) { const id = items[i]; s += id ? `<div class="slot t-${ITEM[id].tier}" data-act="slot" data-side="${sk}" title="${ITEM[id].name}">${ITEM[id].ic}</div>` : `<div class="slot empty" data-act="slot" data-side="${sk}"></div>`; }
    return s;
  }
  render() {
    const th = this.game.menu.thumbs || {};
    $('arcols').innerHTML = SIDES.map(([sk, cls, label]) => {
      const S = this.S[sk];
      const chars = HERO_KEYS.map((k) => `<div class="char${S.def === k ? ' on' : ''}" data-act="hero" data-side="${sk}" data-v="${k}">${th[k] ? `<img src="${th[k]}" alt="">` : '<div class="rnd">?</div>'}<b>${HERO_DEFS[k].name}</b></div>`).join('');
      const ctl = sk === 'red' ? `<div class="arctl">${CTL.map(([v, n]) => `<button data-act="ctl" data-side="red" data-v="${v}" class="${S.bot === v ? 'on' : ''}">${n}</button>`).join('')}</div>` : '';
      return `<div class="arside ${cls}"><div class="lbl">${label}</div><div class="chars">${chars}</div>${ctl}`
        + `<div class="arlv"><button data-act="lv" data-side="${sk}" data-v="-1">−</button><span>레벨 ${S.level}${S.level === MAX_LV ? ' (최대)' : ''}</span><button data-act="lv" data-side="${sk}" data-v="1">＋</button></div>`
        + spellPickHtml(S.spells || DEFAULT_SPELLS[S.def], `data-side="${sk}"`)
        + `<div class="arslots">${this.slotsHtml(sk)}</div><button class="arbtn" data-act="edit" data-side="${sk}">🎒 아이템 편집</button></div>`;
    }).join('');
  }
  /* ---- 로드아웃 편집기 (상점 모달 재사용) ---- */
  openEditor(side) {
    const self = this;
    this.edit = side; this.msg = '';
    ST.loadout = {
      hero: () => self.hero(),
      get msg() { return self.msg; },
      add: (id) => self.add(id), remove: (i) => self.remove(i), act: (a) => self.act(a),
    };
    ST.shopTab = 'all'; ST.shopFilter = 'all'; ST.shopSel = null;
    $('shop').classList.add('show', 'loadout'); $('shtitle').textContent = '🎒 로드아웃'; this.refresh();
  }
  closeEditor() { ST.loadout = null; $('shop').classList.remove('show', 'loadout'); $('shtitle').textContent = '🛒 상점'; this.render(); }
  refresh() {
    document.querySelectorAll('#ldbar [data-ld^=side]').forEach((b) => b.classList.toggle('on', b.dataset.ld === 'side' + this.edit));
    renderShop();
  }
  add(id) {
    const r = this.hero().inventory.give(id);
    this.msg = r.ok ? `${ITEM[id].name} 추가` : r.reason; this.refresh();
  }
  remove(i) { const h = this.hero(); if (h.inventory.remove(i)) { this.msg = '제거'; this.refresh(); } }
  act(a) {
    const S = this.S;
    if (a === 'done') this.closeEditor();
    else if (a === 'side0' || a === 'side1') { this.edit = +a[4]; this.msg = ''; this.refresh(); }
    else if (a === 'clear') { this.hero().inventory.items.length = 0; this.msg = '비웠어요'; this.refresh(); }
    else if (a === 'copy') { S.red.items.length = 0; S.red.items.push(...S.blue.items); this.msg = '내 빌드를 상대에 복사했어요'; if (ST.loadout) this.refresh(); }
  }
}
