import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Item } from '../src/shared/gameplay/items';
import { Sim, type Target } from '../src/shared/sim';
import { cartBoxGroupOk } from '../src/shared/systems/building';
import { BlockStateSystem } from '../src/shared/systems/blockStates';
import type { Ship } from '../src/shared/ships/ship';
import { wheelBlockId } from '../src/shared/world/woods';
import { World } from '../src/shared/world/world';

const groundGen = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const y = cy * 16 + ly;
    d[lx + (lz << 4) + (ly << 8)] = y < 39 ? Block.Stone : y === 39 ? Block.Grass : 0;
  }
  return d;
};

describe('수레 상자 연결 제한', () => {
  it('한 층에서 가로 3 x 세로 3 까지만 이어 붙는다', () => {
    const w = new World({ autoGenerate: true, generate: groundGen() });
    for (let x = 0; x < 3; x++) for (let z = 0; z < 3; z++) w.setBlock(x, 40, z, Block.CartBox);
    expect(cartBoxGroupOk(w, 1, 40, 1)).toBe(true); // 3x3 은 된다
    w.setBlock(3, 40, 0, Block.CartBox); // 넓이 4
    expect(cartBoxGroupOk(w, 3, 40, 0)).toBe(false);
    w.setBlock(3, 40, 0, Block.Air);
    w.setBlock(0, 41, 0, Block.CartBox); // 위로 쌓기
    expect(cartBoxGroupOk(w, 0, 41, 0)).toBe(false);
  });
});

/** 수레: 상자 2칸(z 0,1), 양옆 바퀴 4개, 뒤쪽(z 2) 손잡이. 앞(-z)으로 민다 */
function buildCart(wheels = true) {
  const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
  for (let cx = -1; cx <= 0; cx++) for (let cz = 0; cz <= 3; cz++) sim.world.ensureChunk(cx, 2, cz); // 청크 경계를 피해 z 20 근처에 짓는다
  const Z = 20;
  sim.world.setBlock(0, 40, Z, Block.CartBox);
  sim.world.setBlock(0, 40, Z + 1, Block.CartBox);
  if (wheels) for (const z of [0, 1]) for (const x of [-1, 1]) sim.world.setBlock(x, 40, Z + z, wheelBlockId(0, x < 0 ? 3 : 1)); // 왼쪽은 서향, 오른쪽은 동향(바깥을 향함)
  sim.world.setBlock(0, 40, Z + 2, Block.CartHandle);
  const p = sim.addPlayer(0.5, 40, Z + 3.7);
  p.yaw = 0; // 앞 = -z
  const handle: Target = { kind: 'world', id: Block.CartHandle, x: 0, y: 40, z: Z + 2, nx: 0, ny: 1, nz: 0, dist: 1 };
  return { sim, p, handle };
}
/** 조립된 수레에서 상자 칸 하나의 자리 (구조물 로컬 좌표) */
function boxPlace(s: Ship) {
  for (let i = 0; i < s.solid.length; i += 3) {
    if (s.body.getBlock(s.solid[i], s.solid[i + 1], s.solid[i + 2]) === Block.CartBox) return { kind: 'ship' as const, ship: s, x: s.solid[i], y: s.solid[i + 1], z: s.solid[i + 2] };
  }
  throw new Error('상자 없음');
}
const walk = (sim: Sim, secs: number, forward = 1) => {
  for (let i = 0; i < Math.round(secs / TICK_DT); i++) sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: forward }]);
};

describe('수레 끌기', () => {
  it('손잡이를 쓰면 땅의 블록이 수레(구조물)로 조립되고 손잡이를 잡는다', () => {
    const { sim, p, handle } = buildCart();
    const r = sim.use(p, handle)!;
    expect(r.type).toBe('carted');
    expect(sim.ships).toHaveLength(1);
    expect(sim.ships[0].wheels.length / 3).toBe(4);
    expect(p.cart).toBe(sim.ships[0].id);
    // 다시 쓰면 놓는다
    sim.use(p, { ...handle, kind: 'ship', ship: sim.ships[0], x: 0, y: 0, z: 0 });
    expect(p.cart).toBe(0);
  });

  it('바퀴가 있으면 플레이어가 걷는 대로 수레가 따라온다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    const z0 = s.z;
    walk(sim, 3, -1); // 손잡이에서 멀어지는 쪽(+z)으로 걷는다: 수레가 줄에 끌려 따라온다
    expect(s.z).toBeGreaterThan(z0 + 3);
    expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeLessThan(5); // 멀리 떨어지지 않는다
    expect(p.cart).toBe(s.id);
  });

  it('바퀴가 없으면 땅에 끌려서 거의 못 움직인다', () => {
    const { sim, p, handle } = buildCart(false);
    sim.use(p, handle);
    const s = sim.ships[0];
    const z0 = s.z;
    walk(sim, 3, -1);
    expect(s.z - z0).toBeLessThan(2.5);
  });

  it('짐이 300kg을 넘으면 못 끈다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    const st = sim.blockStates.stateAt(boxPlace(s));
    expect(st).toBeDefined();
    // 돌 21개 = 315kg (칸당 한도와 상관없이 상태에 직접 넣는다)
    for (const slot of s.body.states.values()) slot.slots.cargo = { [Item.Stone]: 21 };
    expect(sim.cart.cargoKg(s)).toBeGreaterThan(300);
    expect(sim.cart.pullScale(sim.cart.cargoKg(s))).toBe(0);
    const z0 = s.z;
    walk(sim, 3, -1);
    expect(s.z - z0).toBeLessThan(1.5);
  });

  it('짐 무게: 300kg 까지는 끌 수 있고 넘으면 못 끈다 (그 아래는 무게만큼 물리로 느려진다)', () => {
    const { sim } = buildCart();
    expect(sim.cart.pullScale(150)).toBe(1);
    expect(sim.cart.pullScale(151)).toBe(1); // 150kg 를 넘어도 힘을 따로 깎지 않는다
    expect(sim.cart.pullScale(300)).toBe(1);
    expect(sim.cart.pullScale(301)).toBe(0); // 사람 힘의 한계
  });

  it('손잡이를 잡으면 달리기를 못 하고(점프는 된다), 상자 칸은 50kg까지 담긴다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const f = sim.vitals.filterInput(p, { ...emptyInput(), sprint: true, jump: true });
    expect(f.sprint).toBe(false);
    expect(f.jump).toBe(true); // 점프는 된다 (턱 오르기)
    const s = sim.ships[0];
    const place = boxPlace(s);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Stone, 4); // 15kg씩
    const key = inv.allKeys().find((k) => k === Item.Stone)!;
    p.x = s.x; p.z = s.z; // 가까이
    const r = sim.blockStates.transfer(p, place as never, 'cargo', key, 4, 'in');
    expect(r.moved).toBe(4); // 상자 2칸이 합쳐져 100kg 이라 4개(60kg)가 다 들어간다
    void BlockStateSystem;
  });
});

describe('나무 종류별 수레 (world/woods.ts 표)', () => {
  it('나무마다 블록, 아이템, 레시피, 모델이 빠짐없이 만들어진다', async () => {
    const { WOODS, cartBlockId, cartItemId, wheelBlockId } = await import('../src/shared/world/woods');
    const { BLOCK_BASE, BLOCK_INFO } = await import('../src/shared/world/blocks');
    const { BLOCK_MODEL } = await import('../src/shared/world/blockmodels');
    const { MATERIAL } = await import('../src/shared/world/materials');
    const { ITEMS } = await import('../src/shared/gameplay/itemRegistry');
    const { RECIPES } = await import('../src/shared/gameplay/recipes');
    expect(cartBlockId(WOODS.length - 1, 2)).toBeLessThan(256);
    const ids = new Set<number>();
    WOODS.forEach((wd, w) => {
      for (let p = 0; p < 3; p++) {
        const b = cartBlockId(w, p), it = cartItemId(w, p);
        expect(ids.has(b)).toBe(false);
        ids.add(b);
        expect(BLOCK_INFO[b].name).toContain(wd.name);
        expect(BLOCK_MODEL[b]).toBeDefined();
        expect(BLOCK_BASE[b]).toBe(38 + p);
        if (p === 1) for (let f = 0; f < 4; f++) expect(BLOCK_MODEL[wheelBlockId(w, f)]).toBeDefined();
        expect(MATERIAL[b]?.yield?.[0]).toBe(it);
        expect(ITEMS[it].block).toBe(b);
      }
      for (const part of ['box', 'wheel', 'handle']) {
        const r = RECIPES.find((x) => x.id === (w === 0 ? `cart_${part}` : `cart_${part}_${wd.key}`));
        expect(r, `${wd.key} ${part}`).toBeDefined();
        expect(r!.inputs.some(([i]) => i === wd.plank)).toBe(true);
        expect(r!.group?.id).toBe(`cart_${part}`); // 제작 창에서는 나무 종류가 한 줄로 묶인다
      }
    });
  });

  it('참나무 수레 상자는 참나무 판자로 만들고, 다른 나무와 섞어 이어 붙여도 된다', () => {
    const w = new World({ autoGenerate: true, generate: groundGen() });
    w.setBlock(0, 40, 0, 38 + 0);
    w.setBlock(1, 40, 0, 38 + 12); // 참나무 상자
    expect(cartBoxGroupOk(w, 1, 40, 0)).toBe(true);
  });
});

describe('이어 붙은 수레 상자는 용량을 합쳐 쓴다', () => {
  it('상자 2칸이면 100kg 까지 실리고, 어느 칸에서 열어도 같은 짐이 보인다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    const boxes: ReturnType<typeof boxPlace>[] = [];
    for (let i = 0; i < s.solid.length; i += 3) if (s.body.getBlock(s.solid[i], s.solid[i + 1], s.solid[i + 2]) === Block.CartBox) boxes.push({ kind: 'ship', ship: s, x: s.solid[i], y: s.solid[i + 1], z: s.solid[i + 2] });
    expect(boxes).toHaveLength(2);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Stone, 4); // 15kg씩 (가방 무게 한도 때문에 나눠 넣는다)
    p.x = s.x; p.z = s.z;
    sim.blockStates.transfer(p, boxes[1], 'cargo', Item.Stone, 4, 'in');
    inv.add(Item.Stone, 4);
    const r = sim.blockStates.transfer(p, boxes[0], 'cargo', Item.Stone, 4, 'in');
    expect(r.moved).toBe(2); // 60kg + 30kg = 90kg, 100kg 안에서 2개만 더
    const v0 = sim.blockStates.view(p, boxes[0])!, v1 = sim.blockStates.view(p, boxes[1])!;
    expect(v0.slots[0].capacity).toBe(100);
    expect(v0.slots[0].used).toBeCloseTo(90, 5);
    expect(v1.slots[0].used).toBeCloseTo(90, 5);
    expect(sim.cart.cargoKg(s)).toBeCloseTo(90, 5);
    const out = sim.blockStates.transfer(p, boxes[0], 'cargo', Item.Stone, 2, 'out'); // 다른 칸에 쌓인 짐도 꺼낼 수 있다
    expect(out.moved).toBe(2);
    expect(sim.cart.cargoKg(s)).toBeCloseTo(60, 5);
  });
});

describe('수레 바퀴는 누른 면에 붙는다', () => {
  it('상자의 동쪽 면을 누르면 동향, 남쪽 면을 누르면 남향 바퀴가 놓인다', () => {
    const { sim, p } = buildCart(false);
    const Z = 20;
    const click = (x: number, z: number, nx: number, nz: number): Target => ({ kind: 'world', id: Block.CartBox, x, y: 40, z, nx, ny: 0, nz, dist: 1 });
    expect(sim.building.placeAt(click(0, Z, 1, 0), Block.CartWheel, p)).toBe(true);
    expect(sim.world.getBlock(1, 40, Z)).toBe(wheelBlockId(0, 1));
    expect(sim.building.placeAt(click(0, Z, -1, 0), Block.CartWheel, p)).toBe(true);
    expect(sim.world.getBlock(-1, 40, Z)).toBe(wheelBlockId(0, 3));
    expect(sim.building.placeAt(click(0, Z + 1, 0, 1), Block.CartWheel, p)).toBe(false); // 그 자리는 손잡이가 있다
  });
});

const stepGen = () => (_cx: number, cy: number, cz: number): Uint8Array => {
  const d = new Uint8Array(4096);
  const top = cz >= 2 ? 40 : 39; // z 32 부터 한 칸 높은 턱
  for (let ly = 0; ly < 16; ly++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const y = cy * 16 + ly;
    d[lx + (lz << 4) + (ly << 8)] = y < top ? Block.Stone : y === top ? Block.Grass : 0;
  }
  return d;
};

describe('수레로 턱 오르기와 점프', () => {
  it('손잡이를 잡고 한 칸 높은 턱(점프)을 올라가면 수레도 따라 올라온다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: stepGen() });
    for (let cx = -1; cx <= 0; cx++) for (let cz = 0; cz <= 4; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    const Z = 22;
    sim.world.setBlock(0, 40, Z, Block.CartBox);
    sim.world.setBlock(0, 40, Z + 1, Block.CartBox);
    for (const z of [0, 1]) for (const x of [-1, 1]) sim.world.setBlock(x, 40, Z + z, wheelBlockId(0, x < 0 ? 3 : 1));
    sim.world.setBlock(0, 40, Z + 2, Block.CartHandle);
    const p = sim.addPlayer(0.5, 40, Z + 3.7);
    p.yaw = 0;
    sim.use(p, { kind: 'world', id: Block.CartHandle, x: 0, y: 40, z: Z + 2, nx: 0, ny: 1, nz: 0, dist: 1 });
    const s = sim.ships[0];
    // 뒤(+z)로 걸어 턱(z 32)을 넘는다. 턱 앞에서는 점프한다
    let maxY = 0;
    for (let i = 0; i < Math.round(14 / TICK_DT); i++) {
      sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: -1, jump: p.z > 29 && p.z < 33 }]);
      maxY = Math.max(maxY, s.y);
    }
    expect(p.z).toBeGreaterThan(34); // 플레이어가 턱을 넘었다
    expect(s.z).toBeGreaterThan(32); // 수레도 턱을 넘었다
    expect(s.y).toBeGreaterThan(40.9); // 높아진 땅 위에 올라와 있다
  });
});

describe('수레 손잡이도 누른 면에 붙는다', () => {
  it('상자 옆면에 놓으면 그쪽을 향하고, 조립된 수레의 선박 메시에서 숨겨지지 않는다', async () => {
    const { handleBlockId } = await import('../src/shared/world/woods');
    const { BLOCK_HIDDEN, BLOCK_ENTITY } = await import('../src/shared/world/blocks');
    const { sim, p } = buildCart(false);
    const Z = 20;
    const click = (x: number, z: number, nx: number, nz: number): Target => ({ kind: 'world', id: Block.CartBox, x, y: 40, z, nx, ny: 0, nz, dist: 1 });
    expect(sim.building.placeAt(click(0, Z, 1, 0), Block.CartHandle, p)).toBe(true);
    expect(sim.world.getBlock(1, 40, Z)).toBe(handleBlockId(0, 1));
    for (let f = 0; f < 4; f++) {
      expect(BLOCK_ENTITY[handleBlockId(0, f)]).toBe(1); // 걸리지 않고 지나간다
      expect(BLOCK_HIDDEN[handleBlockId(0, f)]).toBe(0); // 하지만 보인다
    }
  });
});

describe('수레가 손잡이 쪽으로 방향을 틀며 따라온다', () => {
  it('옆으로 걸으면 수레가 돌아 손잡이가 플레이어 뒤를 따라오고, 청크 경계를 넘어도 걸리지 않는다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
    for (let cx = -4; cx <= 4; cx++) for (let cz = 0; cz <= 6; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    const Z = 20;
    for (const z of [0, 1]) {
      sim.world.setBlock(0, 40, Z + z, Block.CartBox);
      for (const x of [-1, 1]) sim.world.setBlock(x, 40, Z + z, wheelBlockId(0, x < 0 ? 3 : 1));
    }
    sim.world.setBlock(0, 40, Z + 2, Block.CartHandle);
    const p = sim.addPlayer(0.5, 40, Z + 3.7);
    p.yaw = 0;
    sim.use(p, { kind: 'world', id: Block.CartHandle, x: 0, y: 40, z: Z + 2, nx: 0, ny: 1, nz: 0, dist: 1 });
    const s = sim.ships[0];
    const z0 = s.z;
    walk(sim, 6, -1); // 뒤(+z)로 20 m 가까이: z 32 (청크 경계)를 지난다
    expect(s.z - z0).toBeGreaterThan(12);
    walk(sim, 4, 0);
    for (let i = 0; i < Math.round(4 / TICK_DT); i++) sim.tick(TICK_DT, [{ ...emptyInput(), moveX: 1 }]); // 옆(+x)으로 걷는다
    const h = s.localToWorld(0.5, 0.5, 0.5, { x: 0, y: 0, z: 0 });
    expect(Math.hypot(p.x - h.x, p.z - h.z)).toBeLessThan(3.5); // 손잡이가 플레이어를 따라왔다
    expect(p.cart).toBe(s.id);
    const yaw = Math.atan2(2 * (s.q.w * s.q.y + s.q.x * s.q.z), 1 - 2 * (s.q.y * s.q.y + s.q.x * s.q.x));
    expect(Math.abs(Math.abs(yaw) - Math.PI / 2)).toBeLessThan(0.5); // 수레가 옆을 향하도록 돌았다
  });
});

describe('가만히 두어 잠든 수레도 잡고 끌면 깨어나 움직인다', () => {
  it('손잡이를 잡기 전에 한참 두어 잠들었어도 끌린다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    sim.cart.release(p, s);
    p.x = 0.5; p.z = 20 + 3.7;
    for (let i = 0; i < Math.round(30 / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]); // 30초 가만히
    expect(s.asleep).toBe(true);
    const [cx, cy, cz] = [s.cartHandles[0], s.cartHandles[1], s.cartHandles[2]];
    sim.cart.grab(p, s, cx, cy, cz);
    const z0 = s.z;
    walk(sim, 4, -1);
    expect(s.z - z0).toBeGreaterThan(3);
  });
});

describe('바퀴가 서로 나란하면 어느 면에 붙였든 굴러간다', () => {
  it('바퀴 축이 수레 길이 방향(끄는 방향)과 같아도 수레가 돌아서 굴러 따라온다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
    for (let cx = -4; cx <= 4; cx++) for (let cz = 0; cz <= 6; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    const Z = 20;
    for (const z of [0, 1]) {
      sim.world.setBlock(0, 40, Z + z, Block.CartBox);
      sim.world.setBlock(-1, 40, Z + z, wheelBlockId(0, 0)); // 북향 바퀴 (축이 z): 길이 방향으로는 안 구르는 바퀴
      sim.world.setBlock(1, 40, Z + z, wheelBlockId(0, 0));
    }
    sim.world.setBlock(0, 40, Z + 2, Block.CartHandle);
    const p = sim.addPlayer(0.5, 40, Z + 3.7);
    p.yaw = 0;
    sim.use(p, { kind: 'world', id: Block.CartHandle, x: 0, y: 40, z: Z + 2, nx: 0, ny: 1, nz: 0, dist: 1 });
    const s = sim.ships[0];
    walk(sim, 8, -1);
    expect(p.cart).toBe(s.id); // 놓치지 않았다
    expect(Math.hypot(s.x, s.z - (Z + 1))).toBeGreaterThan(8); // 한참 끌려왔다
  });

  it('가만히 서서 손잡이를 잡고 있어도 수레 쪽으로 걸어갈 수 있다(완전히 막히지 않는다)', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    p.z = s.z + 5; // 줄이 끝까지 당겨진 거리에서 시작
    const z0 = p.z;
    walk(sim, 2, 1); // 수레 쪽(-z)으로 걷는다
    expect(z0 - p.z).toBeGreaterThan(1);
  });
});

describe('지나갈 수 있는 블록도 지형과는 부딪힌다', () => {
  it('손잡이 블록 하나뿐인 구조물이 땅 밑으로 꺼지지 않고 땅 위에 얹힌다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
    for (let cx = -1; cx <= 0; cx++) for (let cz = 0; cz <= 2; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    sim.world.setBlock(0, 41, 20, Block.CartHandle); // 땅(y 39) 위 두 칸 공중
    const p = sim.addPlayer(3.5, 40, 22.5);
    sim.use(p, { kind: 'world', id: Block.CartHandle, x: 0, y: 41, z: 20, nx: 0, ny: 1, nz: 0, dist: 1 });
    sim.cart.release(p, sim.ships[0]);
    const s = sim.ships[0];
    for (let i = 0; i < Math.round(6 / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]);
    expect(s.y).toBeGreaterThan(40); // 땅(윗면 y 40) 밑으로 꺼지지 않았다
    expect(s.y).toBeLessThan(41.5); // 떨어져 땅에 얹혔다
  });
});

describe('제작은 가까운 보관함의 재료도 쓴다', () => {
  it('수레 상자에 든 판자로 가방이 비어도 제작이 되고, 실패하면 그대로 돌아온다', async () => {
    const { RECIPES } = await import('../src/shared/gameplay/recipes');
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    sim.cart.release(p, s);
    const inv = sim.inventoryOf(p);
    inv.add(Item.Plank, 3); // 한 번에 들 수 있는 만큼
    p.x = s.x; p.z = s.z;
    const place = boxPlace(s);
    expect(sim.blockStates.transfer(p, place, 'cargo', Item.Plank, 3, 'in').moved).toBe(3);
    expect(inv.count(Item.Plank)).toBe(0);
    const rudder = RECIPES.find((r) => r.id === 'rudder')!; // 판자 2 -> 방향타
    expect(sim.poolCount(p, Item.Plank)).toBe(3);
    expect(sim.canCraftNow(p, rudder).ok).toBe(true);
    expect(sim.craft(p, rudder).ok).toBe(true);
    expect(inv.count(Item.Rudder)).toBe(1);
    expect(sim.poolCount(p, Item.Plank)).toBe(1); // 상자에서 2개 쓰였다
    // 멀어지면 못 쓴다
    p.x = s.x + 20;
    expect(sim.poolCount(p, Item.Plank)).toBe(0);
    expect(sim.craft(p, rudder).ok).toBe(false);
  });
});

describe('수레 속도, 턱 오르기 자세, 타기', () => {
  const speedOf = (cargoKg: number) => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    if (cargoKg > 0) sim.blockStates.stateAt(boxPlace(s))!.slots.cargo = { [Item.Stone]: Math.round(cargoKg / 15) };
    walk(sim, 3, -1); // 가속
    const z0 = p.z;
    walk(sim, 3, -1);
    return (p.z - z0) / 3;
  };
  it('빈 수레는 기본 속도의 90%, 짐이 60kg 늘 때마다 10%p 느려진다', () => {
    const base = 5; // CONFIG.player.walk
    expect(speedOf(0)).toBeGreaterThan(base * 0.8);
    expect(speedOf(0)).toBeLessThan(base * 0.95);
    expect(speedOf(60)).toBeGreaterThan(base * 0.7);
    expect(speedOf(60)).toBeLessThan(base * 0.85);
    expect(speedOf(120)).toBeGreaterThan(base * 0.6);
    expect(speedOf(120)).toBeLessThan(base * 0.75);
  });

  it('턱을 오를 때 수레는 수평을 유지하고 뒤집히지 않는다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: stepGen() });
    for (let cx = -1; cx <= 0; cx++) for (let cz = 0; cz <= 4; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    const Z = 22;
    for (const z of [0, 1]) { sim.world.setBlock(0, 40, Z + z, Block.CartBox); for (const x of [-1, 1]) sim.world.setBlock(x, 40, Z + z, wheelBlockId(0, x < 0 ? 3 : 1)); }
    sim.world.setBlock(0, 40, Z + 2, Block.CartHandle);
    const p = sim.addPlayer(0.5, 40, Z + 3.7);
    sim.use(p, { kind: 'world', id: Block.CartHandle, x: 0, y: 40, z: Z + 2, nx: 0, ny: 1, nz: 0, dist: 1 });
    const s = sim.ships[0];
    let worstUp = 1;
    for (let i = 0; i < Math.round(14 / TICK_DT); i++) {
      sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: -1, jump: p.z > 29 && p.z < 33 }]);
      worstUp = Math.min(worstUp, s.R[4]); // 위쪽 축이 얼마나 위를 향하나 (1 = 수평)
    }
    expect(s.z).toBeGreaterThan(33);
    expect(s.y).toBeGreaterThan(40.9);
    expect(worstUp).toBeGreaterThan(0.9); // 25도 넘게 기울지 않았다
  });

  it('속이 빈 수레 상자 안에 서 있으면 수레와 함께 움직인다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    sim.cart.release(p, s);
    const rider = sim.addPlayer(s.x, s.y + 1.5, s.z); // 상자 위에서 떨어져 안에 선다
    for (let i = 0; i < Math.round(3 / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput(), emptyInput()]);
    expect(rider.y).toBeGreaterThan(s.y - 0.2); // 바닥판 위에 서 있다 (땅까지 안 떨어졌다)
    expect(rider.y).toBeLessThan(s.y + 1.2);
  });
});
