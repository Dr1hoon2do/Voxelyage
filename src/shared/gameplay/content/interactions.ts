import { Item } from '../content/itemIds';
import { Npc } from '../../npc/npc';
/** 상호작용 정의. 새 '사용'은 defineInteraction 으로 더한다 (우선순위가 큰 것이 먼저). */
import { blockStateDef } from '../../world/blockStates';
import { facingOf, useKind, FACING_NAME_SHIP, FACING_NAME_WORLD } from '../../world/blockmodels';
import { defineInteraction } from '../interactions';

/** 조타륜: 배 위의 것은 잡고(이미 잡고 있으면 내리고), 땅 위의 것은 이어진 블록을 배로 조립한다 */
defineInteraction({
  id: 'helm',
  priority: 100,
  match: (c) => useKind(c.target.id) === 'helm',
  run: (c) => {
    if (c.player.mounted) return { type: 'dismount', text: '조타륜을 놓았다', ok: true };
    c.player.fly = false;
    const r = c.sim.interactHelm(c.player, c.target);
    return { type: r.type, text: r.text, ok: r.type !== 'failed' };
  },
  hint: (c) => {
    const ship = c.target.kind === 'ship';
    const f = facingOf(c.target.id);
    const face = ship ? `${FACING_NAME_SHIP[f]} 방향` : `${FACING_NAME_WORLD[f]}쪽`;
    return `조타륜 (${face}) — {사용}으로 잡기`; // {사용} 은 클라이언트가 입력 방식에 맞는 말('우클릭' 또는 '놓기')로 바꾼다
  },
});

const ROPE_NAME = { halyard: '할야드 (돛 올리고 내리기)', sheet: '시트 (돛 각도)' } as const;

/**
 * 돛 줄: 배 위에서 돛에 매인 줄(할야드·시트)을 잡는다. 이미 잡고 있으면 놓는다.
 * 할야드를 잡으면 W/S 로 돛을 올리고 내리고(폄), 시트를 잡으면 A/D 로 붐 각도를 돌린다.
 */
defineInteraction({
  id: 'sailRope',
  priority: 90,
  match: (c) => c.target.kind === 'ship' && c.target.rope !== undefined,
  run: (c) => {
    if (c.player.rope) {
      c.player.rope = 0;
      return { type: 'ropeOff', text: '줄을 놓았다', ok: true };
    }
    if (c.player.mounted || c.player.oar) return { type: 'failed', text: '손에 쥔 것을 먼저 놓아야 한다', ok: false };
    const t = c.target;
    c.player.rope = t.ship!.id;
    c.player.ropeGroup = t.group!;
    c.player.ropeKind = t.rope!;
    c.player.fly = false;
    return { type: 'roped', text: `${t.rope === 'halyard' ? '할야드' : '시트'}를 잡았다`, ok: true };
  },
  hint: (c) => `${ROPE_NAME[c.target.rope!]} — {사용}으로 ${c.player.rope ? '놓기' : '잡기'}`,
});

/**
 * 닻 블록: 배 위의 닻 블록을 쓰면 닻을 내린다. 이미 내렸으면 줄을 감아 올린다(다시 쓰면 멈춘다).
 * 감아 올리는 동안 닻이 배 쪽으로 끌려오고, 가까워지면 닻을 거둔다.
 */
defineInteraction({
  id: 'anchorBlock',
  priority: 95,
  match: (c) => useKind(c.target.id) === 'anchor' && c.target.kind === 'ship',
  run: (c) => {
    const ship = c.target.ship!;
    const a = c.sim.anchorSystem.anchorOf(ship.id);
    if (!a) {
      c.sim.dropAnchor(ship, c.target.x, c.target.y, c.target.z);
      return { type: 'anchorDown', text: '닻을 내렸다', ok: true };
    }
    const hoisting = !a.hoisting;
    c.sim.anchorSystem.setHoisting(ship.id, hoisting);
    return { type: hoisting ? 'anchorUp' : 'anchorStop', text: hoisting ? '닻줄을 감는다' : '닻줄 감기를 멈췄다', ok: true };
  },
  hint: (c) => {
    const a = c.sim.anchorSystem.anchorOf(c.target.ship!.id);
    return !a ? '닻 — {사용}으로 닻 내리기' : a.hoisting ? '닻 — {사용}으로 감기 멈추기' : '닻 — {사용}으로 닻줄 감아 올리기';
  },
});

/** 노: 배 위의 노 블록을 잡는다 (이미 잡고 있으면 놓는다). 잡고 있는 동안 W 로 젓고 S 로 거꾸로 젓는다 */
defineInteraction({
  id: 'oar',
  priority: 92,
  match: (c) => useKind(c.target.id) === 'oar' && c.target.kind === 'ship',
  run: (c) => {
    const p = c.player;
    if (p.oar) {
      c.target.ship!.setOarCmd(p.oarCell[0], p.oarCell[1], p.oarCell[2], 0);
      p.oar = 0;
      return { type: 'oarOff', text: '노를 놓았다', ok: true };
    }
    if (p.mounted || p.rope) return { type: 'failed', text: '손에 쥔 것을 먼저 놓아야 한다', ok: false };
    const t = c.target;
    p.oar = t.ship!.id;
    p.oarCell = [t.x, t.y, t.z];
    p.fly = false;
    return { type: 'oared', text: '노를 잡았다', ok: true };
  },
  hint: (c) => `노 — {사용}으로 ${c.player.oar ? '놓기' : '잡기'}`,
});

/** 수레 손잡이: 잡으면 몸이 손잡이에 붙고, 걸어 다니는 대로 수레가 따라온다. 다시 쓰면 놓는다 */
defineInteraction({
  id: 'cartHandle',
  priority: 93,
  match: (c) => useKind(c.target.id) === 'cart',
  run: (c) => {
    const r = c.sim.building.interactCartHandle(c.player, c.target);
    return { type: r.type, text: r.text, ok: r.type !== 'failed' };
  },
  hint: (c) => `수레 손잡이 — {사용}으로 ${c.player.cart ? '놓기' : '잡기'}`,
});

/** NPC 와 말하기: 상인이면 거래 창을 연다. 클라이언트는 type 'trade' 와 data(NPC id)를 받아 화면을 띄운다 */
defineInteraction({
  id: 'npcTalk',
  priority: 110,
  match: (c) => c.target.kind === 'entity' && c.sim.entities.get(c.target.entity!) instanceof Npc,
  run: (c) => {
    const npc = c.sim.entities.get(c.target.entity!) as Npc;
    if (!npc.merchant) return { type: 'talk', text: `${npc.name}: 안녕하신가.`, ok: true };
    const w = npc.worldPos(c.sim);
    if (Math.hypot(w.x - c.player.x, w.z - c.player.z) > 4.5) return { type: 'failed', text: '더 가까이 가야 한다', ok: false };
    return { type: 'trade', text: `${npc.name} (${npc.def.title})`, ok: true, data: npc.id };
  },
  hint: (c) => {
    const npc = c.sim.entities.get(c.target.entity!) as Npc;
    return `${npc.name} · ${npc.def.title} — {사용}으로 ${npc.merchant ? '거래' : '말 걸기'}`;
  },
});

/** 대포: 장전돼 있지 않으면 포탄과 화약을 넣어 장전하고, 장전돼 있으면 보는 쪽으로 쏜다 */
defineInteraction({
  id: 'cannon',
  priority: 93,
  match: (c) => useKind(c.target.id) === 'cannon' && c.target.kind !== 'entity',
  run: (c) => {
    const r = c.sim.combat.useCannon(c.player, c.target);
    return { type: r.ok ? 'cannon' : 'failed', text: r.text, ok: r.ok };
  },
  hint: (c) => (c.sim.combat.cannonLoaded(c.target) ? '대포 (장전됨) — {사용}으로 발사 (보는 쪽으로)' : '대포 — {사용}으로 장전 (포탄 + 화약)'),
});

/**
 * 수리: 금이 간(피해를 입은) 배 블록에 판자를 대면 판자 하나로 말끔히 고친다.
 * (부서진 블록은 새로 놓으면 된다. 블록이 없는 곳에는 이 상호작용이 끼어들지 않는다.)
 */
defineInteraction({
  id: 'repair',
  priority: 40,
  match: (c) => c.target.kind === 'ship' && c.held === Item.Plank && c.target.ship!.body.getDamage(c.target.x, c.target.y, c.target.z) > 0.04,
  run: (c) => {
    const inv = c.sim.inventoryOf(c.player);
    const t = c.target;
    if (!inv.remove(Item.Plank, 1)) return { type: 'failed', text: '판자가 없다', ok: false };
    t.ship!.body.repairDamage(t.x, t.y, t.z);
    return { type: 'repaired', text: '판자를 덧대 수리했다', ok: true };
  },
  hint: () => '금이 간 곳 — {사용}으로 판자를 덧대 수리 (판자 1)',
});

/**
 * 내용물이 있는 블록(화덕 등): 쓰면 내용물 창을 연다. 클라이언트는 type 'container' 를 받아 조준한 블록의 창을 띄운다.
 */
defineInteraction({
  id: 'container',
  priority: 94,
  match: (c) => useKind(c.target.id) === 'container' && c.target.kind !== 'entity',
  run: (c) => {
    const t = c.target;
    if (!c.sim.blockStates.inReach(c.player, { kind: t.kind === 'ship' ? 'ship' : 'world', ship: t.ship, x: t.x, y: t.y, z: t.z })) return { type: 'failed', text: '너무 멀다', ok: false };
    return { type: 'container', text: '', ok: true };
  },
  hint: (c) => `${blockStateDef(c.target.id)?.title ?? '상자'} — {사용}으로 열기`,
});
