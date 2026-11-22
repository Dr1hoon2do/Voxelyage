import { describe, expect, it } from 'vitest';
import { Item } from '../src/shared/gameplay/items';
import { CrewMember } from '../src/shared/entity/crewMember';
import { Npc } from '../src/shared/npc/npc';
import { Sim } from '../src/shared/sim';
import { TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { cellKey, EXPLORE_CELL } from '../src/shared/systems/exploration';
import { REFUSE_BELOW } from '../src/shared/systems/reputation';
import { harborName } from '../src/shared/world/harborNames';
import { Block } from '../src/shared/world/blocks';

/** 기본 월드(섬이 있는) 에서 시작 섬 항구의 상인 옆에 선 플레이어 */
function harbor() {
  const sim = new Sim(7, { autoGenerate: true });
  const h = sim.gen.harborSites(-100, -150, 100, 100).find((s) => s.key === 'harbor:0,0')!;
  const p = sim.addPlayer(h.x + 0.5, h.y, h.z + 2);
  sim.world.ensureChunk(Math.floor(h.x) >> 4, Math.floor(h.y) >> 4, Math.floor(h.z) >> 4);
  sim.harbors.found();
  const npc = sim.entities.ofType(Npc).find((n) => n.key === 'harbor:0,0')!;
  const inv = sim.inventoryOf(p);
  inv.add(Item.Backpack, 1);
  inv.add(Item.Coin, 300);
  return { sim, p, npc, inv };
}

describe('평판', () => {
  it('상인을 죽이면 평판이 크게 깎이고, 평판이 나쁘면 값이 오르고 아주 나쁘면 거래를 거절한다', () => {
    const { sim, p, npc } = harbor();
    const price = () => sim.tradeQuote(p, npc.id)!.wares.find((w) => w.item === Item.Anchor)!.price;
    const cheap = price();
    sim.reputation.add(p.id, 'merchants', -30);
    const dear = price();
    expect(dear).toBeGreaterThan(cheap);
    sim.reputation.add(p.id, 'merchants', -40);
    expect(sim.reputation.get(p.id, 'merchants')).toBeLessThanOrEqual(REFUSE_BELOW);
    expect(sim.buyFrom(p, npc.id, Item.Plank, 1).text).toContain('거절');
    expect(sim.tradeQuote(p, npc.id)!.refuses).toBe(true);
  });

  it('평판이 좋으면 싸게 사고 비싸게 판다', () => {
    const { sim, p, npc, inv } = harbor();
    inv.add(Item.Stone, 2);
    const key = Item.Stone;
    const base = sim.tradeQuote(p, npc.id)!;
    sim.reputation.add(p.id, 'merchants', 80);
    const good = sim.tradeQuote(p, npc.id)!;
    expect(good.wares.find((w) => w.item === Item.Plank)!.price).toBeLessThanOrEqual(base.wares.find((w) => w.item === Item.Plank)!.price);
    expect(good.sellable.find((s) => s.key === key)!.price).toBeGreaterThanOrEqual(base.sellable.find((s) => s.key === key)!.price);
  });

  it('상인(NPC)을 쓰러뜨리면 길드 평판이 깎인다', () => {
    const { sim, p, npc } = harbor();
    npc.takeDamage(999, sim, 'player', p.id);
    expect(sim.reputation.get(p.id, 'merchants')).toBeLessThanOrEqual(-20);
  });
});

describe('의뢰', () => {
  it('상인은 날짜마다 정해진 의뢰를 내놓는다 (같은 날 같은 의뢰)', () => {
    const { sim, p, npc } = harbor();
    const a = sim.quests.offers(npc, p).map((q) => q.id);
    const b = sim.quests.offers(npc, p).map((q) => q.id);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(2);
    sim.time += sim.clock.dayLength; // 다음 날
    expect(sim.quests.offers(npc, p).map((q) => q.id)).not.toEqual(a);
  });

  it('배달: 수락하면 화물을 받고, 목적지 항구의 상인에게 전하면 보상을 받는다', () => {
    const { sim, p, npc, inv } = harbor();
    const offer = sim.quests.offers(npc, p).find((q) => q.kind === 'delivery');
    expect(offer).toBeTruthy();
    const coins = inv.count(Item.Coin);
    expect(sim.acceptQuest(p, npc.id, offer!.id).ok).toBe(true);
    expect(inv.count(offer!.cargo!.item)).toBeGreaterThanOrEqual(offer!.cargo!.n);
    expect(sim.progress.of(p.id).quests).toHaveLength(1);
    expect(sim.acceptQuest(p, npc.id, offer!.id).ok).toBe(false); // 이미 받았다
    // 다른 항구의 상인에게 간다
    const dest = offer!.dest!;
    const far = sim.spawnNpc('merchant', dest.x, 60, dest.z, 0, { key: dest.key });
    p.x = dest.x; p.z = dest.z + 1.5;
    expect(sim.turnInQuests(p, npc.id).ok).toBe(false); // 여기는 목적지가 아니다
    const r = sim.turnInQuests(p, far.id);
    expect(r.ok).toBe(true);
    expect(inv.count(Item.Coin)).toBe(coins + offer!.reward.coins);
    expect(sim.progress.of(p.id).quests).toHaveLength(0);
    expect(sim.reputation.get(p.id, 'merchants')).toBeGreaterThan(0);
  });

  it('화물이 없으면 전할 수 없고, 의뢰는 네 개까지만 받는다', () => {
    const { sim, p, npc, inv } = harbor();
    const offer = sim.quests.offers(npc, p).find((q) => q.kind === 'delivery')!;
    sim.acceptQuest(p, npc.id, offer.id);
    inv.remove(offer.cargo!.item, offer.cargo!.n);
    const far = sim.spawnNpc('merchant', offer.dest!.x, 60, offer.dest!.z, 0, { key: offer.dest!.key });
    p.x = offer.dest!.x; p.z = offer.dest!.z + 1;
    expect(sim.turnInQuests(p, far.id).ok).toBe(false);
    const pr = sim.progress.of(p.id);
    for (let i = 0; i < 4; i++) pr.quests.push({ ...offer, id: `x${i}` });
    const other = sim.quests.offers(npc, p).find((q) => q.kind === 'bounty')!;
    p.x = npc.x; p.z = npc.z + 2;
    expect(sim.acceptQuest(p, npc.id, other.id).text).toContain('까지만');
  });

  it('현상금: 해적 선원을 쓰러뜨릴 때마다 진행되고 목표를 채우면 보상이 나온다', () => {
    const { sim, p, npc, inv } = harbor();
    const offer = sim.quests.offers(npc, p).find((q) => q.kind === 'bounty')!;
    sim.acceptQuest(p, npc.id, offer.id);
    const coins = inv.count(Item.Coin);
    for (let i = 0; i < offer.kills!.need; i++) {
      const c = new CrewMember(sim.entities.newId(), 0, 0, '해적', 0, 60, 0, 0, 'pirate');
      sim.entities.spawn(c);
      c.takeDamage(999, sim, 'player', p.id);
    }
    expect(sim.progress.of(p.id).quests).toHaveLength(0);
    expect(inv.count(Item.Coin)).toBeGreaterThanOrEqual(coins + offer.reward.coins);
    expect(sim.progress.of(p.id).doneQuests).toBe(1);
  });

  it('탐험: 목적지 항구 가까이 가면 저절로 완료된다', () => {
    const { sim, p, npc, inv } = harbor();
    const offer = sim.quests.offers(npc, p).find((q) => q.kind === 'explore');
    if (!offer) return; // 시드에 따라 먼 항구가 없을 수 있다
    sim.acceptQuest(p, npc.id, offer.id);
    const coins = inv.count(Item.Coin);
    p.x = offer.dest!.x + 20; p.z = offer.dest!.z;
    sim.quests.checkExplore(p);
    expect(inv.count(Item.Coin)).toBeGreaterThan(coins);
  });
});

describe('탐험 지도와 항해일지', () => {
  it('지나간 둘레가 지도에 밝혀지고, 가까운 항구를 발견하면 일지에 적힌다', () => {
    const { sim, p } = harbor();
    sim.exploration.reveal(p.id, 1000, 1000);
    const pr = sim.progress.of(p.id);
    expect(pr.explored.has(cellKey(Math.floor(1000 / EXPLORE_CELL), Math.floor(1000 / EXPLORE_CELL)))).toBe(true);
    expect(pr.explored.size).toBeGreaterThan(20);
    p.x = 0; p.z = -45;
    for (let i = 0; i < 90; i++) sim.tick(TICK_DT, [emptyInput()]);
    expect(Object.values(pr.harbors)).toContain(harborName('harbor:0,0'));
    expect(pr.log.some((l) => l.text.includes('새 항구'))).toBe(true);
  });

  it('항구 이름은 결정적이다', () => {
    expect(harborName('harbor:100,-50')).toBe(harborName('harbor:100,-50'));
    expect(harborName('harbor:100,-50')).not.toBe(harborName('harbor:-900,420'));
  });
});

describe('보물 지도', () => {
  it('읽으면 먼 섬에 보물 자리가 표시되고, 그 자리를 파면 보물이 나온다', () => {
    const { sim, p, inv } = harbor();
    expect(sim.readTreasureMap(p).ok).toBe(false); // 지도가 없다
    inv.add(Item.TreasureMap, 1);
    const r = sim.readTreasureMap(p);
    if (!r.ok) return; // 시드에 따라 먼 섬이 없을 수 있다
    const t = sim.progress.of(p.id).treasure!;
    expect(inv.count(Item.TreasureMap)).toBe(0);
    expect(sim.gen.surfaceAt(t.x, t.z)).toBeGreaterThan(40);
    sim.world.ensureChunk(t.x >> 4, sim.gen.surfaceAt(t.x, t.z) >> 4, t.z >> 4);
    const y = sim.gen.surfaceAt(t.x, t.z);
    sim.world.setBlock(t.x, y, t.z, Block.Dirt);
    p.x = t.x + 1; p.y = y + 1; p.z = t.z;
    sim.breakTarget({ kind: 'world', id: Block.Dirt, x: t.x, y, z: t.z, nx: 0, ny: 1, nz: 0, dist: 1 }, p);
    expect(sim.progress.of(p.id).treasure).toBeNull();
    expect(sim.drops.some((d) => d.item === Item.Coin && d.n >= 200)).toBe(true);
  });
});

describe('저장', () => {
  it('평판·의뢰·탐험·일지가 저장·불러오기로 이어진다', () => {
    const { sim, p, npc } = harbor();
    sim.reputation.add(p.id, 'merchants', 12);
    sim.acceptQuest(p, npc.id, sim.quests.offers(npc, p)[0].id);
    sim.exploration.reveal(p.id, 500, 500);
    sim.progress.log(p.id, '시험');
    const back = Sim.restore(structuredClone(sim.snapshot()), { autoGenerate: true });
    const pr = back.progress.of(p.id);
    expect(pr.rep.merchants).toBe(12);
    expect(pr.quests).toHaveLength(1);
    expect(pr.explored.size).toBe(sim.progress.of(p.id).explored.size);
    expect(pr.log.some((l) => l.text === '시험')).toBe(true);
  });
});
