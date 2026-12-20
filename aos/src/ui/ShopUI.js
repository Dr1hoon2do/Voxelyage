import { inFountain } from '../heroes/Skills.js';
import { ITEM, ITEMS, itemDesc, itemUpgrades, sellValue } from '../items/items.js';
import { buyItem, buyQuote, sellItem, startItemsFor } from '../items/Inventory.js';
import { G, ST } from '../core/state.js';
import { $ } from '../util/dom.js';
import { banner, hudCache } from './Hud.js';
import { SND } from '../util/audio.js';

/* ------------------------------ 상점/메뉴 ------------------------------ */
/* ---- 상점 / 아이템 슬롯 UI (계약: ITEMS, ITEM, itemUpgrades, itemDesc, buyQuote, buyItem, sellItem, sellValue, startItemsFor, h.inv) ---- */
export const TIER_KO = { start: '시작', basic: '기본', epic: '상위', legend: '최상위', boots1: '신발', boots2: '신발' };
/* 왼쪽 = 원하는 스탯 카테고리(shopTab), 위 = 포지션(shopFilter). 티어는 탭이 아니라 카드 테두리/표기로 구분 */
export const SHOP_TABS = [['rec', '★ 추천'], ['all', '전체'], ['atk', '⚔ 공격력'], ['as', '🏹 공속·적중'], ['ap', '🔮 주문력'], ['armor', '🛡 방어력'], ['mr', '🔰 마법저항'], ['hp', '❤ 체력·재생'], ['mp', '💧 마나'], ['cdr', '⏳ 쿨감'], ['ms', '🥾 이동속도']];
export const SHOP_FILTERS = [['all', '전체'], ['pos:탱커', '탱커'], ['pos:마법사', '마법사'], ['pos:원딜', '원딜'], ['pos:전사', '전사'], ['pos:정글', '정글']];
export const FILTER_KEYS = { atk: ['ad', 'armorPen', 'lifesteal'], as: ['as', 'onHit', 'onHitSlow'], ap: ['ap', 'apMul', 'magicPen', 'hsp', 'omni'], armor: ['armor', 'thorns'], mr: ['mr'], hp: ['hp', 'hpRegen', 'lowShield'], mp: ['mp', 'mpRegen'], cdr: ['cdr'], ms: ['ms', 'oocMs', 'slowRes'] };
const POS_KEYS = { 탱커: ['hp', 'armor', 'mr', 'hpRegen'], 마법사: ['ap', 'mp', 'mpRegen', 'cdr', 'magicPen', 'hsp'], 원딜: ['ad', 'as', 'armorPen', 'lifesteal', 'onHit'], 전사: ['ad', 'hp', 'armor', 'lifesteal', 'cdr'], 정글: ['jgDmg', 'jgBoss', 'jgHeal', 'jgMana', 'jgGold'] };   // 포지션 태그가 없는 기본/상위 아이템용
const TIER_ORD = { legend: 0, epic: 1, basic: 2, boots1: 3, boots2: 4, start: 5 };
export let slotFlashIdx = -1;
export const canShopNow = (h) => !!h && (ST.loadout || inFountain(h, h.team) || h.dead);   // 로드아웃 편집(아레나)은 어디서나
/** 상점이 보는 영웅: 일반 = 내 영웅, 로드아웃 모드 = 편집 중인 쪽의 임시 영웅 (ST.loadout.hero()) */
export const shopHero = () => (ST.loadout ? ST.loadout.hero() : G.player);
export const goldTxt = (n) => '● ' + Math.floor(n);
export function itemRec(h) {
  const out = [];
  const add = (id) => { if (ITEM[id] && !out.includes(id)) out.push(id); };
  if (!h.inv.length) startItemsFor(h).forEach(add);
  h.inv.forEach((o) => itemUpgrades(o).forEach(add));
  ITEMS.filter((i) => i.tier !== 'start' && i.tier !== 'boots2' && buyQuote(h, i.id).ok).sort((a, b) => b.cost - a.cost).forEach((i) => add(i.id));
  ITEMS.filter((i) => i.tier === 'basic').forEach((i) => add(i.id));
  return out.slice(0, 12);
}
export function shopList(h) {
  if (ST.shopTab === 'rec') return itemRec(h).map((id) => ITEM[id]);
  let L = ITEMS.slice();
  if (ST.shopTab !== 'all') { const ks = FILTER_KEYS[ST.shopTab]; L = L.filter((i) => Object.keys(i.stats).some((k) => ks.includes(k))); }
  if (ST.shopFilter !== 'all') {
    const v = ST.shopFilter.split(':')[1];
    L = L.filter((i) => i.pos ? (i.pos === v || i.sub === v) : Object.keys(i.stats).some((k) => POS_KEYS[v].includes(k)));
  }
  return L.sort((a, b) => TIER_ORD[a.tier] - TIER_ORD[b.tier] || b.cost - a.cost);
}
export function slotHtml(h, i) {
  const id = h.inv[i];
  if (!id) return `<div class="slot empty" data-i="${i}"></div>`;
  return `<div class="slot t-${ITEM[id].tier}${i === slotFlashIdx ? ' flash' : ''}" data-i="${i}" title="${ITEM[id].name}${ITEM[id].evolve ? ` (처치 ${h.jgN || 0}/${ITEM[id].evolve.n})` : ''}">${ITEM[id].ic}</div>`;
}
export function renderSlots() {
  const h = shopHero(), bar = $('slots');
  if (!ST.loadout) bar.style.display = h ? 'grid' : 'none';
  if (!h) return;
  let s = ''; for (let i = 0; i < 6; i++) s += slotHtml(h, i);
  if (!ST.loadout) bar.innerHTML = s;
  const sb = $('shinv'); if (sb) sb.innerHTML = s;
}
export function closeSlotPop() { $('slotpop').classList.remove('show'); $('slotbd').classList.remove('show'); }
export function openSlotPop(i, anchor) {
  const h = G.player; const id = h && h.inv[i]; if (!id) { closeSlotPop(); return; }
  const it = ITEM[id], can = canShopNow(h);
  const pop = $('slotpop');
  pop.innerHTML = `<div class="pn">${it.ic} ${it.name}</div>` + itemDesc(id).map((l) => `<div class="pl">${l}</div>`).join('')
    + `<button class="sell${can ? '' : ' no'}" data-i="${i}">${can ? `판매 +${sellValue(id)}골드 (수수료 30%)` : '기지(우물)에서만 판매할 수 있어요'}</button>`;
  pop.classList.add('show'); $('slotbd').classList.add('show');
  const r = anchor.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight, W = innerWidth, H = innerHeight;
  let x = Math.max(4, Math.min(W - pw - 4, r.left + r.width / 2 - pw / 2)), y = r.top - ph - 6;
  if (y < 4) y = r.bottom + 6;
  if (y + ph > H - 4) y = Math.max(4, H - ph - 4);
  pop.style.left = x + 'px'; pop.style.top = y + 'px';
}
export function refreshItemUI() { hudCache.invKey = null; updateItemUI(); if ($('shop').classList.contains('show')) renderShop(); }
export function updateItemUI() {
  const h = G.player; if (!h) { renderSlots(); return; }
  const key = h.inv.join(',') + '|' + slotFlashIdx + '|' + (h.jgN || 0);
  if (hudCache.invKey !== key) { hudCache.invKey = key; renderSlots(); }
  if ($('shop').classList.contains('show')) { const g = Math.floor(h.gold); if (hudCache.shopGold !== g) { hudCache.shopGold = g; renderShop(); } }
}
export function recipeNode(h, id, top, consumed) {
  const it = ITEM[id];
  const used = !top && consumed.includes(id); if (used) consumed.splice(consumed.indexOf(id), 1);
  const kids = it.from.length && !used ? `<div class="rkids">${it.from.map((c) => recipeNode(h, c, false, consumed)).join('')}</div>` : '';
  const chip = `<div class="rchip${top ? ' top' : ''}${used ? ' own' : ''}" data-go="${id}"><span class="ri">${it.ic}</span><span class="rn">${it.name}</span><span class="rc">${used ? '보유' : goldTxt(it.cost)}</span></div>`;
  return `<div class="rnode">${chip}${kids}</div>`;
}
export function renderShop() {
  const h = shopHero(); if (!h) return;
  const can = canShopNow(h), LD = ST.loadout;
  $('shopgold').textContent = goldTxt(h.gold);
  $('shophint').textContent = LD ? (LD.msg || '아이템을 누르면 추가, 아래 칸을 누르면 제거') : h.inv.length ? (can ? '' : '기지(우물)에서만 구매할 수 있어요') : '시작 아이템: ' + startItemsFor(h).map((id) => ITEM[id].name).join(' / ');
  $('shtabs').innerHTML = SHOP_TABS.map(([k, n]) => `<button data-tab="${k}" class="${ST.shopTab === k ? 'on' : ''}">${n}</button>`).join('');
  $('shflt').innerHTML = SHOP_FILTERS.map(([k, n]) => `<button data-flt="${k}" class="${ST.shopFilter === k ? 'on' : ''}">${n}</button>`).join('');
  $('shflt').style.visibility = ST.shopTab === 'rec' ? 'hidden' : 'visible';   // 추천 탭은 포지션 필터 없음
  const L = shopList(h);
  if (!ST.shopSel || !ITEM[ST.shopSel]) ST.shopSel = (L[0] || ITEMS[0]).id;
  $('shgrid').innerHTML = L.length ? L.map((it) => {
    const q = buyQuote(h, it.id), own = h.inv.filter((x) => x === it.id).length, disc = q.price < it.cost;
    return `<div class="gi t-${it.tier}${q.ok ? '' : ' no'}${ST.shopSel === it.id ? ' sel' : ''}" data-id="${it.id}">${own ? `<i class="own">x${own}</i>` : ''}<div class="gic">${it.ic}</div><div class="gn">${it.name}</div><div class="gt">${TIER_KO[it.tier]}</div>${it.pos ? `<div class="gt">${it.pos}${it.sub ? '/' + it.sub : ''} · ${it.sit}</div>` : ''}<div class="gp">${disc ? `<s>${it.cost}</s> ` : ''}${goldTxt(q.price)}</div></div>`;
  }).join('') : '<div class="gempty">해당하는 아이템이 없어요</div>';
  const id = ST.shopSel, it = ITEM[id], q = buyQuote(h, id);
  const ups = itemUpgrades(id);
  const rec = it.from.length ? `<div class="dsec">조합식</div><div class="rtree">${recipeNode(h, id, true, q.consumes.slice())}</div>` : '';
  const up = ups.length ? `<div class="dsec">만들 수 있는 아이템</div><div class="ups">${ups.map((u) => `<div class="rchip" data-go="${u}"><span class="ri">${ITEM[u].ic}</span><span class="rn">${ITEM[u].name}</span></div>`).join('')}</div>` : '';
  $('shdet').innerHTML = `<div class="dscroll"><div class="dhead"><span class="dic t-${it.tier}">${it.ic}</span><div><div class="dname">${it.name}</div><div class="dtier">${TIER_KO[it.tier]}${it.pos ? ` · ${it.pos}${it.sub ? '/' + it.sub : ''} · ${it.sit}` : ''}</div></div></div>`
    + `<div class="dlines">${itemDesc(id).map((l) => `<div>${l}</div>`).join('')}</div>`
    + `<div class="dcost">총 가격 ${goldTxt(it.cost)}${q.price < it.cost ? ` <span>→ 필요 ${goldTxt(q.price)}</span>` : ''}</div>${rec}${up}</div>`
    + `<button id="shbuy" class="${q.ok && can ? 'ok' : 'no'}" data-id="${id}">${!can ? '기지(우물)에서만 구매 가능' : LD ? (q.ok ? '추가' : q.reason) : q.ok ? `구매 ${goldTxt(q.price)}` : (q.reason || '구매 불가')}</button>`;
  renderSlots();
}
export function doBuy(id) {
  const h = G.player; if (!h || !canShopNow(h)) return;
  if (buyItem(h, id)) { SND.buy(); slotFlashIdx = h.inv.lastIndexOf(id); refreshItemUI(); setTimeout(() => { slotFlashIdx = -1; hudCache.invKey = null; }, 700); }
}
export function shopClick(e) {
  const L = ST.loadout, h = shopHero(); if (!h) return;
  const t = e.target.closest('[data-tab],[data-flt],[data-id],[data-go],[data-ld],#shbuy,.slot'); if (!t) return;
  if (t.dataset.ld) { if (L) L.act(t.dataset.ld); return; }
  if (t.dataset.tab) { ST.shopTab = t.dataset.tab; ST.shopSel = null; renderShop(); $('shgrid').scrollTop = 0; }
  else if (t.dataset.flt) { ST.shopFilter = t.dataset.flt; ST.shopSel = null; renderShop(); }
  else if (t.dataset.go) { const id = t.dataset.go; ST.shopSel = id; if (!shopList(h).some((i) => i.id === id)) { ST.shopTab = 'all'; ST.shopFilter = 'all'; } renderShop(); const s = $('shgrid').querySelector('.sel'); if (s) s.scrollIntoView({ block: 'nearest' }); }
  else if (t.id === 'shbuy') { if (L) L.add(t.dataset.id); else if (t.classList.contains('ok')) doBuy(t.dataset.id); }
  else if (t.dataset.id) { ST.shopSel = t.dataset.id; if (L) L.add(t.dataset.id); else renderShop(); }   // 로드아웃: 카드를 누르면 바로 추가
  else if (t.classList.contains('slot')) { const i = +t.dataset.i; if (L) L.remove(i); else if (h.inv[i]) openSlotPop(i, t); }
}
export function toggleShop(force) {
  const h = G.player; if (!h || G.over) return;
  const show = force !== undefined ? force : !$('shop').classList.contains('show');
  if (show && !canShopNow(h)) { banner('상점은 기지(우물)에서만 열려요 (사망 중에는 어디서나)', '#ffd0a0'); return; }
  $('shop').classList.toggle('show', show); closeSlotPop();
  if (show) { $('shopnudge').classList.remove('show'); hudCache.shopGold = null; renderShop(); }
}
export function initItemUI() {
  $('shop').addEventListener('click', shopClick);
  $('slots').addEventListener('click', shopClick);
  $('slotbd').addEventListener('pointerdown', (e) => { e.preventDefault(); closeSlotPop(); });
  $('slotpop').addEventListener('click', (e) => {
    const b = e.target.closest('.sell'); if (!b || b.classList.contains('no')) return;
    const h = G.player; if (h && canShopNow(h) && sellItem(h, +b.dataset.i)) { SND.buy(); closeSlotPop(); refreshItemUI(); }
  });
}
export function togglePause(on) {
  if (!G.running || G.over) return;
  $('pause').classList.toggle('show', on); G.paused = on || $('shop').classList.contains('show');
}

/* 상점/인벤 UI */
export class ShopUI {
  constructor(game) { this.game = game; }
  init() { initItemUI(); }
  toggle(force) { toggleShop(force); }
  togglePause(on) { togglePause(on); }
  closePop() { closeSlotPop(); }
}
