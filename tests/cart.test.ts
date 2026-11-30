import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Item } from '../src/shared/gameplay/items';
import { Sim, type Target } from '../src/shared/sim';
import { cartBoxGroupOk } from '../src/shared/systems/building';
import { BlockStateSystem } from '../src/shared/systems/blockStates';
import type { Ship } from '../src/shared/ships/ship';
import { rampBlockId, wheelBlockId } from '../src/shared/world/woods';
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
  it('상자의 동쪽 면을 누르면 동향, 서쪽 면을 누르면 서향 바퀴가 놓인다', () => {
    const { sim, p } = buildCart(false);
    const Z = 20;
    const click = (x: number, z: number, nx: number, nz: number): Target => ({ kind: 'world', id: Block.CartBox, x, y: 40, z, nx, ny: 0, nz, dist: 1 });
    expect(sim.building.placeAt(click(0, Z, 1, 0), Block.CartWheel, p)).toBe(true); // 바퀴를 이어 붙이면 구조물로 조립된다
    const s = sim.ships[0];
    const wheelIds: number[] = [];
    for (let i = 0; i < s.wheels.length; i += 3) wheelIds.push(s.body.getBlock(s.wheels[i], s.wheels[i + 1], s.wheels[i + 2]));
    expect(wheelIds).toEqual([wheelBlockId(0, 1)]); // 동향
    // 이미 구조물이 된 수레의 서쪽 면에도 놓을 수 있다
    const bx = s.solid; let box: [number, number, number] | null = null;
    for (let i = 0; i < bx.length; i += 3) if (s.body.getBlock(bx[i], bx[i + 1], bx[i + 2]) === Block.CartBox) { box = [bx[i], bx[i + 1], bx[i + 2]]; break; }
    expect(sim.building.placeAt({ kind: 'ship', ship: s, id: Block.CartBox, x: box![0], y: box![1], z: box![2], nx: -1, ny: 0, nz: 0, dist: 1 }, Block.CartWheel, p)).toBe(true);
    expect(s.body.getBlock(box![0] - 1, box![1], box![2])).toBe(wheelBlockId(0, 3)); // 서향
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

describe('경사 블록으로 한 칸 턱 오르기', () => {
  const build = (ramp: boolean) => {
    const sim = new Sim(1, { autoGenerate: true, generate: stepGen() });
    for (let cx = -1; cx <= 0; cx++) for (let cz = 0; cz <= 4; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    if (ramp) for (const x of [-1, 0, 1]) sim.world.setBlock(x, 40, 31, rampBlockId(0, 2)); // 남쪽(+z)으로 높아지는 경사: 턱(z 32)과 이어진다
    const Z = 22;
    for (const z of [0, 1]) { sim.world.setBlock(0, 40, Z + z, Block.CartBox); for (const x of [-1, 1]) sim.world.setBlock(x, 40, Z + z, wheelBlockId(0, x < 0 ? 3 : 1)); }
    sim.world.setBlock(0, 40, Z + 2, Block.CartHandle);
    const p = sim.addPlayer(0.5, 40, Z + 3.7);
    sim.use(p, { kind: 'world', id: Block.CartHandle, x: 0, y: 40, z: Z + 2, nx: 0, ny: 1, nz: 0, dist: 1 });
    return { sim, p, s: sim.ships[0] };
  };
  it('경사 블록을 놓으면 수레가 굴러서 한 칸 턱 위로 올라가고 뒤집히지 않는다', () => {
    const { sim, p, s } = build(true);
    let worstUp = 1;
    for (let i = 0; i < Math.round(14 / TICK_DT); i++) {
      sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: -1 }]);
      worstUp = Math.min(worstUp, s.R[4]);
    }
    expect(p.z).toBeGreaterThan(34);
    expect(s.z).toBeGreaterThan(33); // 수레도 턱 위에 올라왔다
    expect(s.y).toBeGreaterThan(40.9);
    expect(worstUp).toBeGreaterThan(0.6); // 경사를 오르며 기울지만 뒤집히지는 않는다
  });
  it('경사 블록이 없으면 한 칸 턱에서 막힌다 (자동으로 오르지 않는다)', () => {
    const { sim, s } = build(false);
    for (let i = 0; i < Math.round(14 / TICK_DT); i++) sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: -1 }]);
    expect(s.z).toBeLessThan(32.5);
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
    p.x = 0.5; p.z = 20 + 9; // 멀리 떨어져 있어야 잠든다 (가까이 선 플레이어는 잠든 구조물을 깨운다)
    for (let i = 0; i < Math.round(30 / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]); // 30초 가만히
    expect(s.asleep).toBe(true);
    p.z = 20 + 3.7;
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
    const p = sim.addPlayer(0.5, 40, 21.7);
    sim.use(p, { kind: 'world', id: Block.CartHandle, x: 0, y: 41, z: 20, nx: 0, ny: 1, nz: 0, dist: 1 });
    sim.cart.release(p, sim.ships[0]);
    const s = sim.ships[0];
    for (let i = 0; i < Math.round(6 / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]);
    expect(s.y).toBeGreaterThan(39.8); // 땅(윗면 y 40) 밑으로 꺼지지 않았다 (손잡이 모양이 칸 아래쪽은 비어 있어 칸 중심이 약간 내려간다)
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

  it('보관함은 약 3칸(3.2m)까지, 그보다 멀면 못 쓴다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    sim.cart.release(p, s);
    p.x = s.x; p.z = s.z;
    sim.blockStates.transfer(p, boxPlace(s), 'cargo', Item.Plank, 0, 'in');
    sim.blockStates.stateAt(boxPlace(s))!.slots.cargo = { [Item.Plank]: 3 };
    p.x = s.x + 3.0;
    expect(sim.poolCount(p, Item.Plank)).toBe(3);
    p.x = s.x + 4.5;
    expect(sim.poolCount(p, Item.Plank)).toBe(0);
  });
});

describe('수레 속도, 타기', () => {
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

  it('속이 빈 수레 상자 안에 서 있으면 수레와 함께 움직인다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    sim.cart.release(p, s);
    const rider = sim.addPlayer(s.x, s.y + 1.5, s.z); // 상자 위에서 떨어져 안에 선다
    for (let i = 0; i < Math.round(3 / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput(), emptyInput()]);
    expect(rider.y).toBeGreaterThan(40.2); // 바닥판 위에 서 있다 (땅 높이 40 보다 위)
    expect(rider.y).toBeLessThan(s.y + 1.2);
  });
});

describe('구조물 전용 블록을 이어 붙이면 알아서 조립된다', () => {
  it('상자 옆에 바퀴를 놓으면 바퀴 달린 구조물이 되고, 바퀴 없이 손잡이만으로는 안 된다', () => {
    const { sim, p } = buildCart(false);
    const Z = 20;
    const click = (x: number, z: number, nx: number, nz: number): Target => ({ kind: 'world', id: Block.CartBox, x, y: 40, z, nx, ny: 0, nz, dist: 1 });
    // 바퀴 없이 상자 둘과 손잡이: 아직 땅 위 블록이다
    expect(sim.ships).toHaveLength(0);
    // 바퀴를 상자 옆면에 붙이면 이어진 덩어리가 구조물로 조립된다
    expect(sim.building.placeAt(click(0, Z, 1, 0), Block.CartWheel, p)).toBe(true);
    expect(sim.ships).toHaveLength(1);
    expect(sim.ships[0].wheels.length / 3).toBe(1);
    expect(sim.building.assembledNote).toContain('조립');
    expect(sim.world.getBlock(0, 40, Z)).toBe(0); // 월드의 블록은 구조물로 옮겨졌다
  });

  it('바퀴 없이 단독으로 놓은 바퀴나 이어진 블록이 없는 바퀴는 그냥 블록이다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
    for (let cx = -1; cx <= 0; cx++) for (let cz = 0; cz <= 1; cz++) sim.world.ensureChunk(cx, 2, cz);
    const p = sim.addPlayer(9.5, 40, 9.5);
    const ground: Target = { kind: 'world', id: Block.Grass, x: 5, y: 39, z: 5, nx: 0, ny: 1, nz: 0, dist: 1 };
    expect(sim.building.placeAt(ground, Block.CartWheel, p)).toBe(true);
    expect(sim.ships).toHaveLength(0); // 홀로 놓인 바퀴: 조립하지 않는다
  });
});

describe('경사 블록', () => {
  it('플레이어가 경사 블록을 걸어서 올라 한 칸 높은 곳에 선다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
    for (let cx = -1; cx <= 0; cx++) for (let cz = 0; cz <= 2; cz++) for (let cy = 1; cy <= 3; cy++) sim.world.ensureChunk(cx, cy, cz);
    for (let x = -2; x <= 2; x++) {
      sim.world.setBlock(x, 40, 30, rampBlockId(0, 0)); // 북쪽(-z)으로 높아지는 경사
      for (let z = 20; z <= 29; z++) sim.world.setBlock(x, 40, z, Block.Stone); // 위쪽 단
    }
    const p = sim.addPlayer(0.5, 40, 33.5);
    p.yaw = 0; // 북을 본다
    for (let i = 0; i < Math.round(2 / TICK_DT); i++) sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: 1 }]);
    expect(p.z).toBeLessThan(29); // 경사를 지나 위쪽 단에 올랐다
    expect(p.y).toBeGreaterThan(40.9);
  });

  it('판자 한 장을 깎으면 경사 블록 둘이 나오고, 나무마다 따로 있다', async () => {
    const { RECIPES } = await import('../src/shared/gameplay/recipes');
    const { WOODS, cartItemId } = await import('../src/shared/world/woods');
    const { ITEMS } = await import('../src/shared/gameplay/itemRegistry');
    const r = RECIPES.find((x) => x.id === 'ramp_oak')!;
    expect(r.output).toEqual([cartItemId(2, 5), 2]);
    expect(ITEMS[cartItemId(2, 5)].name).toContain('경사');
    expect(WOODS.length).toBeGreaterThan(2);
  });
});

describe('끄는 수레에 치이지 않는다', () => {
  it('걷다가 멈춰도 수레가 플레이어를 들이받지 않고, 자기 수레에는 다치지 않는다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    walk(sim, 4, -1); // 손잡이에서 멀어지는 쪽으로 걸어 속도를 낸다
    const h0 = p.health;
    let minD = 99;
    for (let i = 0; i < Math.round(4 / TICK_DT); i++) {
      sim.tick(TICK_DT, [emptyInput()]); // 갑자기 멈춘다
      const h = s.localToWorld(s.cartHandles[0] + 0.5, s.cartHandles[1] + 0.5, s.cartHandles[2] + 0.5, { x: 0, y: 0, z: 0 });
      minD = Math.min(minD, Math.hypot(p.x - h.x, p.z - h.z));
    }
    expect(p.health).toBe(h0);
    expect(minD).toBeGreaterThan(0.7); // 손잡이가 몸에 파고들지 않는다
    expect(Math.hypot(s.vx, s.vz)).toBeLessThan(0.3); // 같이 섰다
  });

  it('자기가 끄는 수레가 빠른 속도로 부딪혀도 그 플레이어는 피해를 입지 않는다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    p.x = s.x; p.z = s.z + 0.2; // 상자 안쪽 가까이
    s.vz = -20; // 플레이어 쪽으로 빠르게
    const h0 = p.health;
    sim.tick(TICK_DT, [emptyInput()]);
    expect(p.health).toBe(h0);
  });
});

describe('뒤집힌 수레', () => {
  it('뒤집혀 바퀴가 땅에 닿지 않으면 굴러가지 않고 끌려가기만 한다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    sim.cart.release(p, s);
    // 거꾸로 뒤집는다 (z 축으로 180도)
    s.q.set(0, 0, 1, 0);
    s.updateR();
    s.y += 1.5;
    p.x = s.x + 0.5; p.z = s.z + 3.7;
    for (let i = 0; i < Math.round(2 / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]); // 가라앉아 쉰다
    expect(s.R[4]).toBeLessThan(-0.5); // 뒤집힌 채
    expect(s.wheelsTouching).toBe(0);
    sim.cart.grab(p, s, s.cartHandles[0], s.cartHandles[1], s.cartHandles[2]);
    const z0 = s.z;
    walk(sim, 4, -1);
    expect(Math.abs(s.z - z0)).toBeLessThan(4); // 땅에 끌려서 굴러갈 때(약 12 m)보다 훨씬 덜 움직인다
    // 바퀴는 땅에 닿은 것만 돈다 (화면)
    expect([...s.wheelGround].every((g) => g === 0)).toBe(true);
  });
});

describe('수레 위의 바닥 아이템과 탄 사람은 무게로 센다', () => {
  it('상자 안에 떨어진 아이템은 보관함에 저절로 담기고, 용량이 넘치면 밖으로 튕겨 나간다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    sim.cart.release(p, s);
    p.x = s.x + 8; // 멀리 (잠든 수레를 깨우지 않게)
    const box = boxPlace(s);
    // 상자 칸 안쪽 위에서 돌 10개(150kg)를 떨어뜨린다: 상자 2칸 = 100kg 이라 6개(90kg)만 담긴다
    const top = s.localToWorld(box.x + 0.5, box.y + 1.0, box.z + 0.5, { x: 0, y: 0, z: 0 });
    sim.dropSystem.spawnDrop(Item.Stone, 10, top.x, top.y, top.z, 0, 0, 0);
    for (let i = 0; i < Math.round(3 / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]);
    expect(sim.cart.cargoKg(s)).toBeGreaterThan(80); // 상자에 담긴 90kg 안팎
    expect(sim.cart.cargoKg(s)).toBeLessThan(100.1); // 용량 100kg 을 넘지 않는다
    const loose = sim.dropSystem.list.filter((d) => d.item === Item.Stone).reduce((m, d) => m + d.n, 0);
    expect(loose).toBe(4); // 못 담은 4개는 밖에 남아 있다
  });

  it('수레 위에 얹힌 바닥 아이템과 올라탄 사람의 몸무게도 짐 무게에 들어간다', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    const s = sim.ships[0];
    const base = sim.cart.cargoKg(s);
    const d = sim.dropSystem.spawnDrop(Item.Stone, 4, s.x + 3, s.y + 5, s.z, 0, 0, 0); // 상자 밖이지만 수레에 얹힌 것으로 친다
    d.ship = s.id;
    expect(sim.cart.cargoKg(s)).toBeCloseTo(base + 4 * 15, 5);
    d.n = 0;
    const rider = sim.addPlayer(s.x, s.y + 1, s.z);
    rider.groundShip = s.id;
    expect(sim.cart.cargoKg(s)).toBeGreaterThan(base + 60); // 사람 몸무게(수십 kg) 반영
    expect(sim.cart.cartSpeed(sim.cart.cargoKg(s))).toBeLessThan(sim.cart.cartSpeed(base));
    // 끄는 사람 자신은 세지 않는다
    expect(sim.cart.cargoKg(s) - base).toBeCloseTo(rider.mass, 5);
  });
});

describe('손잡이는 한 칸 거리에서만 잡고, 잡은 거리가 그대로 유지된다', () => {
  it('멀리서는 잡을 수 없다', () => {
    const { sim, p, handle } = buildCart();
    p.x += 6;
    sim.use(p, handle);
    expect(p.cart).toBe(0);
  });

  it('잡은 뒤 걸어도 손잡이와의 거리가 거의 변하지 않는다 (방향은 자유)', () => {
    const { sim, p, handle } = buildCart();
    sim.use(p, handle);
    expect(p.cart).toBeGreaterThan(0);
    const d0 = p.cartDist;
    const s = sim.ships[0];
    const dist = () => {
      const [cx, cy, cz] = p.cartCell;
      const h = s.localToWorld(cx + 0.5, cy + 0.5, cz + 0.5, { x: 0, y: 0, z: 0 });
      return Math.hypot(p.x - h.x, p.z - h.z);
    };
    let worst = 0;
    for (let i = 0; i < Math.round(6 / TICK_DT); i++) {
      sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: i < 200 ? 1 : 0, moveX: i >= 200 && i < 300 ? 1 : 0 }]);
      if (i > 60) worst = Math.max(worst, Math.abs(dist() - d0));
    }
    expect(worst).toBeLessThan(0.3);
  });
});
