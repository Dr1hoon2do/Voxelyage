import { describe, expect, it } from 'vitest';
import '../src/shared/gameplay/content';
import { Block } from '../src/shared/world/blocks';
import { defineInteraction, findInteraction, interactions, type UseContext } from '../src/shared/gameplay/interactions';
import { Inventory, Item, defineItem, ITEMS, ITEM_FOR_BLOCK, starterKit } from '../src/shared/gameplay/items';
import { RECIPES, canCraft, craft, defineRecipe, recipesFor } from '../src/shared/gameplay/recipes';
import { SAVE_VERSION, SaveTooNewError, migrateSnapshot } from '../src/shared/saveFormat';
import { Sim } from '../src/shared/sim';

describe('아이템 레지스트리', () => {
  it('정의된 아이템을 id 로 찾고, 블록 → 재료 대응이 만들어진다', () => {
    expect(ITEMS[Item.Plank].name).toBe('판자');
    expect(ITEM_FOR_BLOCK[Block.Planks]).toBe(Item.Plank);
  });
  it('같은 id 를 다시 정의하면 오류', () => {
    expect(() => defineItem({ ...ITEMS[Item.Plank] })).toThrow(/겹칩니다/);
  });
});

describe('레시피', () => {
  const plank = RECIPES.find((r) => r.id === 'plank')!;

  it('기본 레시피가 맨손 제작으로 등록돼 있다', () => {
    expect(recipesFor('hand').length).toBeGreaterThanOrEqual(3);
    expect(plank.inputs).toEqual([[Item.Log, 1]]);
  });

  it('재료가 있으면 만들고, 재료를 쓰고 결과물을 넣는다', () => {
    const inv = starterKit();
    inv.add(Item.Log, 1);
    expect(canCraft(inv, plank).ok).toBe(true);
    expect(craft(inv, plank).ok).toBe(true);
    expect(inv.count(Item.Log)).toBe(0);
    expect(inv.count(Item.Plank)).toBe(2);
  });

  it('재료가 모자라면 아무것도 바꾸지 않는다', () => {
    const inv = starterKit();
    const before = JSON.stringify(inv.snapshot());
    const r = craft(inv, plank);
    expect(r).toEqual({ ok: false, reason: 'missing', missing: [[Item.Log, 1]] });
    expect(JSON.stringify(inv.snapshot())).toBe(before);
  });

  it('결과물이 들어갈 자리가 없으면 만들지 않고 재료도 그대로다', () => {
    const inv = new Inventory();
    inv.add(Item.Backpack, 1);
    // 주머니·배낭을 통나무로 꽉 채운다 (판자 2개가 들어갈 틈이 없게)
    while (inv.add(Item.Log, 1) === 1) { /* 가득 찰 때까지 */ }
    const logs = inv.count(Item.Log);
    const r = craft(inv, { id: 'x', name: 'x', cat: '건축 재료', station: 'hand', inputs: [[Item.Leaves, 1]], output: [Item.Log, 5] });
    expect(r.ok).toBe(false);
    expect(inv.count(Item.Log)).toBe(logs);
  });

  it('없는 아이템이나 겹치는 id 의 레시피는 등록할 수 없다', () => {
    expect(() => defineRecipe({ id: 'plank', name: 'x', cat: '건축 재료', station: 'hand', inputs: [[Item.Log, 1]], output: [Item.Plank, 1] })).toThrow(/겹칩니다/);
    expect(() => defineRecipe({ id: 'ghost', name: 'x', cat: '건축 재료', station: 'hand', inputs: [[9999, 1]], output: [Item.Plank, 1] })).toThrow(/없는 아이템/);
  });

  it('Sim.craft 는 플레이어 가방에 적용된다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: () => new Uint8Array(4096) });
    const p = sim.addPlayer();
    sim.inventories.set(p.id, starterKit());
    sim.inventoryOf(p).add(Item.Plank, 2);
    expect(sim.craft(p, RECIPES.find((r) => r.id === 'helm')!).ok).toBe(true);
    expect(sim.inventoryOf(p).count(Item.Helm)).toBe(1);
    expect(sim.inventoryOf(p).count(Item.Plank)).toBe(0);
  });
});

describe('상호작용 레지스트리', () => {
  const ctx = (id: number): UseContext => ({ sim: null as never, player: null as never, target: { kind: 'world', id, x: 0, y: 0, z: 0, nx: 0, ny: 1, nz: 0, dist: 1 }, held: 0 });

  it('조타륜은 기본 상호작용으로 등록돼 있다', () => {
    expect(interactions().some((i) => i.id === 'helm')).toBe(true);
    expect(findInteraction(ctx(Block.Helm))?.id).toBe('helm');
    expect(findInteraction(ctx(Block.Stone))).toBeNull(); // 반응 없음 → 기본 동작은 블록 놓기
  });

  it('새 상호작용을 더할 수 있고, 우선순위가 큰 것이 먼저 반응한다', () => {
    defineInteraction({ id: 'test-stone', priority: 50, match: (c) => c.target.id === Block.Stone, run: () => ({ type: 'test', text: '돌', ok: true }) });
    defineInteraction({ id: 'test-stone-hi', priority: 500, match: (c) => c.target.id === Block.Stone, run: () => ({ type: 'hi', text: '높음', ok: true }) });
    expect(findInteraction(ctx(Block.Stone))?.id).toBe('test-stone-hi');
    expect(() => defineInteraction({ id: 'test-stone', priority: 1, match: () => false, run: () => ({ type: '', text: '', ok: false }) })).toThrow(/겹칩니다/);
  });
});

describe('저장 형식 버전', () => {
  it('버전 없는(옛) 저장도 최신 형식으로 올려서 불러온다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: () => new Uint8Array(4096) });
    const p = sim.addPlayer(1, 2, 3);
    sim.inventories.set(p.id, starterKit());
    const snap = JSON.parse(JSON.stringify(sim.snapshot()));
    expect(snap.v).toBe(SAVE_VERSION);
    // 옛 형식 흉내: 버전과 나중에 생긴 필드를 지운다
    delete snap.v;
    delete snap.drops;
    for (const q of snap.players) {
      delete q.speedMul;
      delete q.jumpMul;
      delete q.mass;
    }
    const copy = Sim.restore(snap, { autoGenerate: true });
    expect(copy.players[0].x).toBe(1);
    expect(copy.players[0].speedMul).toBe(1);
    expect(copy.players[0].mass).toBe(75);
    expect(copy.drops).toEqual([]);
    expect(copy.inventoryOf(copy.players[0]).count(Item.Axe)).toBe(1);
  });

  it('마이그레이션은 원본을 바꾸지 않고, 결과에 현재 버전이 붙는다', () => {
    const raw = { seed: 1, time: 0, nextShipId: 1, ships: [], players: [{ id: 1 }] };
    const out = migrateSnapshot<{ v: number; players: { mass: number }[] }>(raw);
    expect(out.v).toBe(SAVE_VERSION);
    expect(out.players[0].mass).toBe(75);
    expect((raw as { v?: number }).v).toBeUndefined();
  });

  it('더 새 버전의 저장은 읽지 않고 오류로 알린다', () => {
    expect(() => migrateSnapshot({ v: SAVE_VERSION + 1 })).toThrow(SaveTooNewError);
    expect(() => Sim.restore({ v: SAVE_VERSION + 5, seed: 1, time: 0, nextShipId: 1, ships: [], players: [] })).toThrow(/더 새 버전/);
  });
});

describe('제작 분류', () => {
  it('모든 레시피가 제작 창의 분류에 들어 있고, 묶음 하나는 한 분류 안에 있다', async () => {
    const { RECIPE_CATEGORIES } = await import('../src/shared/gameplay/content/recipes');
    for (const r of RECIPES) expect(RECIPE_CATEGORIES, r.id).toContain(r.cat);
    const byGroup = new Map<string, Set<string>>();
    for (const r of RECIPES) if (r.group) (byGroup.get(r.group.id) ?? byGroup.set(r.group.id, new Set()).get(r.group.id)!).add(r.cat);
    for (const [g, cats] of byGroup) expect(cats.size, g).toBe(1);
  });

  it('로프와 끈 분류에 풀 로프, 쐐기풀 로프, 돛천이 있다', () => {
    const cat = (id: string) => RECIPES.find((r) => r.id === id)!.cat;
    expect(cat('grass_rope')).toBe('로프와 끈');
    expect(cat('nettle_rope')).toBe('로프와 끈');
    expect(cat('cloth')).toBe('로프와 끈');
    expect(cat('rod')).toBe('낚시와 도구');
  });
});

describe('아이템 분류', () => {
  it('모든 아이템이 분류 목록 안의 분류를 하나 가진다', async () => {
    const { itemCategory, ITEM_CATS } = await import('../src/shared/gameplay/itemCategories');
    const { ITEMS } = await import('../src/shared/gameplay/itemRegistry');
    const ids = ITEM_CATS.map((c) => c.id);
    for (const d of Object.values(ITEMS)) expect(ids, `${d.id} ${d.name}`).toContain(itemCategory(d.id));
  });

  it('대표 아이템이 맞는 분류로 간다', async () => {
    const { itemCategory } = await import('../src/shared/gameplay/itemCategories');
    const { Item } = await import('../src/shared/gameplay/content/itemIds');
    expect(itemCategory(Item.GrassRope)).toBe('material');
    expect(itemCategory(Item.Cloth)).toBe('material');
    expect(itemCategory(Item.Plank)).toBe('block');
    expect(itemCategory(Item.Helm)).toBe('ship');
    expect(itemCategory(Item.Stove)).toBe('device');
    expect(itemCategory(Item.Axe)).toBe('tool');
    expect(itemCategory(Item.Backpack)).toBe('bag');
    expect(itemCategory(Item.Coin)).toBe('misc');
    expect(itemCategory(Item.Cannonball)).toBe('misc');
    expect(itemCategory(98)).toBe('cart'); // 야자수 상자
  });
});
