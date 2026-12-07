/**
 * BlockStateSystem — 내용물이 있는 설치 블록(화덕, 건조대, 물통 …)의 상태를 다룬다.
 * 블록 정의(world/blockStates.ts)에 따라 상태를 만들고, 플레이어와 칸 사이에 물건을 옮기고, 블록이 부서지면 내용물을 떨어뜨린다.
 * 상태는 블록이 있는 World(월드 또는 선박 몸체)에 붙어 있어서 블록과 함께 옮겨 다닌다. 갱신(타이머)은 이 시스템이 맡는다.
 */
import { CONFIG } from '../core/config';
import { baseOf } from '../gameplay/batch';
import { COOK } from '../gameplay/content/cooking';
import { ITEMS } from '../gameplay/items';
import { isInstanceKey } from '../gameplay/itemInstances';
import type { PlayerState } from '../player';
import type { Ship } from '../ships/ship';
import type { Sim, Target } from '../sim';
import { blockStateDef, newBlockState, type BlockState, type BlockStateDef, type BlockStateSnapshot, type SlotContents } from '../world/blockStates';
import type { World } from '../world/world';
import { BLOCK_BASE, Block } from '../world/blocks';
import { workstationOf, type WorkCtx } from '../world/workstations';

/** 창을 열고 물건을 옮길 수 있는 거리 (m) */
export const CONTAINER_REACH = 5.5;

export interface SlotView {
  name: string;
  label: string;
  capacity: number;
  used: number;
  items: { key: number; label: string; n: number; mass: number }[];
  /** 내 가방에서 이 칸에 넣을 수 있는 것 */
  candidates: { key: number; label: string; n: number }[];
}

export interface ContainerView {
  title: string;
  /** 작업대 상태 글 (불, 물 모은 양 …) */
  status: string;
  actions: { id: string; label: string; why: string | null }[];
  slots: SlotView[];
}

export interface TransferResult {
  ok: boolean;
  text: string;
  moved: number;
}

export type Place = { kind: 'world' | 'ship'; ship?: Ship; x: number; y: number; z: number };

export class BlockStateSystem {
  constructor(private readonly sim: Sim) {}

  private bodyOf(t: Place): World {
    return t.kind === 'ship' ? t.ship!.body : this.sim.world;
  }

  /** 칸의 월드 좌표 (거리 판정용) */
  private worldPos(t: Place): { x: number; y: number; z: number } {
    if (t.kind === 'ship') return t.ship!.localToWorld(t.x + 0.5, t.y + 0.5, t.z + 0.5, { x: 0, y: 0, z: 0 });
    return { x: t.x + 0.5, y: t.y + 0.5, z: t.z + 0.5 };
  }

  inReach(p: PlayerState, t: Place): boolean {
    const w = this.worldPos(t);
    return Math.hypot(w.x - p.x, w.y - (p.y + 1), w.z - p.z) <= CONTAINER_REACH;
  }

  /** 이 칸의 블록이 상태를 가지는 블록이면 그 정의 */
  defAt(t: Place): BlockStateDef | undefined {
    return blockStateDef(this.bodyOf(t).getBlock(t.x, t.y, t.z));
  }

  /**
   * 이어 붙은 수레 상자는 한 덩어리로 센다: 칸 수 x 50kg 를 같이 쓴다.
   * 덩어리의 칸들을 (y, z, x) 순으로 돌려준다. 앞의 것이 '대표 칸'이라 새 짐은 거기에 쌓인다. 수레 상자가 아니면 그 칸 하나.
   */
  groupOf(t: Place): Place[] {
    const body = this.bodyOf(t);
    if (BLOCK_BASE[body.getBlock(t.x, t.y, t.z)] !== Block.CartBox) return [t];
    const seen = new Set<string>([`${t.x},${t.y},${t.z}`]);
    const cells: Place[] = [t];
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
        const x = c.x + dx, y = c.y + dy, z = c.z + dz;
        const k = `${x},${y},${z}`;
        if (seen.has(k) || BLOCK_BASE[body.getBlock(x, y, z)] !== Block.CartBox) continue;
        seen.add(k);
        cells.push({ kind: t.kind, ship: t.ship, x, y, z });
      }
    }
    return cells.sort((a, b) => a.y - b.y || a.z - b.z || a.x - b.x);
  }

  /** 칸의 상태. 없으면 만든다 (정의가 있는 블록일 때). 블록이 바뀐 낡은 상태는 버린다 */
  stateAt(t: Place, create = true): BlockState | undefined {
    const body = this.bodyOf(t);
    const def = blockStateDef(body.getBlock(t.x, t.y, t.z));
    let s = body.stateAt(t.x, t.y, t.z);
    if (s && (!def || s.kind !== def.block)) {
      body.takeState(t.x, t.y, t.z);
      s = undefined;
    }
    if (!s && def && create) {
      s = newBlockState(def);
      body.setState(t.x, t.y, t.z, s);
    }
    return s;
  }

  private mass(c: SlotContents): number {
    let m = 0;
    for (const k in c) m += (isInstanceKey(Number(k)) ? this.sim.items.massOf(Number(k)) : ITEMS[k].mass) * c[k];
    return m;
  }
  private unitMass(key: number): number {
    return isInstanceKey(key) ? this.sim.items.massOf(key) : ITEMS[key].mass;
  }

  /** 창에 보여 줄 내용. 멀리 있거나 상태를 가진 블록이 아니면 null */
  view(p: PlayerState, t: Place): ContainerView | null {
    const def = this.defAt(t);
    if (!def || !this.inReach(p, t)) return null;
    const group = this.groupOf(t);
    const states = group.map((g) => this.stateAt(g)!);
    const state = states[0];
    const inv = this.sim.inventoryOf(p);
    const hour = this.sim.clock.hourStamp;
    const ws = workstationOf(this.bodyOf(t).getBlock(t.x, t.y, t.z));
    const ctx = this.ctx(group[0], state, 0, 0);
    return {
      title: group.length > 1 ? `${def.title} (${group.length}칸 이어 붙음)` : def.title,
      status: ws?.status?.(ctx) ?? '',
      actions: (ws?.actions ?? []).map((a) => ({ id: a.id, label: a.label, why: a.can?.(ctx, p) ?? null })),
      slots: def.slots.map((sd) => {
        const c: SlotContents = {};
        for (const st of states) for (const k in st.slots[sd.name] ?? {}) c[k] = (c[k] ?? 0) + st.slots[sd.name][k];
        const items = Object.keys(c)
          .map(Number)
          .filter((k) => c[k] > 0)
          .map((k) => ({ key: k, label: inv.labelOf(k, hour), n: c[k], mass: this.unitMass(k) * c[k] }));
        const candidates = inv
          .allKeys()
          .filter((k) => sd.accepts(baseOf(k)) && inv.count(k) > 0 && ITEMS[k].kind !== 'container')
          .map((k) => ({ key: k, label: inv.labelOf(k, hour), n: inv.count(k) }));
        return { name: sd.name, label: sd.label, capacity: sd.capacity * group.length, used: this.mass(c), items, candidates };
      }),
    };
  }

  /**
   * 물건을 옮긴다. in: 내 가방 → 칸, out: 칸 → 내 가방. 담기는 만큼만 옮긴다 (n 이 더 커도 된다).
   * 칸은 무게로 센다: 용도에 맞는 재료만 들어가고, 한도를 넘으면 더 못 넣는다.
   */
  transfer(p: PlayerState, t: Place, slot: string, key: number, n: number, dir: 'in' | 'out'): TransferResult {
    const def = this.defAt(t);
    const sd = def?.slots.find((s) => s.name === slot);
    if (!def || !sd) return { ok: false, text: '열 수 없다', moved: 0 };
    if (!this.inReach(p, t)) return { ok: false, text: '너무 멀다', moved: 0 };
    const group = this.groupOf(t);
    const states = group.map((g) => this.stateAt(g)!);
    const cells = states.map((st) => (st.slots[slot] ??= {}));
    const c = cells[0];
    const inv = this.sim.inventoryOf(p);
    n = Math.floor(n);
    if (n < 1) return { ok: false, text: '옮길 양이 없다', moved: 0 };
    const name = ITEMS[key]?.name ?? '?';
    if (dir === 'in') {
      if (!sd.accepts(baseOf(key))) return { ok: false, text: `${name}은(는) ${sd.label}에 넣을 수 없다`, moved: 0 };
      const have = inv.count(key);
      if (have < 1) return { ok: false, text: '그만큼 갖고 있지 않다', moved: 0 };
      const used = cells.reduce((m, cc) => m + this.mass(cc), 0);
      const room = Math.floor((sd.capacity * group.length - used + 1e-9) / this.unitMass(key));
      const move = Math.min(n, have, room);
      if (move < 1) return { ok: false, text: `${sd.label}이(가) 가득 찼다`, moved: 0 };
      inv.remove(key, move);
      c[key] = (c[key] ?? 0) + move;
      return { ok: true, text: `${name} 넣었다`, moved: move };
    }
    const there = cells.reduce((m, cc) => m + (cc[key] ?? 0), 0);
    if (there < 1) return { ok: false, text: '그만큼 들어 있지 않다', moved: 0 };
    const got = inv.add(key, Math.min(n, there));
    if (got < 1) return { ok: false, text: '가방에 자리가 없다', moved: 0 };
    if (Object.values(COOK).some((r) => r.out[0] === baseOf(key))) this.sim.skills.gain(p, 'cooking', got); // 구운 것을 꺼내면 요리 경험치
    let left = got;
    for (const cc of cells) {
      const take = Math.min(left, cc[key] ?? 0);
      if (take < 1) continue;
      cc[key] -= take;
      if (cc[key] <= 0) delete cc[key];
      left -= take;
    }
    return { ok: true, text: `${name} 꺼냈다`, moved: got };
  }

  /** 블록이 부서졌다: 내용물을 그 자리에 떨어뜨리고 상태를 지운다. 액체는 사라진다 */
  dropContents(body: World, ship: Ship | undefined, x: number, y: number, z: number): void {
    const s = body.takeState(x, y, z);
    if (!s) return;
    for (const slot of Object.values(s.slots)) {
      for (const k in slot) if (slot[k] > 0) this.sim.dropSystem.spawnItemAt(Number(k), slot[k], ship, x, y, z);
    }
  }

  /** 몸체(월드 또는 구조물)의 수레 상자에 든 짐의 무게 (kg) */
  cargoKg(body: World): number {
    let kg = 0;
    for (const [k, state] of body.states) {
      if (state.kind !== Block.CartBox) continue;
      for (const slot of Object.values(state.slots)) kg += this.mass(slot);
      void k;
    }
    return kg;
  }

  /** 플레이어 가까이(reach m)의 내용물 있는 블록들 (화덕, 증류기, 물통 …), 가까운 순서. 월드와 배 위 모두 */
  nearbyStations(p: PlayerState, reach = 2.2): { place: Place; title: string; dist: number; block: number }[] {
    const out: { place: Place; title: string; dist: number; block: number }[] = [];
    const r = Math.ceil(reach) + 1;
    const scan = (body: World, ship: Ship | undefined, cx: number, cy: number, cz: number) => {
      for (let y = cy - r; y <= cy + r; y++)
        for (let z = cz - r; z <= cz + r; z++)
          for (let x = cx - r; x <= cx + r; x++) {
            const id = body.getBlock(x, y, z);
            const def = id > 0 ? blockStateDef(id) : undefined;
            if (!def) continue;
            let place: Place = { kind: ship ? 'ship' : 'world', ship, x, y, z };
            let title = def.title;
            if (BLOCK_BASE[id] === Block.CartBox) {
              const g = this.groupOf(place);
              if (g[0].x !== x || g[0].y !== y || g[0].z !== z) continue; // 이어 붙은 상자는 대표 칸 하나만 목록에 올린다
              if (g.length > 1) title = `${def.title} (${g.length}칸)`;
              place = g[0];
            }
            const w = this.worldPos(place);
            const dist = Math.hypot(w.x - p.x, w.y - (p.y + 0.9), w.z - p.z);
            if (dist <= reach + 0.5) out.push({ place, title, dist, block: id });
          }
    };
    scan(this.sim.world, undefined, Math.floor(p.x), Math.floor(p.y + 0.9), Math.floor(p.z));
    for (const s of this.sim.ships) {
      if (Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) > s.radius + reach + 2) continue;
      const l = s.worldToLocal(p.x, p.y + 0.9, p.z, { x: 0, y: 0, z: 0 });
      scan(s.body, s, Math.floor(l.x), Math.floor(l.y), Math.floor(l.z));
    }
    out.sort((a, b) => a.dist - b.dist);
    // 같은 이름이 여럿이면 가까운 순서로 번호를 붙인다 (수레 상자 1, 수레 상자 2 …)
    const total: Record<string, number> = {};
    for (const o of out) total[o.title] = (total[o.title] ?? 0) + 1;
    const seen: Record<string, number> = {};
    for (const o of out) if (total[o.title] > 1) o.title = `${o.title} ${(seen[o.title] = (seen[o.title] ?? 0) + 1)}`;
    return out;
  }

  /** 가까이(reach m)의 보관함들 칸 내용물 (이어 붙은 수레 상자는 칸마다). 제작 재료로 쓴다 */
  private cellsNear(p: PlayerState, reach = 2.2): SlotContents[] {
    const out: SlotContents[] = [];
    const seen = new Set<SlotContents>();
    for (const st of this.nearbyStations(p, reach)) {
      for (const place of this.groupOf(st.place)) {
        const state = this.stateAt(place, false);
        if (!state) continue;
        for (const slot of Object.values(state.slots)) if (!seen.has(slot)) { seen.add(slot); out.push(slot); }
      }
    }
    return out;
  }

  /** 아이템 하나(키)의 무게 (kg) */
  unitMassOf(key: number): number {
    return this.unitMass(key);
  }

  /**
   * 바닥에 떨어진 아이템을 그 칸의 보관함(이어 붙은 수레 상자는 합친 용량)에 넣는다. 용량이 되는 만큼만 들어가고 넣은 개수를 돌려준다.
   * (플레이어 없이 하는 넣기: 상자 안에 떨어진 물건이 저절로 담길 때)
   */
  storeLoose(t: Place, key: number, n: number): number {
    const def = this.defAt(t);
    const sd = def?.slots[0];
    if (!def || !sd || !sd.accepts(baseOf(key))) return 0;
    const group = this.groupOf(t);
    const cells = group.map((g) => (this.stateAt(g)!.slots[sd.name] ??= {}));
    const used = cells.reduce((m, cc) => m + this.mass(cc), 0);
    const room = Math.floor((sd.capacity * group.length - used + 1e-9) / this.unitMass(key));
    const move = Math.min(n, room);
    if (move < 1) return 0;
    cells[0][key] = (cells[0][key] ?? 0) + move;
    return move;
  }

  /** 가까운 보관함(약 3칸) 안의 이 기본 아이템의 개수 */
  containerCount(p: PlayerState, item: number, reach = CONFIG.crafting.containerReach): number {
    let n = 0;
    for (const c of this.cellsNear(p, reach)) for (const k in c) if (c[k] > 0 && baseOf(Number(k)) === item) n += c[k];
    return n;
  }

  /** 가까운 보관함에서 이 기본 아이템 n 개를 꺼낸다 (가까운 순서). 꺼낸 기록을 돌려준다 */
  takeFromContainers(p: PlayerState, item: number, n: number, reach = CONFIG.crafting.containerReach): { cell: SlotContents; key: number; n: number }[] {
    const out: { cell: SlotContents; key: number; n: number }[] = [];
    for (const c of this.cellsNear(p, reach)) {
      for (const k in c) {
        if (n <= 0) return out;
        if (!(c[k] > 0) || baseOf(Number(k)) !== item) continue;
        const t = Math.min(n, c[k]);
        c[k] -= t;
        if (c[k] <= 0) delete c[k];
        n -= t;
        out.push({ cell: c, key: Number(k), n: t });
      }
    }
    return out;
  }

  /** takeFromContainers 로 꺼낸 것을 되돌린다 */
  giveBackToContainers(list: { cell: SlotContents; key: number; n: number }[]): void {
    for (const t of list) t.cell[t.key] = (t.cell[t.key] ?? 0) + t.n;
  }

  private ctx(t: Place, state: BlockState, gs: number, dt: number): WorkCtx {
    return { sim: this.sim, body: this.bodyOf(t), ship: t.ship, x: t.x, y: t.y, z: t.z, state, gs, dt };
  }

  /** 작업대의 동작(불 붙이기 …)을 한다 */
  act(p: PlayerState, t: Place, actionId: string): TransferResult {
    const ws = workstationOf(this.bodyOf(t).getBlock(t.x, t.y, t.z));
    const a = ws?.actions?.find((x) => x.id === actionId);
    if (!a) return { ok: false, text: '할 수 없다', moved: 0 };
    if (!this.inReach(p, t)) return { ok: false, text: '너무 멀다', moved: 0 };
    const state = this.stateAt(t)!;
    const c = this.ctx(t, state, 0, 0);
    const why = a.can?.(c, p) ?? null;
    if (why) return { ok: false, text: why, moved: 0 };
    return { ok: true, text: a.run(c, p), moved: 0 };
  }

  /** 틱마다: 월드와 배 위의 모든 작업대를 한 틱 움직인다 (불 타기, 굽기, 물 모으기 …) */
  update(dt: number): void {
    const gs = (dt * 86400) / this.sim.clock.dayLength;
    const run = (body: World, ship?: Ship) => {
      for (const [k, state] of body.states) {
        const ws = workstationOf(body.getBlock(...(k.split(',').map(Number) as [number, number, number])));
        if (!ws?.update) continue;
        const [x, y, z] = k.split(',').map(Number);
        ws.update(this.ctx({ kind: ship ? 'ship' : 'world', ship, x, y, z }, state, gs, dt));
      }
    };
    run(this.sim.world);
    for (const s of this.sim.ships) run(s.body, s);
  }

  /* ---------------- 저장 ---------------- */
  snapshotWorld(): BlockStateSnapshot[] {
    return [...this.sim.world.states].map(([k, state]) => {
      const [x, y, z] = k.split(',').map(Number);
      return { x, y, z, state: structuredClone(state) };
    });
  }
  restoreWorld(list: readonly BlockStateSnapshot[] | undefined): void {
    this.sim.world.states.clear();
    for (const s of list ?? []) this.sim.world.setState(s.x, s.y, s.z, structuredClone(s.state));
  }

  /** 칸 안에 든 아이템 키 (개별 아이템 데이터를 저장하려고 센다) */
  referencedKeys(): number[] {
    const out: number[] = [];
    const scan = (w: World) => {
      for (const s of w.states.values()) for (const slot of Object.values(s.slots)) for (const k in slot) if (slot[k] > 0) out.push(Number(k));
    };
    scan(this.sim.world);
    for (const ship of this.sim.ships) scan(ship.body);
    return out;
  }

  /** 시스템용 타깃 */
  static place(t: Target): Place {
    return { kind: t.kind === 'ship' ? 'ship' : 'world', ship: t.ship, x: t.x, y: t.y, z: t.z };
  }
}
