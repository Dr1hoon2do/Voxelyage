/**
 * 아이템 검색 (제작 화면, 사전, 가방 목록이 함께 쓴다).
 *
 * 검색어는 띄어쓰기로 나뉜 조건이고, 모든 조건을 만족하는 아이템만 나온다.
 *  글자              영어 id 나 이름에 들어 있는 글자 (대소문자 무시)
 *  id:X              딱 그 아이템
 *  ingredient:X      X 를 만드는 데 들어가는 재료 아이템들
 *  use:X             X 를 재료로 쓰는 (X 로 만드는) 아이템들
 *  tag:T             태그 (food, weapon, ammo, block, bag, part, part:head, tool:axe, 작은 분류 id …)
 *  part:슬롯 tool:종류 station:작업대 cat:분류   위 tag 의 줄임말 (station 은 그 작업대에서 만드는 아이템)
 * X 는 영어 id, 숫자 id, 이름 어느 것이든 된다.
 */
import { baseOf } from './batch';
import { ITEMS } from './itemRegistry';
import { itemByKey, itemKey } from './itemKeys';
import { ITEM_SUBS, itemBig, itemSubs } from './itemCategories';
import { RECIPES } from './recipes';
import { PARTS, TOOL_KINDS } from './toolParts';
import './content/recipes';
import './content/parts';

const OPS = new Set(['id', 'ingredient', 'use', 'tag', 'part', 'tool', 'station', 'cat']);

export interface Query {
  terms: string[];
  ops: { op: string; value: string }[];
}

export function parseQuery(text: string): Query {
  const q: Query = { terms: [], ops: [] };
  for (const raw of text.trim().toLowerCase().split(/\s+/)) {
    if (!raw) continue;
    const i = raw.indexOf(':');
    if (i > 0 && i < raw.length - 1 && OPS.has(raw.slice(0, i))) q.ops.push({ op: raw.slice(0, i), value: raw.slice(i + 1) });
    else q.terms.push(raw);
  }
  return q;
}

export const isEmptyQuery = (q: Query): boolean => q.terms.length === 0 && q.ops.length === 0;

/** 영어 id, 숫자 id, 이름으로 아이템을 찾는다. 정확히 맞는 것이 있으면 그것만, 없으면 글자가 들어 있는 것들 */
export function resolveItems(value: string): number[] {
  const v = value.trim().toLowerCase();
  if (!v) return [];
  const exact = itemByKey(v);
  if (exact !== undefined) return [exact];
  if (/^\d+$/.test(v) && ITEMS[Number(v)]) return [Number(v)];
  const all = Object.keys(ITEMS).map(Number).filter((i) => ITEMS[i]);
  const named = all.filter((i) => ITEMS[i].name === value.trim());
  if (named.length) return named;
  return all.filter((i) => itemKey(i).includes(v) || ITEMS[i].name.toLowerCase().includes(v));
}

let tagCache: Map<number, Set<string>> | null = null;

/** 아이템의 태그들 */
export function itemTags(id: number): Set<string> {
  if (!tagCache) tagCache = new Map();
  const hit = tagCache.get(id);
  if (hit) return hit;
  const d = ITEMS[id];
  const t = new Set<string>();
  if (d) {
    for (const s of itemSubs(id)) t.add(s);
    t.add(itemBig(id));
    t.add(d.kind);
    if (d.tool) t.add(`tool:${d.tool}`);
    if (d.weapon) {
      t.add('weapon');
      t.add(d.weapon.kind);
    }
    if (d.food) t.add('food');
    if (d.fluidCap) t.add('water');
    if (d.block !== undefined) t.add('block');
    if (d.kind === 'container') t.add('bag');
    if (d.instance) t.add('instance');
    if (d.unit) t.add('unit');
    if (PARTS[id]) {
      t.add('part');
      t.add(`part:${PARTS[id].slot}`);
    }
    if (TOOL_KINDS[id]) t.add('assembled');
    if (Object.values(ITEMS).some((w) => w?.weapon?.ammo === id)) t.add('ammo');
  }
  tagCache.set(id, t);
  return t;
}

/** X 를 만드는 데 들어가는 재료 */
function ingredientsOf(x: number): Set<number> {
  const out = new Set<number>();
  for (const r of RECIPES) if (r.output[0] === x) for (const [i] of r.inputs) out.add(i);
  if (TOOL_KINDS[x]) for (const k of Object.keys(PARTS)) out.add(Number(k)); // 도구는 부품 재료로 조립한다
  const w = ITEMS[x]?.weapon;
  if (w?.ammo !== undefined) out.add(w.ammo);
  return out;
}

/** X 를 재료로 쓰는 아이템 */
function usesOf(x: number): Set<number> {
  const out = new Set<number>();
  for (const r of RECIPES) if (r.inputs.some(([i]) => i === x)) out.add(r.output[0]);
  if (PARTS[x]) for (const k of Object.keys(TOOL_KINDS)) out.add(Number(k));
  for (const d of Object.values(ITEMS)) if (d?.weapon?.ammo === x) out.add(d.id);
  return out;
}

/** 이 검색어를 만족하는 아이템 id 를 판별하는 함수를 만든다 (조건마다 한 번만 계산한다) */
export function compileQuery(q: Query): (id: number) => boolean {
  const checks: ((id: number) => boolean)[] = [];
  for (const term of q.terms) checks.push((id) => itemKey(id).includes(term) || (ITEMS[id]?.name.toLowerCase().includes(term) ?? false));
  for (const { op, value } of q.ops) {
    if (op === 'id') {
      const set = new Set(resolveItems(value));
      checks.push((id) => set.has(id));
    } else if (op === 'ingredient' || op === 'use') {
      const set = new Set<number>();
      for (const x of resolveItems(value)) for (const i of (op === 'ingredient' ? ingredientsOf(x) : usesOf(x))) set.add(i);
      checks.push((id) => set.has(id));
    } else if (op === 'station') {
      const set = new Set(RECIPES.filter((r) => r.station === value).map((r) => r.output[0]));
      checks.push((id) => set.has(id));
    } else if (op === 'part' || op === 'tool') checks.push((id) => itemTags(id).has(`${op}:${value}`));
    else if (op === 'cat') checks.push((id) => itemTags(id).has(value) || ITEM_SUBS.some((s) => s.id === value && itemSubs(id).includes(s.id)));
    else checks.push((id) => itemTags(id).has(value) || [...itemTags(id)].some((t) => t.startsWith(`${value}:`)));
  }
  return (id) => checks.every((c) => c(baseOf(id)));
}

/** 검색어 글자로 한 번에 */
export const matcher = (text: string): ((id: number) => boolean) => compileQuery(parseQuery(text));
