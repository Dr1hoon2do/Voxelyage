/**
 * 클라이언트 → 서버 명령. 멀티플레이어에서 클라이언트가 서버(시뮬레이션)에 보내는 모든 행동의 목록이다.
 *
 * 규칙: 클라이언트는 시뮬레이션을 직접 바꾸지 않고, 매 틱의 입력(PlayerInput)과 아래 명령만 보낸다.
 * 서버는 sim.apply(player, command) 한 곳에서 받아 검증·실행하고, 결과는 상태(스냅샷)와 소식(events/effects)으로 돌려준다.
 * 모든 명령은 JSON 으로 직렬화되는 값만 가진다 (대상은 블록 좌표와 배·엔티티 id).
 */
import { CONFIG } from './core/config';
import { ITEMS } from './gameplay/items';
import { BlockStateSystem } from './systems/blockStates';
import type { Recipe } from './gameplay/recipes';
import { RECIPES } from './gameplay/recipes';
import type { PlayerState } from './player';
import type { Ship } from './ships/ship';
import type { CrewCommand } from './systems/crew';
import type { HitClaim } from './systems/combat';
import type { Sim, Target } from './sim';

/** 조준한 대상: Target 에서 객체 참조를 id 로 바꾼 직렬화 가능한 모양 */
export interface TargetRef {
  kind: 'world' | 'ship' | 'entity';
  id: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  dist: number;
  ship?: number;
  entity?: number;
  rope?: 'halyard' | 'sheet';
  group?: number;
}

export type ClientCommand =
  | { type: 'use'; target: TargetRef }
  | { type: 'place'; target: TargetRef }
  | { type: 'swing'; target: TargetRef }
  | { type: 'attack'; dir: [number, number, number]; hit?: HitClaim }
  | { type: 'eat' }
  | { type: 'drink'; dir: [number, number, number]; seconds: number }
  | { type: 'fill'; dir: [number, number, number] }
  | { type: 'throw'; dir: [number, number, number] }
  | { type: 'rod'; dir: [number, number, number] }
  | { type: 'craft'; recipe: string }
  /** 액션바 칸에 아이템을 올린다 (item 0 이면 비운다) */
  | { type: 'hotbar'; index: number; item: number }
  /** 액션바 칸을 고른다 (오른손에 든다) */
  | { type: 'select'; index: number }
  /** 왼손 칸에 아이템을 올린다 (item 0 이면 비운다) */
  | { type: 'offhand'; item: number }
  /** 쓰는 손을 바꾼다 */
  | { type: 'hand'; hand: 'left' | 'right' }
  /** 아이템을 쓰는 손에 든다 */
  | { type: 'grip'; item: number }
  | { type: 'pickup'; drop: number; n?: number }
  | { type: 'wear'; bag: number }
  | { type: 'transfer'; target: TargetRef; slot: string; item: number; n: number; dir: 'in' | 'out' }
  | { type: 'stationAction'; target: TargetRef; action: string }
  | { type: 'craftTool'; tool: number; head: number; handle: number; lashing: number; glue?: number }
  | { type: 'collect' }
  | { type: 'drop'; item: number; n: number; dir: [number, number] }
  | { type: 'hold'; item: number }
  | { type: 'crew'; command: CrewCommand }
  | { type: 'buy'; npc: number; item: number; n: number }
  | { type: 'sell'; npc: number; key: number; n: number }
  | { type: 'hire'; npc: number }
  | { type: 'quest'; action: 'accept' | 'turnin' | 'abandon'; npc?: number; id?: string }
  | { type: 'readMap' }
  /** 크리에이티브 모드 전용: 아이템 받기, 시간 바꾸기, 날씨 고르기 */
  | { type: 'creative'; action: 'give'; item: number; n: number }
  | { type: 'creative'; action: 'time'; hour: number }
  | { type: 'creative'; action: 'weather'; kind: 'auto' | 'clear' | 'cloudy' | 'rain' | 'storm' }
  | { type: 'respawn' };

export const targetToRef = (t: Target): TargetRef => ({
  kind: t.kind, id: t.id, x: t.x, y: t.y, z: t.z, nx: t.nx, ny: t.ny, nz: t.nz, dist: t.dist,
  ship: t.ship?.id, entity: t.entity, rope: t.rope, group: t.group,
});

export function refToTarget(sim: Sim, r: TargetRef): Target | null {
  let ship: Ship | undefined;
  if (r.kind === 'ship') {
    ship = sim.getShip(r.ship ?? 0);
    if (!ship) return null;
  }
  return { kind: r.kind, id: r.id, x: r.x, y: r.y, z: r.z, nx: r.nx, ny: r.ny, nz: r.nz, dist: r.dist, ship, entity: r.entity, rope: r.rope, group: r.group };
}

export interface CommandResult {
  ok: boolean;
  text?: string;
  /** 명령별 결과 종류 (use 의 type 등) */
  type?: string;
  /** 부가 값 (use 의 data: 거래할 NPC id 등) */
  data?: number;
}

/** 조준 대상이 플레이어에게서 너무 먼가 (접속자가 보낸 값을 서버가 믿지 않는다). 여유를 두어 지연으로 인한 오차는 허용한다 */
function tooFar(sim: Sim, p: PlayerState, t: Target): boolean {
  let x = t.x + 0.5, y = t.y + 0.5, z = t.z + 0.5;
  if (t.kind === 'ship' && t.ship) {
    const w = t.ship.localToWorld(x, y, z, { x: 0, y: 0, z: 0 });
    x = w.x; y = w.y; z = w.z;
  } else if (t.kind === 'entity') {
    const e = t.entity !== undefined ? sim.entities.get(t.entity) : undefined;
    if (!e) return true;
    const w = e.worldPos(sim);
    x = w.x; y = w.y; z = w.z;
  }
  return Math.hypot(x - p.x, y - (p.y + CONFIG.player.eye), z - p.z) > CONFIG.player.reach + 3;
}

/** 명령 하나를 실행한다. 모르는 명령·잘못된 값은 ok:false 로 거절한다 (서버가 클라이언트를 믿지 않는다) */
export function applyCommand(sim: Sim, p: PlayerState, c: ClientCommand): CommandResult {
  if (p.dead && c.type !== 'respawn') return { ok: false, text: '쓰러져 있다' };
  switch (c.type) {
    case 'use': {
      const t = refToTarget(sim, c.target);
      if (t && tooFar(sim, p, t)) return { ok: false, text: '너무 멀다' };
      const r = t ? sim.use(p, t) : null;
      return r ? { ok: r.ok, text: r.text, type: r.type, data: r.data } : { ok: false };
    }
    case 'place': {
      const t = refToTarget(sim, c.target);
      if (t && tooFar(sim, p, t)) return { ok: false, text: '너무 멀다' };
      return t ? { ok: sim.placeHeld(p, t) === 'ok' } : { ok: false };
    }
    case 'swing': {
      const t = refToTarget(sim, c.target);
      if (t && tooFar(sim, p, t)) return { ok: false, text: '너무 멀다' };
      return t ? { ok: sim.swingHit(p, t).ok } : { ok: false };
    }
    case 'attack': {
      const l = Math.hypot(...c.dir) || 1;
      return { ok: sim.attack(p, c.dir[0] / l, c.dir[1] / l, c.dir[2] / l, c.hit).ok };
    }
    case 'eat': {
      const r = sim.eat(p);
      return { ok: r.ok, text: r.text };
    }
    case 'drink': {
      const r = sim.drink(p, c.dir, Math.min(2, Math.max(0, c.seconds)));
      return { ok: r.ok, text: r.text };
    }
    case 'fill': {
      const r = sim.fillHeld(p, c.dir);
      return { ok: r.ok, text: r.text };
    }
    case 'throw': {
      const l = Math.hypot(...c.dir) || 1;
      const r = sim.combat.throwSpear(p, c.dir[0] / l, c.dir[1] / l, c.dir[2] / l);
      return { ok: r.ok, text: r.text };
    }
    case 'rod': {
      const l = Math.hypot(...c.dir) || 1;
      return { ok: sim.useRod(p, c.dir[0] / l, c.dir[1] / l, c.dir[2] / l) };
    }
    case 'craft': {
      const r: Recipe | undefined = RECIPES.find((x) => x.id === c.recipe);
      if (!r) return { ok: false, text: '없는 레시피' };
      const can = sim.canCraftNow(p, r);
      if (!can.ok) return { ok: false, text: can.text };
      const res = sim.craft(p, r);
      if (res.ok) return { ok: true, text: `${ITEMS[r.output[0]].name} ${r.output[1]}개` };
      return { ok: false, text: res.reason === 'full' ? '더는 들 수 없다 (최대 무게)' : res.reason === 'station' ? '제작대 가까이에서만 만들 수 있다' : res.reason === 'tool' ? '도구가 필요하다' : '재료가 모자라다' };
    }
    case 'hotbar':
      return { ok: sim.inventoryOf(p).setHotbar(c.index, c.item) };
    case 'select':
      sim.inventoryOf(p).select(c.index);
      return { ok: true };
    case 'offhand':
      return { ok: sim.inventoryOf(p).setOffhand(c.item) };
    case 'hand':
      sim.inventoryOf(p).useHand(c.hand);
      return { ok: true };
    case 'grip':
      return { ok: sim.inventoryOf(p).hold(c.item) };
    case 'wear': {
      const inv = sim.inventoryOf(p);
      if (c.bag < 0) inv.unwear();
      else if (ITEMS[inv.bags[c.bag]?.item ?? 0]?.reduction !== undefined) inv.wear(c.bag);
      else return { ok: false };
      return { ok: true };
    }
    case 'pickup': {
      const r = sim.dropSystem.pickup(p, c.drop, c.n);
      return { ok: r.got > 0, text: r.text };
    }
    case 'craftTool': {
      const parts = { head: c.head, handle: c.handle, lashing: c.lashing, glue: c.glue };
      const r = sim.craftTool(p, c.tool, parts);
      return { ok: r.ok, text: r.text };
    }
    case 'transfer': {
      const t = refToTarget(sim, c.target);
      if (!t) return { ok: false };
      const r = sim.blockStates.transfer(p, BlockStateSystem.place(t), c.slot, c.item, c.n, c.dir);
      return { ok: r.ok, text: r.text };
    }
    case 'stationAction': {
      const t = refToTarget(sim, c.target);
      if (!t) return { ok: false };
      const r = sim.blockStates.act(p, BlockStateSystem.place(t), c.action);
      return { ok: r.ok, text: r.text };
    }
    case 'collect':
      return { ok: sim.collectDrops(p).picked.length > 0 };
    case 'drop': {
      const inv = sim.inventoryOf(p);
      const n = Math.max(0, Math.min(Math.floor(c.n), inv.count(c.item)));
      if (!n || !inv.remove(c.item, n)) return { ok: false };
      sim.dropItem(p, c.item, n, c.dir[0], c.dir[1]);
      return { ok: true };
    }
    case 'hold': {
      const inv = sim.inventoryOf(p);
      if (c.item !== 0 && !inv.has(c.item)) return { ok: false };
      inv.held = c.item;
      return { ok: true };
    }
    case 'crew': {
      const r = sim.commandCrew(p, c.command);
      return { ok: r.ok, text: r.text };
    }
    case 'buy': {
      const r = sim.buyFrom(p, c.npc, c.item, c.n);
      return { ok: r.ok, text: r.text };
    }
    case 'sell': {
      const r = sim.sellTo(p, c.npc, c.key, c.n);
      return { ok: r.ok, text: r.text };
    }
    case 'hire': {
      const r = sim.hireFromMerchant(p, c.npc);
      return { ok: r.ok, text: r.text };
    }
    case 'quest': {
      const r = c.action === 'accept' ? sim.acceptQuest(p, c.npc ?? 0, c.id ?? '') : c.action === 'turnin' ? sim.turnInQuests(p, c.npc ?? 0) : sim.abandonQuest(p, c.id ?? '');
      return { ok: r.ok, text: r.text };
    }
    case 'readMap': {
      const r = sim.readTreasureMap(p);
      return { ok: r.ok, text: r.text };
    }
    case 'creative': {
      if (!sim.creative) return { ok: false, text: '크리에이티브 모드에서만 쓸 수 있다' };
      if (c.action === 'time') {
        sim.clock.setHour(Math.max(0, Math.min(23.99, c.hour)));
        return { ok: true, text: `시각을 ${Math.floor(c.hour)}시로 맞췄다` };
      }
      if (c.action === 'weather') {
        sim.weatherOverride = c.kind === 'auto' ? null : c.kind;
        return { ok: true, text: c.kind === 'auto' ? '날씨가 자연스럽게 흐른다' : '날씨를 바꿨다' };
      }
      const d = ITEMS[c.item];
      if (!d) return { ok: false, text: '없는 아이템' };
      const want = Math.max(1, Math.min(999, Math.floor(c.n)));
      const got = sim.inventoryOf(p).add(c.item, want);
      return { ok: got > 0, text: got > 0 ? `${d.name} ${got}개를 받았다` : '더 담을 수 없다' };
    }
    case 'respawn':
      sim.respawn(p);
      return { ok: !p.dead };
    default:
      return { ok: false, text: '알 수 없는 명령' };
  }
}
