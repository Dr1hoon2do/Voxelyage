/**
 * 아이템과 인벤토리 (좀보이드식 무게 소지).
 *  - 모든 아이템은 질량(kg)을 가지고, 종류 수와 상관없이 무게에 비례해 짐이 된다.
 *  - 가방은 용량(담을 수 있는 실제 질량)과 '무게 감소율'을 가진다. 착용한 가방 안의 물건은
 *    (1 - 감소율)만큼만 몸에 부담이 된다. 착용하지 않은 가방은 전부 그대로 무겁다.
 *  - 짐이 무거우면 걷는 속도와 점프가 줄고, 한 칸을 놓으려면 정해진 개수의 재료가 필요하다.
 *  - 아이템 질량은 게임 규모에 맞춘 값이다. 흙·돌은 한 칸이 2개(약 36kg)로, 현실의 1.5톤이 아니다.
 */
import { CONFIG } from '../core/config';
import './content/items'; // 아이템 정의를 레지스트리에 올린다
import { Item } from './content/itemIds';
import { ITEMS, ITEM_FOR_BLOCK, defineItem, type ItemDef } from './itemRegistry';
import type { ToolClass } from '../world/materials';
import type { WorldClock } from '../systems/worldClock';
import { baseOf, batchKey, isBatchKey, stampOf } from './batch';
import { itemLabel } from './freshness';
import { ItemStore, instanceMark, isInstanceKey, type ItemInstance } from './itemInstances';

export { ITEMS, ITEM_FOR_BLOCK, Item, defineItem };
export type { ItemDef };


export type Contents = Record<number, number>;
export interface Bag {
  item: number;
  contents: Contents;
  worn: boolean;
  /** 보존통: 마지막으로 시간을 맞춘 게임 시간 수와 아직 반영하지 못한 소수 부분 (SpoilageSystem) */
  at?: number;
  slow?: number;
}

/** 같은 곳에 들어갈 수 있는지 시험할 때 쓰는 복사 */
const clone = (c: Contents): Contents => ({ ...c });

export class Inventory {
  /** 월드 시계. 있으면 유통기한이 있는 아이템을 담을 때 '만든 시각'(지금)을 적는다. 저장되지 않는다 */
  clock: WorldClock | null = null;
  /** 크리에이티브: 무게 제한이 없다 (Sim 이 매번 맞춰 준다. 저장하지 않는다) */
  creative = false;
  pockets: Contents = {};
  bags: Bag[] = [];
  /**
   * 장비 칸: 왼손, 오른손, 등. 값은 아이템 키 (0 = 비어 있음, -1 = 다른 손의 양손 도구가 두 손을 쓰는 중).
   * 장비한 아이템도 가방 안에 그대로 있고, 칸은 그 키를 가리킬 뿐이다.
   */
  slots: { left: number; right: number; back: number } = { left: 0, right: 0, back: 0 };
  /** 등에서 꺼내 든 도구의 키 (0 = 없음): 다른 것을 들면 이 도구는 등으로 돌아간다 */
  backOrigin = 0;
  /** 지금 쓰는 손 (held 가 가리키는 손) */
  active: 'left' | 'right' = 'right';

  /** 손에 든 아이템 (0 = 맨손). 개별 아이템이면 그 고유 키. 쓰는 손의 칸이다 */
  get held(): number {
    const v = this.slots[this.active];
    if (v > 0) return v;
    if (v === -1) return this.slots[this.active === 'left' ? 'right' : 'left'];
    return 0;
  }
  set held(v: number) {
    const a = this.active, o = a === 'left' ? 'right' : 'left';
    const two = this.twoHandSlot();
    if (two) {
      this.slots.left = this.slots.right = 0;
      this.active = two;
      this.slots[two] = v > 0 && v !== -1 ? v : 0;
      if (v > 0 && (ITEMS[baseOf(v)]?.hands ?? 1) === 2) this.slots[two === 'left' ? 'right' : 'left'] = -1;
      return;
    }
    this.slots[a] = v > 0 ? v : 0;
    if (v > 0 && (ITEMS[baseOf(v)]?.hands ?? 1) === 2) this.slots[o] = -1;
  }

  /** 양손 도구를 든 손 (없으면 null) */
  twoHandSlot(): 'left' | 'right' | null {
    if (this.slots.right === -1 && this.slots.left > 0) return 'left';
    if (this.slots.left === -1 && this.slots.right > 0) return 'right';
    return null;
  }
  /** 개별 아이템(도구, 물통)의 부품·내구도·담긴 양. Sim 에 붙이면 Sim 의 것을 쓴다 (attach) */
  store = new ItemStore();

  /* ---------------- 무게 ---------------- */
  /** 키 하나(1개)의 질량 (개별 아이템은 담긴 액체까지) */
  keyMass(key: number): number {
    return isInstanceKey(key) ? this.store.massOf(key) : ITEMS[key].mass;
  }
  private massOf(c: Contents): number {
    let m = 0;
    for (const k in c) m += this.keyMass(Number(k)) * c[k];
    return m;
  }
  pocketsMass(): number {
    return this.massOf(this.pockets);
  }
  bagContentsMass(b: Bag): number {
    return this.massOf(b.contents);
  }
  worn(): Bag | undefined {
    return this.bags.find((b) => b.worn);
  }

  /** 가방 감소율을 빼지 않은 실제 짐 무게(kg). 구조물을 누르는 하중 계산용 */
  totalMass(): number {
    let w = this.pocketsMass();
    for (const b of this.bags) w += ITEMS[b.item].mass + this.bagContentsMass(b);
    return w;
  }

  /** 장비 칸(왼손, 오른손, 등)에 든 도구의 키들 */
  equippedTools(): number[] {
    const out: number[] = [];
    for (const k of [this.slots.left, this.slots.right, this.slots.back]) if (k > 0 && ITEMS[baseOf(k)]?.kind === 'tool' && this.count(k) > 0) out.push(k);
    return out;
  }

  /** 몸이 느끼는 총 무게(kg): 메고 있는 가방 안은 감소율만큼, 장비한 도구와 배낭은 절반만 느낀다 */
  effectiveWeight(): number {
    const F = CONFIG.inventory.equipFactor;
    let w = this.pocketsMass();
    for (const b of this.bags) {
      const d = ITEMS[b.item];
      const inner = this.bagContentsMass(b);
      w += b.worn ? d.mass * F + inner * (1 - (d.reduction ?? 0)) : d.mass + inner;
    }
    for (const k of this.equippedTools()) w -= this.keyMass(k) * (1 - F);
    return w;
  }

  /** 편하게 들 수 있는 무게 (kg): 맨몸 기준에 메고 있는 배낭만큼 더한다 */
  carryLimit(): number {
    const w = this.worn();
    return CONFIG.inventory.base + (w ? ITEMS[w.item].carryBonus ?? 0 : 0);
  }

  /** 더는 못 드는 무게 (kg) */
  hardLimit(): number {
    if (this.creative) return Infinity;
    return this.carryLimit() * CONFIG.inventory.hardCap;
  }

  /** 짐 단계: 0 편함, 1 무거움(-20%), 2 아주 무거움(-50%, 달리기·점프 불가), 3 짓눌림(-75%, 체력이 깎임) */
  overloadTier(): 0 | 1 | 2 | 3 {
    if (this.creative) return 0;
    const C = CONFIG.inventory;
    const w = this.effectiveWeight(), lim = this.carryLimit();
    if (w > lim * C.tier3) return 3;
    if (w > lim * C.tier2) return 2;
    if (w > lim * C.tier1) return 1;
    return 0;
  }

  /** 짐 때문에 줄어드는 속도 배율 */
  speedMul(): number {
    return CONFIG.inventory.speed[this.overloadTier()];
  }
  jumpMul(): number {
    return Math.max(0.5, 0.5 + 0.5 * this.speedMul());
  }

  /* ---------------- 담기 ---------------- */
  private containers(prefer: 'pockets' | 'bag'): { cap: number; contents: Contents }[] {
    const list: { cap: number; contents: Contents }[] = [];
    const pockets = { cap: Infinity, contents: this.pockets };
    const w = this.worn();
    const bagC = w ? { cap: Infinity, contents: w.contents } : null;
    if (prefer === 'bag') {
      if (bagC) list.push(bagC);
      list.push(pockets);
    } else {
      list.push(pockets);
      if (bagC) list.push(bagC);
    }
    for (const b of this.bags) if (!b.worn) list.push({ cap: ITEMS[b.item].capacity ?? 0, contents: b.contents });
    return list;
  }

  /** 상하는 음식은 보존통(통 등)을 먼저 쓴다 */
  private containersFor(d: { shelfLife?: number; kind: string }): { cap: number; contents: Contents }[] {
    const base = this.containers(d.kind === 'tool' ? 'pockets' : 'bag');
    if (!d.shelfLife) return base;
    const keep: { cap: number; contents: Contents }[] = [];
    for (const b of this.bags) if ((ITEMS[b.item].preserve ?? 1) > 1) keep.push({ cap: ITEMS[b.item].capacity ?? 0, contents: b.contents });
    return [...keep, ...base.filter((c) => !keep.includes(c) && !keep.some((k) => k.contents === c.contents))];
  }

  /** 이 아이템을 몇 개까지 더 담을 수 있나 */
  room(item: number): number {
    return this.hardRoom(this.keyMass(item), this.worn() ? 1 - (ITEMS[this.worn()!.item].reduction ?? 0) : 1);
  }

  /** 더는 못 드는 무게까지 질량 m(몸이 느끼는 배율 f)인 것을 몇 개 더 들 수 있나 */
  private hardRoom(m: number, f: number): number {
    const per = m * f;
    if (per <= 0) return 1e9;
    return Math.max(0, Math.floor((this.hardLimit() - this.effectiveWeight() + 1e-9) / per));
  }

  /** 가능한 만큼 담고 담은 개수를 돌려준다. 도구는 주머니, 재료는 착용한 가방을 먼저 쓴다 */
  add(item: number, units: number): number {
    const d = ITEMS[item];
    if (d.kind === 'container') {
      this.bags.push({ item, contents: {}, worn: d.reduction !== undefined && !this.worn() }); // 통 같은 가방은 몸에 매지 않는다
      return 1;
    }
    // 개별 아이템은 하나씩 새로 만들어(기본 부품) 고유 키로 담는다. 못 담으면 만든 것을 버린다
    if (d.instance && !isInstanceKey(item)) {
      let made = 0;
      for (let i = 0; i < units; i++) {
        const inst = this.store.createDefault(item);
        if (this.add(inst.key, 1) < 1) {
          this.store.delete(inst.key);
          break;
        }
        made++;
      }
      return made;
    }
    // 유통기한이 있는 새 아이템은 만든 시각을 키에 적는다 (이미 배치 키면 그대로: 줍기·거래로 옮겨도 나이가 이어진다)
    const key = !isBatchKey(item) && d.shelfLife && this.clock ? batchKey(item, this.clock.hourStamp) : item;
    let left = units;
    const unitMass = this.keyMass(item);
    for (const c of this.containersFor(d)) {
      if (left <= 0) break;
      const wornBag = this.worn();
      const f = wornBag && c.contents === wornBag.contents ? 1 - (ITEMS[wornBag.item].reduction ?? 0) : 1;
      const fit = Math.min(left, Math.max(0, Math.floor((c.cap - this.massOf(c.contents) + 1e-9) / unitMass)), this.hardRoom(unitMass, f));
      if (fit > 0) {
        c.contents[key] = (c.contents[key] ?? 0) + fit;
        left -= fit;
      }
    }
    return units - left;
  }

  /** 여러 아이템이 모두 들어가면 담고 true, 하나라도 안 들어가면 아무것도 바꾸지 않고 false */
  addAll(list: [number, number][]): boolean {
    const snap = this.snapshot();
    const mark = instanceMark();
    for (const [item, units] of list) {
      if (this.add(item, units) < units) {
        this.restore(snap);
        this.store.deleteSince(mark); // 담기를 시험하다 만든 개별 아이템은 버린다
        return false;
      }
    }
    return true;
  }

  fitsAll(list: [number, number][]): boolean {
    const snap = this.snapshot();
    const mark = instanceMark();
    const ok = list.every(([item, units]) => this.add(item, units) >= units);
    this.restore(snap);
    this.store.deleteSince(mark);
    return ok;
  }

  /** 기본 id 로 물으면 만든 시각이 다른 더미를 모두 합치고, 배치 키로 물으면 그 더미만 센다 */
  count(item: number): number {
    if (isBatchKey(item)) return this.countExact(item);
    let n = 0;
    const scan = (c: Contents) => {
      for (const k in c) if (baseOf(Number(k)) === item) n += c[k];
    };
    scan(this.pockets);
    for (const b of this.bags) scan(b.contents);
    return n;
  }
  private countExact(key: number): number {
    let n = this.pockets[key] ?? 0;
    for (const b of this.bags) n += b.contents[key] ?? 0;
    return n;
  }

  /** 이 기본 id 를 담고 있는 키들, 오래된(상하기 쉬운) 것부터 */
  keysOf(base: number): number[] {
    const set = new Set<number>();
    const scan = (c: Contents) => {
      for (const k in c) if (c[k] > 0 && baseOf(Number(k)) === base) set.add(Number(k));
    };
    scan(this.pockets);
    for (const b of this.bags) scan(b.contents);
    return [...set].sort((a, b) => stampOf(a) - stampOf(b));
  }

  /** 모든 칸에서 키 from 의 더미를 키 to 로 바꾼다 (상한 음식 → 썩은 음식 등). 바꾼 개수 */
  convert(from: number, to: number): number {
    let n = 0;
    const one = (c: Contents) => {
      const v = c[from];
      if (!v) return;
      delete c[from];
      c[to] = (c[to] ?? 0) + v;
      n += v;
      for (const sl of ['left', 'right', 'back'] as const) if (this.slots[sl] === from) this.slots[sl] = to;
    };
    one(this.pockets);
    for (const b of this.bags) one(b.contents);
    return n;
  }
  has(item: number, units = 1): boolean {
    if (ITEMS[item].kind === 'container') return this.bags.some((b) => b.item === item);
    return this.count(item) >= units;
  }

  /** 모두 있으면 꺼내고 true (없으면 아무것도 바꾸지 않는다) */
  remove(item: number, units: number): boolean {
    if (this.count(item) < units) return false;
    let left = units;
    const takeFrom = (c: Contents, key: number) => {
      const have = c[key] ?? 0;
      const t = Math.min(have, left);
      if (t > 0) {
        c[key] = have - t;
        if (c[key] === 0) delete c[key];
        left -= t;
      }
    };
    // 기본 id 로 꺼내면 오래된 더미부터 쓴다
    const keys = isBatchKey(item) ? [item] : this.keysOf(item);
    for (const key of keys) {
      // 가방 쪽부터 비워 무게 부담을 먼저 줄인다
      for (const b of this.bags) takeFrom(b.contents, key);
      takeFrom(this.pockets, key);
    }
    this.cleanSlots();
    return true;
  }

  /* ---------------- 장비 ---------------- */
  /** 가진 것이 없어진 장비 칸을 비운다 */
  cleanSlots(): void {
    const S = this.slots;
    for (const sl of ['left', 'right', 'back'] as const) if (S[sl] > 0 && this.count(S[sl]) === 0) S[sl] = 0;
    if (this.backOrigin > 0 && S.left !== this.backOrigin && S.right !== this.backOrigin) this.backOrigin = 0;
    if (S.left === -1 && !(S.right > 0)) S.left = 0;
    if (S.right === -1 && !(S.left > 0)) S.right = 0;
  }

  /** 이 키가 놓인 장비 칸 (없으면 null) */
  slotOf(key: number): 'left' | 'right' | 'back' | null {
    for (const sl of ['left', 'right', 'back'] as const) if (this.slots[sl] === key) return sl;
    return null;
  }

  /**
   * 아이템을 장비 칸에 올린다. 양손 도구는 두 손을 다 쓴다.
   * 이미 들고 있던 도구는 가방 쪽으로 돌아가고, 등에 있던 도구를 꺼내 든 경우에는 그 자리(등)로 간다.
   */
  equip(slot: 'left' | 'right' | 'back', key: number): boolean {
    if (key <= 0 || this.count(key) < 1) return false;
    const d = ITEMS[baseOf(key)];
    if (!d || d.kind === 'container') return false;
    const S = this.slots;
    const from = this.slotOf(key);
    if (slot === 'back') {
      if (d.kind !== 'tool') return false;
      const old = S.back;
      if (from === 'left' || from === 'right') {
        this.unequip(from);
        S.back = key;
        if (old > 0 && this.count(old) > 0) this.equip(from, old); // 맞바꾼다
      } else S.back = key;
      return true;
    }
    const fromBack = from === 'back';
    const prev = [S.left, S.right].filter((k) => k > 0 && k !== key);
    if (from === 'left' || from === 'right') this.unequip(from);
    if (fromBack) S.back = 0;
    this.active = slot;
    const other = slot === 'left' ? 'right' : 'left';
    const hands = d.hands ?? 1;
    // 자리 비우기
    if (this.twoHandSlot()) S.left = S.right = 0;
    if (hands === 2) {
      S.left = S.right = 0;
      S[slot] = key;
      S[other] = -1;
    } else {
      if (S[slot] > 0) prev.push(S[slot]);
      S[slot] = key;
    }
    if (fromBack) {
      // 등에서 꺼내 들었으면, 들고 있던 도구는 등으로
      const tool = prev.find((k) => ITEMS[baseOf(k)]?.kind === 'tool' && k !== key && this.count(k) > 0);
      if (tool) S.back = tool;
      this.backOrigin = key;
    } else if (this.backOrigin > 0 && prev.includes(this.backOrigin) && !S.back && this.count(this.backOrigin) > 0) {
      // 등에서 꺼내 든 도구를 두고 다른 것을 들면, 그 도구는 다시 등으로 돌아간다 (등이 비어 있을 때)
      S.back = this.backOrigin;
      this.backOrigin = 0;
    }
    return true;
  }

  /** 칸을 비운다 (물건은 가방에 그대로). 양손 도구면 두 손이 다 빈다 */
  unequip(slot: 'left' | 'right' | 'back'): void {
    const S = this.slots;
    if (slot !== 'back' && S[slot] === this.backOrigin) this.backOrigin = 0;
    if (slot === 'back') {
      S.back = 0;
      return;
    }
    const other = slot === 'left' ? 'right' : 'left';
    if (S[slot] === -1) S[other] = 0;
    if (S[other] === -1) S[other] = 0;
    S[slot] = 0;
  }

  /** 화면의 칸 단추를 눌렀다: 손이면 그 손을 쓰고, 등이면 쓰는 손과 맞바꾼다 */
  quickSlot(slot: 'left' | 'right' | 'back'): void {
    if (slot !== 'back') {
      const two = this.twoHandSlot();
      this.active = two ?? slot;
      return;
    }
    const key = this.slots.back;
    if (key > 0) this.equip(this.twoHandSlot() ?? this.active, key);
    else {
      const h = this.held; // 등이 비어 있으면 쓰는 손의 도구를 등에 건다
      if (h > 0 && ITEMS[baseOf(h)]?.kind === 'tool') {
        const t = this.twoHandSlot() ?? this.active;
        this.unequip(t);
        this.slots.back = h;
        if (h === this.backOrigin) this.backOrigin = 0;
      }
    }
  }

  /* ---------------- 가방 착용 ---------------- */
  wear(index: number): void {
    this.bags.forEach((b, i) => (b.worn = i === index));
  }
  unwear(): void {
    for (const b of this.bags) b.worn = false;
  }

  /** 가방 안 → 주머니 등으로 옮기기 (UI): 이동처가 가득 차면 아무것도 안 한다 */
  move(item: number, units: number, from: 'pockets' | number, to: 'pockets' | number): boolean {
    const src = from === 'pockets' ? this.pockets : this.bags[from]?.contents;
    const dstBag = to === 'pockets' ? null : this.bags[to];
    const dst = to === 'pockets' ? this.pockets : dstBag?.contents;
    if (!src || !dst || (src[item] ?? 0) < units) return false;
    const cap = to === 'pockets' || dstBag!.worn ? Infinity : ITEMS[dstBag!.item].capacity ?? 0;
    if (this.massOf(dst) + this.keyMass(item) * units > cap + 1e-9) return false;
    src[item] -= units;
    if (src[item] === 0) delete src[item];
    dst[item] = (dst[item] ?? 0) + units;
    return true;
  }

  /* ---------------- 보기 ---------------- */
  /** 손에 들 수 있는 아이템(도구, 재료)을 id 순서로 */
  holdable(): number[] {
    const set = new Set<number>();
    const scan = (c: Contents) => {
      for (const k in c) if (ITEMS[k].kind !== 'container' && c[k] > 0) set.add(Number(k));
    };
    scan(this.pockets);
    for (const b of this.bags) scan(b.contents);
    // 종류(기본 id) 순서로, 같은 종류 안에서는 키 순서로
    return [...set].sort((a, b) => baseOf(a) - baseOf(b) || a - b);
  }

  /** 손에 든 것의 실제 키: held 가 개별 아이템의 기본 id 이면 가진 것 중 하나를 고른다. 없으면 0 */
  heldKey(): number {
    const h = this.held;
    if (!h) return 0;
    if (!isInstanceKey(h) && ITEMS[h]?.instance) return this.keysOf(h)[0] ?? 0;
    return this.count(h) > 0 ? h : 0;
  }

  /** 손에 든 도구 (없으면 맨손). 개별 도구면 그 부품에서 계산한 피해와 내구 정보를 함께 돌려준다 */
  tool(): { cls: ToolClass; quality: number; damage?: number; instance?: ItemInstance } {
    const key = this.heldKey();
    const d = key ? ITEMS[key] : undefined;
    if (d && d.kind === 'tool' && this.has(d.id)) {
      const inst = isInstanceKey(key) ? this.store.get(key) : undefined;
      if (inst) return { cls: d.tool!, quality: 1, damage: inst.damage, instance: inst };
      return { cls: d.tool!, quality: d.quality ?? 1 };
    }
    return { cls: 'hand', quality: 1 };
  }

  /** 표시 이름: 신선도, 개별 도구면 내구도 */
  labelOf(key: number, nowHour: number | null): string {
    const base = itemLabel(key, nowHour);
    const r = isInstanceKey(key) ? this.store.durabilityRatio(key) : null;
    const fl = isInstanceKey(key) ? this.store.get(key)?.fluid : undefined;
    if (fl && fl.ml >= 1) return `${base} (${fl.kind === 'salt' ? '바닷물' : '물'} ${Math.round(fl.ml)}ml)`;
    return r === null ? base : `${base} (내구 ${Math.round(r * 100)}%)`;
  }

  /** 개별 도구를 없앤다 (부서졌을 때): 인벤토리에서 빼고 저장소에서도 지운다 */
  destroy(key: number): void {
    if (!isInstanceKey(key)) return;
    this.remove(key, 1);
    this.store.delete(key);
    this.cleanSlots();
  }

  /** 모든 칸의 키 (중복 없이) */
  allKeys(): number[] {
    const set = new Set<number>();
    const scan = (c: Contents) => {
      for (const k in c) if (c[k] > 0) set.add(Number(k));
    };
    scan(this.pockets);
    for (const b of this.bags) scan(b.contents);
    return [...set];
  }

  /**
   * 개별 아이템 저장소를 바꾼다 (Sim 에 붙일 때). 지금 들고 있는 개별 아이템 데이터를 새 저장소로 옮기고,
   * 개별 아이템이어야 하는데 기본 id 로 들어 있는 것(이전 저장)은 새 개별 아이템으로 바꾼다.
   */
  attach(store: ItemStore): void {
    if (store !== this.store) {
      for (const k of this.allKeys()) {
        if (!isInstanceKey(k)) continue;
        const inst = this.store.get(k);
        if (inst) store.adopt(inst);
      }
      this.store = store;
    }
    this.normalize();
  }

  /** 기본 id 로 들어 있는 개별 아이템(이전 저장의 도구)을 새 개별 아이템으로 바꾼다 */
  normalize(): void {
    const fix = (c: Contents) => {
      for (const k of Object.keys(c)) {
        const key = Number(k);
        if (isBatchKey(key) || !ITEMS[key]?.instance || !(c[key] > 0)) continue;
        const n = c[key];
        delete c[key];
        let first = 0;
        for (let i = 0; i < n; i++) {
          const inst = this.store.createDefault(key);
          c[inst.key] = 1;
          if (!first) first = inst.key;
        }
        if (this.held === key) this.held = first;
      }
    };
    fix(this.pockets);
    for (const b of this.bags) fix(b.contents);
    // 손에 든 것이 개별 아이템의 기본 id 이면 가진 것의 고유 키로 바꾼다 (이전 저장, 테스트)
    if (this.held && !isInstanceKey(this.held) && ITEMS[this.held]?.instance) {
      const k = this.keysOf(this.held)[0];
      if (k) this.held = k;
    }
  }

  /* ---------------- 저장 ---------------- */
  snapshot(): { pockets: Contents; bags: Bag[]; held: number; slots?: { left: number; right: number; back: number }; active?: 'left' | 'right'; backOrigin?: number } {
    return {
      pockets: clone(this.pockets),
      bags: this.bags.map((b) => ({ item: b.item, contents: clone(b.contents), worn: b.worn, at: b.at, slow: b.slow })),
      held: this.held,
      slots: { ...this.slots },
      active: this.active,
      backOrigin: this.backOrigin,
    };
  }
  restore(s: { pockets: Contents; bags: Bag[]; held: number; slots?: { left: number; right: number; back: number }; active?: 'left' | 'right'; backOrigin?: number }): void {
    this.pockets = clone(s.pockets);
    this.bags = s.bags.map((b) => ({ item: b.item, contents: clone(b.contents), worn: b.worn, at: b.at, slow: b.slow }));
    this.slots = s.slots ? { ...s.slots } : { left: 0, right: 0, back: 0 };
    this.active = s.active ?? 'right';
    this.backOrigin = s.backOrigin ?? 0;
    if (!s.slots) this.held = s.held;
  }
  static from(s: { pockets: Contents; bags: Bag[]; held: number; slots?: { left: number; right: number; back: number }; active?: 'left' | 'right'; backOrigin?: number }, store?: ItemStore): Inventory {
    const inv = new Inventory();
    if (store) inv.store = store;
    inv.restore(s);
    inv.normalize();
    return inv;
  }
}

/** 새 게임 시작 키트: 도구 셋과 빈 배낭 (재료는 직접 캐서 모은다) */
/** 맨손 시작 (월드 생성 v2): 아무것도 들지 않는다 */
export function emptyKit(clock: WorldClock | null = null): Inventory {
  const inv = new Inventory();
  inv.clock = clock;
  return inv;
}

export function starterKit(clock: WorldClock | null = null): Inventory {
  const inv = new Inventory();
  inv.clock = clock;
  inv.add(Item.Backpack, 1);
  inv.add(Item.Shovel, 1);
  inv.add(Item.Axe, 1);
  inv.add(Item.Pickaxe, 1);
  inv.held = inv.keysOf(Item.Axe)[0]; // 손에는 고유 키로 든다
  return inv;
}

/** 새 게임에서 시작 키트에 더해 주는 보급품: 낚싯대, 첫 이틀을 버틸 식량, 약간의 금화 */
export function provisions(inv: Inventory): void {
  inv.add(Item.FishingRod, 1);
  inv.add(Item.SmokedFish, 4);
  inv.add(Item.Coin, 60);
}
