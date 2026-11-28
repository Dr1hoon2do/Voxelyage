import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Item, starterKit } from '../src/shared/gameplay/items';
import { Ship } from '../src/shared/ships/ship';
import { Sim, type Target } from '../src/shared/sim';
import { findUnsupported } from '../src/shared/world/structure';
import { World } from '../src/shared/world/world';

/** 평지: y<=39 는 흙(맨 위 풀), 그 위 공기. 땅 윗면 = y 40 */
const groundGen = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const y = cy * 16 + ly;
        d[lx + (lz << 4) + (ly << 8)] = y < 39 ? Block.Stone : y === 39 ? Block.Grass : 0;
      }
  return d;
};
const flatWorld = () => new World({ autoGenerate: true, generate: groundGen() });
const flatSim = () => new Sim(1, { autoGenerate: true, generate: groundGen() });
const T = (x: number, y: number, z: number, id: number): Target => ({ kind: 'world', id, x, y, z, nx: 0, ny: 1, nz: 0, dist: 1 });

/** 통나무 기둥 + 잎 덩이로 나무를 심는다. 줄기는 (x, 40..40+h-1), 잎은 꼭대기 주변 */
function plantTree(w: World, x: number, z: number, h = 6): void {
  for (let i = 0; i < h; i++) w.setBlock(x, 40 + i, z, Block.Log);
  const top = 40 + h - 1;
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) if (dx * dx + dz * dz + dy * dy <= 2 && !(dx === 0 && dz === 0 && dy === -1)) w.setBlock(x + dx, top + 1 + dy, z + dz, Block.Leaves);
}
const count = (w: World, id: number, r = 12): number => {
  let n = 0;
  for (let x = -r; x <= r; x++) for (let y = 38; y < 60; y++) for (let z = -r; z <= r; z++) if (w.getBlock(x, y, z) === id) n++;
  return n;
};
const run = (sim: Sim, secs: number) => {
  for (let i = 0; i < Math.round(secs / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]);
};

describe('구조 지탱', () => {
  it('땅에 선 나무는 안정이다', () => {
    const w = flatWorld();
    plantTree(w, 0, 0);
    expect(findUnsupported(w, [[0, 40, 0]])).toHaveLength(0);
  });

  it('줄기 중간이 끊기면 그 위가 모두 지탱을 잃는다', () => {
    const w = flatWorld();
    plantTree(w, 0, 0, 6);
    w.setBlock(0, 42, 0, Block.Air);
    const bad = findUnsupported(w, [[0, 43, 0]]);
    // 줄기 3칸(43~45) + 잎
    expect(bad.length / 3).toBeGreaterThan(3);
    const ys = new Set<number>();
    for (let i = 0; i < bad.length; i += 3) ys.add(bad[i + 1]);
    expect(Math.min(...ys)).toBe(43);
    // 아래쪽은 그대로
    for (let i = 0; i < bad.length; i += 3) expect(bad[i + 1]).toBeGreaterThanOrEqual(43);
  });

  it('줄기를 모두 없애면 잎도 떨어진다', () => {
    const w = flatWorld();
    plantTree(w, 0, 0, 3);
    for (let y = 40; y < 43; y++) w.setBlock(0, y, 0, Block.Air);
    const bad = findUnsupported(w, [[1, 43, 0], [0, 44, 0]]);
    expect(bad.length).toBeGreaterThan(0);
  });

  it('판자는 땅에서 옆으로 3칸까지만 내밀 수 있다', () => {
    const w = flatWorld();
    w.setBlock(0, 40, 0, Block.Dirt); // 앵커 (기둥)
    for (let x = 1; x <= 5; x++) w.setBlock(x, 41, 0, Block.Planks);
    w.setBlock(0, 41, 0, Block.Planks);
    const bad = findUnsupported(w, [[0, 41, 0]]);
    const xs = [];
    for (let i = 0; i < bad.length; i += 3) xs.push(bad[i]);
    expect(xs.sort()).toEqual([4, 5].sort()); // 0~3 은 버티고 4, 5 는 무너진다
  });

  it('양쪽이 받치면 더 길게 건널 수 있다 (다리)', () => {
    const w = flatWorld();
    w.setBlock(0, 40, 0, Block.Dirt);
    w.setBlock(7, 40, 0, Block.Dirt);
    for (let x = 0; x <= 7; x++) w.setBlock(x, 41, 0, Block.Planks);
    expect(findUnsupported(w, [[3, 41, 0]])).toHaveLength(0);
  });

  it('통나무는 판자보다 더 멀리 내밀 수 있다', () => {
    const w = flatWorld();
    w.setBlock(0, 40, 0, Block.Dirt);
    w.setBlock(0, 41, 0, Block.Log);
    for (let x = 1; x <= 9; x++) w.setBlock(x, 41, 0, Block.Log);
    const bad = findUnsupported(w, [[0, 41, 0]]);
    expect(bad.length / 3).toBe(1); // 9칸째만 무너진다 (판자는 4칸째부터)
  });

  it('공중에는 구조 블록을 놓을 수 없고, 땅에 이어지면 놓을 수 있다', () => {
    const sim = flatSim();
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer(20.5, 41, 20.5);
    sim.inventories.set(p.id, starterKit());
    const inv = sim.inventoryOf(p);
    inv.add(Item.Plank, 2);
    inv.held = Item.Plank;
    // 땅(앵커) 위에 놓기: 지탱된다
    expect(sim.placeHeld(p, T(5, 39, 5, Block.Grass))).toBe('ok');
    expect(sim.world.getBlock(5, 40, 5)).toBe(Block.Planks);
    // 그 위(y=41)에 올리고 옆으로 계속 이어 붙이면, 땅에서 멀어질수록 지탱이 약해져 어느 순간부터 못 놓는다
    // (배낭 용량이 작아 한 번에 한두 개만 들 수 있으니 놓을 때마다 채워 준다)
    const refill = () => {
      inv.add(Item.Plank, 1);
      inv.held = Item.Plank;
    };
    refill();
    expect(sim.placeHeld(p, { kind: 'world', id: Block.Planks, x: 5, y: 40, z: 5, nx: 0, ny: 1, nz: 0, dist: 1 })).toBe('ok');
    let last = 'ok';
    let x = 5;
    for (let i = 0; i < 8 && last === 'ok'; i++) {
      refill();
      last = sim.placeHeld(p, { kind: 'world', id: Block.Planks, x, y: 41, z: 5, nx: 1, ny: 0, nz: 0, dist: 1 });
      if (last === 'ok') x++;
    }
    expect(last).toBe('unsupported');
    expect(x - 5).toBe(3); // 옆으로 3칸까지
    expect(sim.world.getBlock(x + 1, 41, 5)).toBe(Block.Air); // 되돌려졌다
  });
});

describe('월드젠 나무', () => {
  it('자연 생성된 나무는 모두 지탱된다 (근처 땅을 파도 멀쩡한 나무가 무너지지 않는다)', () => {
    const sim = new Sim(1337, { autoGenerate: true });
    const seeds: [number, number, number][] = [];
    let logs = 0;
    for (let x = -70; x <= 70; x++)
      for (let z = -70; z <= 70; z++)
        for (let y = 40; y < 75; y++) {
          const b = sim.world.getBlock(x, y, z);
          if (b === Block.Log || b === Block.Leaves) seeds.push([x, y, z]);
          if (b === Block.Log) logs++;
        }
    expect(logs).toBeGreaterThan(20); // 시작 섬에 나무가 있다
    // 나무마다 따로 검사 (한 덩어리로 보면 너무 크다)
    let bad = 0;
    for (const sd of seeds) if (sd[1] % 5 === 0 || sd[0] % 7 === 0) bad += findUnsupported(sim.world, [sd]).length / 3;
    expect(bad).toBe(0);
  });
});

describe('나무 쓰러뜨리기', () => {
  /** 줄기 아랫부분을 도끼질로 잘라 넘어뜨린다 */
  function fell() {
    const sim = flatSim();
    sim.world.ensureChunk(0, 2, 0);
    plantTree(sim.world, 0, 0, 6);
    const p = sim.addPlayer(-3.5, 40, 0.5); // 나무 서쪽에서 벤다 → 동쪽(+x)으로 쓰러진다
    sim.inventories.set(p.id, starterKit());
    sim.inventoryOf(p).held = Item.Axe;
    return { sim, p, logs: count(sim.world, Block.Log), leaves: count(sim.world, Block.Leaves) };
  }

  it('잎이 언덕(땅 블록)에 닿아 있어도 줄기를 베면 잎까지 한 덩어리로 쓰러진다 (잎이 허공에 남지 않는다)', () => {
    const { sim, p, leaves } = fell();
    // 가장 낮은 잎 한 칸 옆에 돌을 붙인다 (비탈에 닿은 수관)
    let target: [number, number, number] | null = null;
    for (let y = 40; y < 60 && !target; y++)
      for (let z = -3; z <= 3 && !target; z++)
        for (let x = -3; x <= 3; x++)
          if (sim.world.getBlock(x, y, z) === Block.Leaves && sim.world.getBlock(x, y - 1, z) === Block.Air) {
            target = [x, y, z];
            break;
          }
    expect(target).not.toBeNull();
    const [lx, ly, lz] = target!;
    sim.world.setBlock(lx, ly - 1, lz, Block.Stone); // 잎 바로 아래에 땅 블록
    sim.breakTarget(T(0, 41, 0, Block.Log), p);
    expect(count(sim.world, Block.Leaves)).toBe(0); // 잎이 땅에 붙어 남지 않는다
    expect(sim.ships.reduce((n, s) => n + s.solid.length / 3, 0)).toBeGreaterThanOrEqual(4 + leaves - 1);
  });

  it('줄기를 베면 위쪽이 하나의 잔해로 떨어져 나온다', () => {
    const { sim, p, logs, leaves } = fell();
    expect(logs).toBe(6);
    sim.breakTarget(T(0, 41, 0, Block.Log), p);
    expect(sim.world.getBlock(0, 41, 0)).toBe(Block.Air);
    expect(sim.world.getBlock(0, 40, 0)).toBe(Block.Log); // 그루터기
    expect(sim.ships).toHaveLength(1);
    const d = sim.ships[0];
    expect(d.debris).toBe(true);
    // 위쪽 줄기 4칸과 잎이 옮겨졌다
    expect(count(sim.world, Block.Log)).toBe(1);
    expect(count(sim.world, Block.Leaves)).toBe(0);
    const n = d.solid.length / 3;
    expect(n).toBe(4 + leaves);
  });

  it('맞은 면이 향한 쪽으로 쓰러진다 (동쪽 면을 치면 동쪽, 북쪽 면이면 북쪽)', () => {
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const { sim, p } = fell();
      sim.breakTarget({ kind: 'world', id: Block.Log, x: 0, y: 41, z: 0, nx, ny: 0, nz, dist: 1 }, p);
      const d = sim.ships[0];
      expect(d.vx).toBeCloseTo(nx * 0.4, 5);
      expect(d.vz).toBeCloseTo(nz * 0.4, 5);
    }
  });

  it('베는 반대쪽(동쪽)으로 쓰러져 눕고, 정지하면 월드 블록으로 다시 굳는다', () => {
    const { sim, p } = fell();
    sim.breakTarget(T(0, 41, 0, Block.Log), p);
    const d = sim.ships[0];
    const x0 = d.x;
    run(sim, 3);
    expect(d.x).toBeGreaterThan(x0 + 1); // 동쪽으로 넘어갔다
    run(sim, 20);
    // 굳었거나(월드 블록) 아직 잔해로 누워 있다. 어느 쪽이든 줄기 4개는 땅 가까이에 가로로 있어야 한다
    const solidified = sim.ships.length === 0;
    if (solidified) {
      const ys = new Set<number>();
      const xs = new Set<number>();
      for (let x = -3; x <= 12; x++) for (let y = 40; y < 50; y++) for (let z = -3; z <= 3; z++) if (sim.world.getBlock(x, y, z) === Block.Log && !(x === 0 && y === 40 && z === 0)) { ys.add(y); xs.add(x); }
      expect(ys.size).toBeLessThanOrEqual(2); // 거의 가로로 누웠다
      expect(xs.size).toBeGreaterThanOrEqual(3);
    } else {
      const d2 = sim.ships[0];
      expect(d2.asleep).toBe(true); // 아무튼 freeze
      expect(d2.R[4]).toBeLessThan(0.3); // 누웠다 (위쪽 축이 수평)
    }
  });

  it('쓰러진 나무의 잎은 땅에 부딪히며 상한다 (충격 피해가 쌓인다)', () => {
    const { sim, p } = fell();
    sim.breakTarget(T(0, 41, 0, Block.Log), p);
    run(sim, 6);
    // 잎과 줄기, 닿은 땅 중 어딘가에 누적 피해가 생기거나 일부가 부서졌다
    let hurt = false;
    for (const s of sim.ships) for (const c of s.body.chunks.values()) if (c.damage?.some((v) => v > 0)) hurt = true;
    for (const c of sim.world.chunks.values()) if (c.damage?.some((v) => v > 0)) hurt = true;
    const leavesLeft = count(sim.world, Block.Leaves) + sim.ships.reduce((n, s) => n + s.solid.length / 3, 0);
    expect(hurt || leavesLeft < 4 + 14).toBe(true);
  });

  it('지탱되는 나무는 땅을 파도 가만히 있고, 뿌리 밑 흙을 캐면 쓰러진다', () => {
    const sim = flatSim();
    sim.world.ensureChunk(0, 2, 0);
    plantTree(sim.world, 0, 0, 4);
    const p = sim.addPlayer(-3.5, 40, 0.5);
    sim.inventories.set(p.id, starterKit());
    // 옆 땅을 캐는 것은 나무와 상관없다
    sim.breakTarget(T(3, 39, 3, Block.Grass), p);
    expect(sim.ships).toHaveLength(0);
    // 줄기 바로 밑 흙을 캐면 줄기 전체가 지탱을 잃는다
    sim.breakTarget(T(0, 39, 0, Block.Grass), p);
    expect(sim.ships).toHaveLength(1);
    expect(count(sim.world, Block.Log)).toBe(0);
  });

  it('건물에서 기둥을 빼면 지붕이 통째로 무너져 내린다', () => {
    const sim = flatSim();
    sim.world.ensureChunk(0, 2, 0);
    // 기둥 하나로 받친 판자 지붕 (3x3), 기둥은 통나무 2칸
    sim.world.setBlock(0, 40, 0, Block.Log);
    sim.world.setBlock(0, 41, 0, Block.Log);
    for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) sim.world.setBlock(x, 42, z, Block.Planks);
    expect(findUnsupported(sim.world, [[0, 42, 0]])).toHaveLength(0);
    const p = sim.addPlayer(-5.5, 40, 0.5);
    sim.inventories.set(p.id, starterKit());
    sim.breakTarget(T(0, 40, 0, Block.Log), p);
    expect(sim.ships).toHaveLength(1);
    expect(sim.ships[0].solid.length / 3).toBe(1 + 9); // 남은 기둥 1칸 + 지붕 9칸
  });
});

describe('굳은 구조물 재활성화', () => {
  it('땅에 누운 통나무(길이 3)의 가운데를 자르면 양쪽 조각이 다시 몸체가 되어 밀려난 뒤 다시 굳는다', () => {
    const sim = flatSim();
    sim.world.ensureChunk(0, 2, 0);
    for (let x = 0; x < 3; x++) sim.world.setBlock(x, 40, 0, Block.Log);
    const p = sim.addPlayer(1.5, 41, -4);
    sim.inventories.set(p.id, starterKit());
    sim.breakTarget(T(1, 40, 0, Block.Log), p);
    expect(sim.ships).toHaveLength(2);
    expect(sim.ships.every((s) => s.debris)).toBe(true);
    const vxs = sim.ships.map((s) => Math.sign(s.vx)).sort();
    expect(vxs).toEqual([-1, 1]);
    run(sim, 20);
    expect(sim.ships).toHaveLength(0); // 다시 굳었다
    expect(count(sim.world, Block.Log)).toBe(2);
  });

  it('서 있는 기둥이나 큰 건물은 대상이 아니다', () => {
    const sim = flatSim();
    sim.world.ensureChunk(0, 2, 0);
    for (let y = 40; y < 43; y++) sim.world.setBlock(0, y, 0, Block.Log);
    const p = sim.addPlayer(-4, 41, 0);
    sim.inventories.set(p.id, starterKit());
    sim.breakTarget(T(0, 42, 0, Block.Log), p);
    expect(sim.ships).toHaveLength(0);
  });
});

describe('freeze (가만히 있는 구조물)', () => {
  it('정지한 선박은 잠들어 계산을 건너뛰고, 블록이 바뀌면 깨어난다', () => {
    const sim = flatSim();
    sim.world.ensureChunk(0, 2, 0);
    const ship = new Ship(5);
    for (let x = 0; x < 3; x++) ship.body.setBlock(x, 0, 0, Block.Planks);
    ship.placeAt(5, 40.2, 5); // 땅 위에 살짝 띄워 놓는다
    sim.ships.push(ship);
    sim.addPlayer(100, 60, 100);
    run(sim, 8);
    expect(ship.asleep).toBe(true);
    const y = ship.y;
    run(sim, 2);
    expect(ship.y).toBe(y); // 정확히 그대로 (계산하지 않는다)
    ship.body.setBlock(0, 1, 0, Block.Planks);
    expect(ship.asleep).toBe(false);
  });

  it('근처 지형이 바뀌면 잠든 선박이 깨어나고, 조종하면 깨어난다', () => {
    const sim = flatSim();
    sim.world.ensureChunk(0, 2, 0);
    const ship = new Ship(5);
    for (let x = 0; x < 3; x++) ship.body.setBlock(x, 0, 0, Block.Planks);
    ship.placeAt(5, 40.2, 5);
    sim.ships.push(ship);
    sim.addPlayer(100, 60, 100);
    run(sim, 8);
    expect(ship.asleep).toBe(true);
    sim.world.setBlock(6, 39, 5, Block.Air); // 선박 바로 밑 땅을 판다
    expect(ship.asleep).toBe(false);
    run(sim, 8);
    expect(ship.asleep).toBe(true);
    ship.steer = 0.5; // 조타륜이 돌아가 있으면 깨어 있다
    sim.tick(TICK_DT, [emptyInput()]);
    expect(ship.asleep).toBe(false);
  });

  it('잠든 선박이 많아도 틱이 빠르다 (freeze 최적화)', () => {
    const sim = flatSim();
    sim.world.ensureChunk(0, 2, 0);
    for (let i = 0; i < 40; i++) {
      const s = new Ship(100 + i);
      for (let x = 0; x < 6; x++) for (let z = 0; z < 4; z++) s.body.setBlock(x, 0, z, Block.Planks);
      s.placeAt(2 + (i % 8) * 8, 40.1, 2 + Math.floor(i / 8) * 6); // 겹치지 않게 떨어뜨려 놓는다
      sim.ships.push(s);
    }
    sim.addPlayer(100, 60, 100);
    run(sim, 10);
    expect(sim.ships.filter((s) => s.asleep).length).toBeGreaterThan(30);
    const t0 = performance.now();
    run(sim, 5);
    const sleepMs = performance.now() - t0;
    expect(sleepMs).toBeLessThan(400); // 5초(300틱)를 0.4초 안에
  });
});

describe('선박 분리', () => {
  it('이어 주던 블록을 부수면 몸체가 둘로 갈라진다', () => {
    const sim = flatSim();
    sim.world.ensureChunk(0, 2, 0);
    const ship = new Ship(3);
    for (let x = 0; x <= 4; x++) ship.body.setBlock(x, 0, 0, Block.Planks);
    ship.body.setBlock(0, 1, 0, Block.Helm);
    ship.placeAt(5, 45, 5);
    sim.ships.push(ship);
    const p = sim.addPlayer(100, 60, 100);
    sim.inventories.set(p.id, starterKit());
    ship.body.addDamage(2, 0, 0, 0.9);
    sim.breakTarget({ kind: 'ship', ship, id: Block.Planks, x: 2, y: 0, z: 0, nx: 0, ny: 1, nz: 0, dist: 1 }, p);
    expect(sim.ships).toHaveLength(2);
    const main = sim.ships.find((s) => s.id === 3)!;
    const part = sim.ships.find((s) => s.id !== 3)!;
    expect(main.helm).not.toBeNull(); // 조타륜이 있는 쪽이 원래 선박
    expect(part.debris).toBe(true);
    // 갈라진 두 조각의 합 = 원래 - 부순 1칸
    main.refresh();
    expect(main.solid.length / 3 + part.solid.length / 3).toBe(5 + 1 - 1);
    // 위치는 그대로 이어진다 (잔해의 블록이 원래 월드 위치에 있다)
    const w = part.localToWorld(part.solid[0] + 0.5, part.solid[1] + 0.5, part.solid[2] + 0.5, { x: 0, y: 0, z: 0 });
    expect(w.x).toBeGreaterThan(5);
    expect(w.y).toBeCloseTo(45.5, 5);
  });

  it('자연 생성된 나무는 맨 아래 통나무를 베거나 뿌리 밑 흙을 캐면 (이웃 나무 잎이 닿아 있어도) 쓰러진다', () => {
    const sim = new Sim(1337, { autoGenerate: true });
    const p = sim.addPlayer(0.5, 60, 0.5);
    sim.inventories.set(p.id, starterKit());
    let tested = 0;
    for (let x = -70; x <= 70 && tested < 12; x++)
      for (let z = -70; z <= 70 && tested < 12; z++)
        for (let y = 38; y < 60; y++) {
          if (sim.world.getBlock(x, y, z) !== Block.Log || sim.world.getBlock(x, y - 1, z) === Block.Log) continue;
          const upper = sim.world.getBlock(x, y + 1, z) === Block.Log;
          if (!upper) break;
          const before = sim.ships.length;
          if (tested % 2) sim.breakTarget(T(x, y, z, Block.Log), p);
          else sim.breakTarget(T(x, y - 1, z, sim.world.getBlock(x, y - 1, z)), p);
          expect(sim.ships.length).toBeGreaterThan(before);
          tested++;
          break;
        }
    expect(tested).toBeGreaterThan(3);
  });
});

describe('이웃 나무와 수관이 얽힌 나무 쓰러뜨리기', () => {
  it('얽힌 잎도 베인 줄기에 달린 것은 함께 쓰러지고, 이웃 나무의 잎은 그대로 선다', () => {
    const sim = flatSim();
    sim.world.ensureChunk(0, 2, 0);
    plantTree(sim.world, 0, 0, 6);
    plantTree(sim.world, 3, 0, 6); // 수관이 맞닿는 이웃 나무
    const p = sim.addPlayer(-3.5, 40, 0.5);
    sim.inventories.set(p.id, starterKit());
    const leavesBefore = count(sim.world, Block.Leaves);
    sim.breakTarget(T(0, 41, 0, Block.Log), p);
    const fallen = sim.ships.reduce((n, s) => n + s.solid.length / 3, 0);
    // 쓰러진 쪽: 줄기 4칸 + 그 나무의 잎 (잎이 한 덩이의 절반쯤은 있어야 한다)
    expect(fallen).toBeGreaterThan(4 + 8);
    // 이웃 나무 둘레의 잎은 남아 있다
    let neighborLeaves = 0;
    for (let x = 2; x <= 5; x++) for (let y = 44; y <= 48; y++) for (let z = -2; z <= 2; z++) if (sim.world.getBlock(x, y, z) === Block.Leaves) neighborLeaves++;
    expect(neighborLeaves).toBeGreaterThan(8);
    expect(count(sim.world, Block.Leaves)).toBeLessThan(leavesBefore);
    // 베인 나무 꼭대기 둘레(서쪽)에는 잎이 하나도 남지 않는다
    let left = 0;
    for (let x = -2; x <= 0; x++) for (let y = 44; y <= 48; y++) for (let z = -2; z <= 2; z++) if (sim.world.getBlock(x, y, z) === Block.Leaves) left++;
    expect(left).toBe(0);
  });
});
