import { ITEM, sellValue } from './items.js';

export const INV_MAX = 6;
/** 레시피 소모 시뮬레이션: pool(보유 id 배열 복사본)에서 id의 재료를 재귀적으로 소모하고 소모한 id 목록을 돌려준다 */
export function recipeConsume(id, pool) {
  const used = [];
  for (const c of ITEM[id].from) { const i = pool.indexOf(c); if (i >= 0) { pool.splice(i, 1); used.push(c); } else used.push(...recipeConsume(c, pool)); }
  return used;
}
/** 정글러 여부: 5v5 역할 시스템(다른 에이전트)의 h.role === 'jungle' 을 그대로 읽는다. def.jungleItems(정글러 구매 순서)가 있을 때만 */
export const isJungler = (h) => h.role === 'jungle' && !!(h.def && h.def.jungleItems);
export const START_BY_HERO = { vanguard: ['dsword', 'dshield', 'dring'], beta: ['dshield', 'dsword', 'dring'], harin: ['dshield', 'dring', 'dsword'], lumina: ['dring', 'dshield', 'dring'], azure: ['dring', 'dshield', 'dring'] };
/** 인벤토리 합산 (장화 이동속도는 가장 높은 하나만) */
export function invSum(inv) {
  const S = { hp: 0, mp: 0, ad: 0, ap: 0, as: 0, armor: 0, mr: 0, magicPen: 0, ms: 0, hpRegen: 0, mpRegen: 0, lifesteal: 0, omni: 0, armorPen: 0, hsp: 0, slowRes: 0, onHit: 0, onHitSlow: 0, thorns: 0, apMul: 0, oocMs: 0, lowShield: 0, cdr: 0, jgDmg: 0, jgBoss: 0, jgHeal: 0, jgMana: 0, jgGold: 0 };
  let bootMs = 0;
  for (const id of inv) {
    const it = ITEM[id]; if (!it) continue;
    for (const k in it.stats) { if (k === 'ms' && it.uniq === 'boots') bootMs = Math.max(bootMs, it.stats.ms); else S[k] += it.stats[k]; }
  }
  S.ms += bootMs; return S;
}

/* ------------------------------ 인벤토리 ------------------------------
   영웅이 소유(h.inventory). 슬롯 배열은 this.items 이고 영웅의 h.inv 게터가 같은 배열을 돌려준다(테스트는 h.inv 를 읽고/대입한다).
   금액/재계산은 영웅(this.h: gold, recalc())에 직접 반영한다. */
export class Inventory {
  constructor(hero) { this.h = hero; this.items = []; this.strictBoots = false; }   // strictBoots: 로드아웃 편집기용 (신발은 하나만)
  get length() { return this.items.length; }
  quote(id) {
    const h = this.h, it = ITEM[id]; if (!it) return { price: 0, consumes: [], slotsAfter: this.items.length, ok: false, reason: '알 수 없는 아이템' };
    const consumes = recipeConsume(id, this.items.slice());
    const price = Math.max(0, it.cost - consumes.reduce((a, c) => a + ITEM[c].cost, 0));
    const slotsAfter = this.items.length - consumes.length + 1;
    let ok = true, reason = '';
    if (slotsAfter > INV_MAX) { ok = false; reason = '인벤토리가 가득 찼습니다'; } else if (h.gold < price) { ok = false; reason = '골드 부족'; }
    else if (this.strictBoots && it.uniq === 'boots' && this.items.some((x) => ITEM[x].uniq === 'boots' && !consumes.includes(x))) { ok = false; reason = '신발은 하나만 가질 수 있어요'; }
    return { price, consumes, slotsAfter, ok, reason };
  }
  buy(id) {
    const q = this.quote(id); if (!q.ok) return false;
    for (const c of q.consumes) this.items.splice(this.items.indexOf(c), 1);
    this.h.gold -= q.price; this.items.push(id); this.h.recalc(); return true;
  }
  /** 골드 없이 추가 (아레나 로드아웃): 재료 소모/슬롯 규칙은 구매와 같다. {ok, reason} */
  give(id) {
    const q = this.quote(id); if (!q.ok) return q;
    for (const c of q.consumes) this.items.splice(this.items.indexOf(c), 1);
    this.items.push(id); this.h.recalc(); return q;
  }
  /** 골드 환급 없이 슬롯 i 제거 */
  remove(i) { if (this.items[i] === undefined) return false; this.items.splice(i, 1); this.h.recalc(); return true; }
  sell(i) {
    const id = this.items[i]; if (id === undefined) return false;
    this.items.splice(i, 1); this.h.gold += sellValue(id); this.h.recalc(); return true;
  }
  /** 시작 아이템 3종 (정글러는 정글 시작템으로 시작: def.jungleItems[0] 은 jtooth) */
  startItems() { const h = this.h; return (isJungler(h) ? [h.def.jungleItems[0], 'dshield', 'dring'] : START_BY_HERO[h.defKey] || START_BY_HERO.vanguard).slice(); }
  sum() { return invSum(this.items); }
}
/* 호환 래퍼 (상점 UI / 봇 / 툴) */
export const buyQuote = (h, id) => h.inventory.quote(id);
export const buyItem = (h, id) => h.inventory.buy(id);
export const sellItem = (h, i) => h.inventory.sell(i);
export const startItemsFor = (h) => h.inventory.startItems();
