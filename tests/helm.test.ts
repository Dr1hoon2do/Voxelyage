import { describe, expect, it } from 'vitest';
import { Block, BLOCK_BASE } from '../src/shared/world/blocks';
import { BLOCK_FULL, BLOCK_MODEL, FACING_VEC, Facing, facingFromDir, facingOf, hasFacing, isHelm, rotateBlockBy, rotateFacing, useKind, withFacing } from '../src/shared/world/blockmodels';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { Item, starterKit } from '../src/shared/gameplay/items';
import { meshChunk } from '../src/shared/world/mesher';
import { Quat } from '../src/shared/core/math3d';
import { emptyInput } from '../src/shared/player';
import { Ship } from '../src/shared/ships/ship';
import { SLOOP, buildSloop } from '../src/shared/ships/shipBuilder';
import { Sim, type Target } from '../src/shared/sim';
import { World } from '../src/shared/world/world';

const oceanGen = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const y = cy * 16 + ly;
        d[lx + (lz << 4) + (ly << 8)] = y < 24 ? Block.Stone : y <= SEA_Y ? Block.Water : 0;
      }
  return d;
};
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
const run = (sim: Sim, secs: number) => {
  for (let i = 0; i < Math.round(secs / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]);
};

describe('방향 (Facing)', () => {
  it('벡터에서 동서남북을 고르고, 되돌려도 같다', () => {
    expect(facingFromDir(0, -1)).toBe(Facing.N);
    expect(facingFromDir(1, 0)).toBe(Facing.E);
    expect(facingFromDir(0, 1)).toBe(Facing.S);
    expect(facingFromDir(-1, 0)).toBe(Facing.W);
    expect(facingFromDir(0.3, -0.9)).toBe(Facing.N); // 비스듬해도 가까운 쪽
    for (let f = 0; f < 4; f++) expect(facingFromDir(FACING_VEC[f][0], FACING_VEC[f][1])).toBe(f);
  });

  it('90° 회전', () => {
    expect(rotateFacing(Facing.N, 1)).toBe(Facing.E);
    expect(rotateFacing(Facing.W, 1)).toBe(Facing.N);
    expect(rotateFacing(Facing.N, -1)).toBe(Facing.W);
    expect(rotateFacing(Facing.S, 2)).toBe(Facing.N);
  });

  it('조타륜은 방향마다 id 가 다르고, 모두 같은 블록으로 취급된다', () => {
    const ids = [Block.Helm, Block.HelmE, Block.HelmS, Block.HelmW];
    expect(new Set(ids).size).toBe(4);
    ids.forEach((id, f) => {
      expect(withFacing(Block.Helm, f as 0)).toBe(id);
      expect(facingOf(id)).toBe(f);
      expect(BLOCK_BASE[id]).toBe(Block.Helm);
      expect(isHelm(id)).toBe(true);
      expect(useKind(id)).toBe('helm');
      expect(hasFacing(id)).toBe(true);
    });
    expect(withFacing(Block.Planks, Facing.E)).toBe(Block.Planks); // 방향 없는 블록은 그대로
    expect(hasFacing(Block.Stone)).toBe(false);
    expect(useKind(Block.Planks)).toBeNull();
  });

  it('축에 정렬된 회전으로 방향을 옮긴다 (잔해가 월드 블록으로 굳을 때)', () => {
    // 위에서 보아 반시계 90° (heading +90°): 선수(N)가 서쪽(W)을 본다
    const S = [0, 0, 1, 0, 1, 0, -1, 0, 0];
    expect(rotateBlockBy(Block.Helm, S)).toBe(Block.HelmW);
    expect(rotateBlockBy(Block.HelmE, S)).toBe(Block.Helm); // 동 → 북
    expect(rotateBlockBy(Block.Planks, S)).toBe(Block.Planks);
  });
});

describe('조타륜 모양', () => {
  it('방향마다 회전된 모델이 있고 모두 칸 안(0~16)에 들어간다', () => {
    for (const id of [Block.Helm, Block.HelmE, Block.HelmS, Block.HelmW]) {
      const m = BLOCK_MODEL[id]!;
      expect(m.length).toBeGreaterThan(20); // 받침, 기둥, 테두리, 살대, 중심축, 손잡이
      for (const b of m) {
        for (const v of [b.x0, b.x1, b.y0, b.y1, b.z0, b.z1]) {
          expect(v).toBeGreaterThanOrEqual(-1e-9);
          expect(v).toBeLessThanOrEqual(16 + 1e-9);
        }
        expect(b.x1).toBeGreaterThan(b.x0);
        expect(b.z1).toBeGreaterThan(b.z0);
      }
    }
  });

  it('바퀴는 방향의 반대쪽(조타수 쪽)에 있다', () => {
    const hubZ = (id: number) => {
      const hub = BLOCK_MODEL[id]!.find((b) => b.y1 - b.y0 > 1 && Math.abs((b.y0 + b.y1) / 2 - 9.6) < 0.01 && Math.abs((b.x0 + b.x1) / 2 - 8) < 0.01 && b.z1 - b.z0 > 3 && (b.x1 - b.x0) < 3)!;
      return hub;
    };
    const n = BLOCK_MODEL[Block.Helm]!;
    expect(n.some((b) => (b.z0 + b.z1) / 2 > 9 && b.y1 > 14)).toBe(true); // 바퀴 윗부분이 남쪽(+z)에 있다
    // 동향: 바퀴가 서쪽(작은 x)으로 옮겨 간다
    const e = BLOCK_MODEL[Block.HelmE]!;
    expect(e.some((b) => (b.x0 + b.x1) / 2 < 7 && b.y1 > 14)).toBe(true);
    expect(hubZ).toBeDefined();
  });

  it('모양 있는 블록은 꽉 찬 불투명 블록이 아니라서 이웃의 면을 가리지 않는다', () => {
    expect(BLOCK_FULL[Block.Helm]).toBe(0);
    expect(BLOCK_FULL[Block.Planks]).toBe(1);
    const w = new World({ autoGenerate: true });
    w.setBlock(4, 4, 4, Block.Planks);
    w.setBlock(4, 5, 4, Block.Helm);
    const m = meshChunk(w, w.getChunk(0, 0, 0)!);
    const quads = m.solid!.positions.length / 12;
    expect(quads).toBe(6 + BLOCK_MODEL[Block.Helm]!.length * 6); // 판자는 위쪽 면까지 6면이 모두 보인다
    // 비교: 돌 위의 돌은 맞닿은 면이 사라진다
    const w2 = new World({ autoGenerate: true });
    w2.setBlock(4, 4, 4, Block.Stone);
    w2.setBlock(4, 5, 4, Block.Stone);
    expect(meshChunk(w2, w2.getChunk(0, 0, 0)!).solid!.positions.length / 12).toBe(10);
  });

  it('충돌과 조준은 칸 전체라서 어느 쪽에서든 맞히기 쉽다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
    sim.world.ensureChunk(0, 2, 0);
    sim.world.setBlock(5, 40, 5, Block.HelmS);
    expect(sim.world.isSolid(5, 40, 5)).toBe(true);
    for (const [ox, oy, oz, dx, dz] of [[2.5, 40.5, 5.5, 1, 0], [8.5, 40.5, 5.5, -1, 0], [5.5, 40.5, 2.5, 0, 1], [5.5, 40.5, 8.5, 0, -1]] as const) {
      const t = sim.pick(ox, oy, oz, dx, 0, dz, 6);
      expect(t?.id).toBe(Block.HelmS);
    }
  });
});

describe('방향을 정해 놓기', () => {
  function world() {
    const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
    sim.world.ensureChunk(0, 2, 0);
    const p = sim.addPlayer(20.5, 40, 20.5);
    sim.inventories.set(p.id, starterKit());
    const inv = sim.inventoryOf(p);
    inv.add(Item.Helm, 1);
    inv.held = Item.Helm;
    return { sim, p, inv };
  }
  const onGround = (x: number, z: number): Target => ({ kind: 'world', id: Block.Grass, x, y: 39, z, nx: 0, ny: 1, nz: 0, dist: 1 });

  it('보는 방향으로 놓인다 (yaw 0 = 북, 시계 방향으로 동·남·서)', () => {
    for (const [yaw, id] of [[0, Block.Helm], [-Math.PI / 2, Block.HelmE], [Math.PI, Block.HelmS], [Math.PI / 2, Block.HelmW]] as const) {
      const { sim, p, inv } = world();
      p.yaw = yaw;
      expect(sim.placeHeld(p, onGround(5, 5))).toBe('ok');
      expect(sim.world.getBlock(5, 40, 5)).toBe(id);
      expect(inv.count(Item.Helm)).toBe(0);
    }
  });

  it('배 위에서는 배 기준 방향이다 (배가 돌아 있어도 선수를 향해 놓으면 선수 방향)', () => {
    const { sim, p } = world();
    const ship = new Ship(7);
    for (let x = 0; x < 3; x++) for (let z = 0; z < 3; z++) ship.body.setBlock(x, 0, z, Block.Planks);
    ship.placeAt(0, 41, 0);
    // 배를 왼쪽으로 90° 돌린다: 선수(-z)가 서쪽(-x)을 본다
    ship.q.copy(Quat.fromYaw(Math.PI / 2));
    ship.updateR();
    ship.px = ship.x; ship.py = ship.y; ship.pz = ship.z; ship.pq.copy(ship.q);
    sim.ships.push(ship);
    const t: Target = { kind: 'ship', ship, id: Block.Planks, x: 1, y: 0, z: 1, nx: 0, ny: 1, nz: 0, dist: 1 };
    p.yaw = Math.PI / 2; // 서쪽을 본다 = 배의 선수 방향
    expect(sim.facingFor(p, ship)).toBe(Facing.N);
    p.yaw = 0; // 북쪽을 본다 = 배 기준 우현(동)? 배가 왼쪽으로 돌았으니 월드 북은 배의 우현
    expect(sim.facingFor(p, ship)).toBe(Facing.E);
    p.yaw = Math.PI / 2;
    sim.inventoryOf(p).add(Item.Helm, 1);
    sim.inventoryOf(p).held = Item.Helm;
    expect(sim.placeHeld(p, t)).toBe('ok');
    expect(ship.body.getBlock(1, 1, 1)).toBe(Block.Helm); // 선박 로컬 북 = 선수
  });
});

describe('조타수 자리', () => {
  function sloop(helmId: number, at: [number, number, number] = [2, 3, 8]) {
    const sim = new Sim(1, { autoGenerate: true, generate: oceanGen() });
    const ship = new Ship(1);
    buildSloop(ship);
    ship.body.setBlock(SLOOP.helm[0], SLOOP.helm[1], SLOOP.helm[2], Block.Air);
    ship.body.setBlock(at[0], at[1], at[2], helmId);
    ship.placeAt(-3, SEA_LEVEL - 2.1, -5);
    sim.ships.push(ship);
    return { sim, ship };
  }

  it('조타륜이 보는 방향의 반대쪽(바퀴 뒤)에 선다', () => {
    for (const [id, dx, dz] of [[Block.Helm, 0, 1], [Block.HelmE, -1, 0], [Block.HelmS, 0, -1], [Block.HelmW, 1, 0]] as const) {
      const { ship } = sloop(id, [2, 3, 8]); // 사방이 트인 갑판
      ship.refresh();
      const seat = ship.helmSeat({ x: 0, y: 0, z: 0 })!;
      expect(ship.helmFacing).toBe(facingOf(id));
      expect(seat.x).toBeCloseTo(2 + 0.5 + dx, 6);
      expect(seat.z).toBeCloseTo(8 + 0.5 + dz, 6);
      expect(seat.y).toBeCloseTo(3.01, 6);
    }
  });

  it('뒤가 막혀 있으면 옆자리에 선다', () => {
    const { ship } = sloop(Block.Helm, [2, 3, 8]);
    ship.body.setBlock(2, 3, 9, Block.Planks); // 바퀴 바로 뒤를 막는다
    ship.refresh();
    const seat = ship.helmSeat({ x: 0, y: 0, z: 0 })!;
    expect(Math.abs(seat.x - 2.5) + Math.abs(seat.z - 8.5)).toBeCloseTo(1, 6); // 옆 칸
    expect(ship.isSolidCell(Math.floor(seat.x), 3, Math.floor(seat.z))).toBe(false);
  });

  it('시작 돛배의 조타륜은 선수를 보고, 어느 쪽에서든 잡으면 조타륜 뒤에 서서 선수를 본다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: oceanGen() });
    const { player, ship } = sim.setupNewGame();
    run(sim, 3);
    expect(ship.helmFacing).toBe(Facing.N);
    const [hx, hy, hz] = ship.helm!;
    expect([hx, hy, hz]).toEqual([...SLOOP.helm]);
    // 조타륜 중심을 네 방향에서 바라보고 사용한다: 모두 잡을 수 있고 같은 자리에 선다
    for (const [ex, ez] of [[0, 1.2], [0, -1.2], [1.2, 0], [-1.2, 0]]) {
      player.mounted = 0;
      const eye = ship.localToWorld(hx + 0.5 + ex, hy + 1.2, hz + 0.5 + ez, { x: 0, y: 0, z: 0 });
      const c = ship.localToWorld(hx + 0.5, hy + 0.5, hz + 0.5, { x: 0, y: 0, z: 0 });
      const d = Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z);
      const t = sim.pick(eye.x, eye.y, eye.z, (c.x - eye.x) / d, (c.y - eye.y) / d, (c.z - eye.z) / d, 4);
      expect(t && isHelm(t.id)).toBe(true);
      expect(sim.interactHelm(player, t!).type).toBe('mounted');
      sim.tick(TICK_DT, [emptyInput()]);
      const l = ship.worldToLocal(player.x, player.y, player.z, { x: 0, y: 0, z: 0 });
      expect(l.x).toBeCloseTo(hx + 0.5, 1); // 바퀴 바로 뒤 (+z)
      expect(l.z).toBeCloseTo(hz + 1.5, 1);
    }
    // 잡으면 시선이 조타륜이 보는 쪽(선수)을 향한다
    expect(Math.abs(Math.sin(player.yaw))).toBeLessThan(0.05);
    expect(Math.cos(player.yaw)).toBeGreaterThan(0.95);
  });

  it('방향 변형 블록도 저장·조립·분리에서 그대로 유지된다', () => {
    const { ship } = sloop(Block.HelmE, [2, 3, 8]);
    const copy = Ship.deserialize(ship.serialize());
    expect(copy.body.getBlock(2, 3, 8)).toBe(Block.HelmE);
    expect(copy.helmFacing).toBe(Facing.E);
    // 월드에서 조립
    const sim = new Sim(1, { autoGenerate: true, generate: groundGen() });
    sim.world.ensureChunk(0, 2, 0);
    sim.world.setBlock(5, 40, 5, Block.Planks);
    sim.world.setBlock(6, 40, 5, Block.HelmS);
    const p = sim.addPlayer(0.5, 40, 0.5);
    const res = sim.interactHelm(p, { kind: 'world', id: Block.HelmS, x: 6, y: 40, z: 5, nx: 0, ny: 1, nz: 0, dist: 1 });
    expect(res.type).toBe('assembled');
    const made = sim.ships[sim.ships.length - 1];
    expect(made.helmFacing).toBe(Facing.S);
    expect(made.body.getBlock(0, 0, 0)).toBe(Block.HelmS);
  });

  it('조타륜은 방향과 상관없이 구조 지탱 규칙에서 같은 구조 블록이다', async () => {
    const { findUnsupported } = await import('../src/shared/world/structure');
    const w = new World({ autoGenerate: true, generate: groundGen() });
    w.ensureChunk(0, 2, 0);
    for (const id of [Block.Helm, Block.HelmE, Block.HelmS, Block.HelmW]) {
      w.setBlock(2, 40, 2, id);
      expect(findUnsupported(w, [[2, 40, 2]])).toHaveLength(0); // 땅 위
      w.setBlock(2, 40, 2, Block.Air);
      w.setBlock(2, 50, 2, id);
      expect(findUnsupported(w, [[2, 50, 2]]).length).toBe(3); // 공중
      w.setBlock(2, 50, 2, Block.Air);
    }
  });
});

describe('배 위에서 월드 구조물과 다른 선박에 부딪힌다', () => {
  const flat = (_cx: number, cy: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let ly = 0; ly < 16; ly++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      const y = cy * 16 + ly;
      d[lx + (lz << 4) + (ly << 8)] = y < 39 ? Block.Stone : y === 39 ? Block.Grass : 0;
    }
    return d;
  };
  const walk = (sim: Sim, secs: number, mz: number) => {
    const inp = emptyInput();
    inp.moveZ = mz;
    for (let i = 0; i < Math.round(secs * 60); i++) sim.tick(1 / 60, [inp]);
  };

  it('갑판에서 걸어가 굳은 월드 블록(담)에 닿으면 파고들지 않고 멈춘다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flat });
    sim.world.ensureChunk(0, 2, 0);
    const ship = new Ship(sim.nextShipId++);
    for (let x = 0; x < 6; x++) for (let z = 0; z < 6; z++) ship.body.setBlock(x, 0, z, Block.Planks);
    ship.placeAt(2, 40, 2); // 땅 위에 놓인 갑판 (윗면 y=41)
    sim.ships.push(ship);
    // 갑판 한가운데 위로 담(월드 블록)을 세운다. 선박 위 높이 41~43
    for (let y = 41; y < 44; y++) for (let z = 3; z < 7; z++) sim.world.setBlock(6, y, z, Block.Stone);
    const p = sim.addPlayer(4.5, 41.02, 5.5);
    p.yaw = -Math.PI / 2; // +x 쪽을 본다
    for (let i = 0; i < 30; i++) sim.tick(1 / 60, [emptyInput()]);
    walk(sim, 3, 1);
    expect(p.x).toBeLessThan(6 - 0.3 + 0.05); // 담(x=6) 앞에서 멈춘다
    expect(p.y).toBeLessThan(41.5); // 위로 튀어 오르지 않는다
    // 멈춘 채 계속 밀어도 떨리지 않는다
    const xs: number[] = [];
    const inp = emptyInput();
    inp.moveZ = 1;
    for (let i = 0; i < 60; i++) {
      sim.tick(1 / 60, [inp]);
      xs.push(p.x);
    }
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.01);
  });

  it('갑판에서 걸어가 다른 잠든 선박(굳은 구조물)에 닿으면 막힌다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flat });
    sim.world.ensureChunk(0, 2, 0);
    const a = new Ship(sim.nextShipId++);
    for (let x = 0; x < 6; x++) for (let z = 0; z < 6; z++) a.body.setBlock(x, 0, z, Block.Planks);
    a.placeAt(2, 40, 2);
    sim.ships.push(a);
    const b = new Ship(sim.nextShipId++);
    for (let y = 0; y < 3; y++) for (let z = 0; z < 4; z++) b.body.setBlock(0, y, z, Block.Planks);
    b.debris = true;
    b.noSolidify = true;
    b.placeAt(6, 41, 3.5);
    b.asleep = true; // 굳어 있는 구조물
    sim.ships.push(b);
    const p = sim.addPlayer(4.5, 41.02, 5.5);
    p.yaw = -Math.PI / 2;
    for (let i = 0; i < 30; i++) sim.tick(1 / 60, [emptyInput()]);
    walk(sim, 3, 1);
    expect(p.x).toBeLessThan(6 - 0.3 + 0.1);
  });
});
