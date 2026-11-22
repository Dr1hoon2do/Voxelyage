import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/blocks';
import { TICK_DT } from '../src/shared/constants';
import { Item, starterKit } from '../src/shared/items';
import { carryPlayer, collidesAt, emptyInput } from '../src/shared/player';
import { Ship } from '../src/shared/ship';
import { Sim } from '../src/shared/sim';

const gen = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const y = cy * 16 + ly;
        d[lx + (lz << 4) + (ly << 8)] = y < 39 ? Block.Stone : y === 39 ? Block.Grass : 0;
      }
  return d;
};

describe('굴러가는 잔해 위에 서 있기', () => {
  it('쓰러지는 나무의 잎 위에 서 있어도 밀려나거나 뚝뚝 끊기며 미끄러지지 않고, 잔해와 함께 움직인다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: gen() });
    sim.world.ensureChunk(0, 2, 0);
    const w = sim.world;
    for (let i = 0; i < 6; i++) w.setBlock(0, 40 + i, 0, Block.Log);
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++) if (dx * dx + dz * dz + dy * dy <= 2 && !(dx === 0 && dz === 0 && dy === -1)) w.setBlock(dx, 46 + dy, dz, Block.Leaves);
    const p = sim.addPlayer(-8, 40, 0.5);
    sim.inventories.set(p.id, starterKit());
    sim.inventoryOf(p).held = Item.Axe;
    sim.breakTarget({ kind: 'world', id: Block.Log, x: 0, y: 41, z: 0, nx: 1, ny: 0, nz: 0, dist: 1 }, p);
    for (let i = 0; i < 180; i++) sim.tick(TICK_DT, [emptyInput()]); // 3초: 아직 구르는 중
    const d = sim.ships[0];
    expect(d.asleep).toBe(false);
    // 잎 칸 위 한 곳에 선다
    const v = { x: 0, y: 0, z: 0 };
    let best = [0, -1e9, 0];
    for (let i = 0; i < d.solid.length; i += 3) {
      d.localToWorld(d.solid[i] + 0.5, d.solid[i + 1] + 1, d.solid[i + 2] + 0.5, v);
      if (v.y > best[1] && d.body.getBlock(d.solid[i], d.solid[i + 1], d.solid[i + 2]) === Block.Leaves) best = [v.x, v.y, v.z];
    }
    p.x = best[0];
    p.y = best[1] + 0.05;
    p.z = best[2];
    p.vx = p.vy = p.vz = 0;
    for (let i = 0; i < 20; i++) sim.tick(TICK_DT, [emptyInput()]); // 자리를 잡는다
    expect(p.groundShip).toBe(d.id);
    const l0 = d.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
    let ungrounded = 0;
    let maxDrift = 0;
    for (let i = 0; i < 120; i++) {
      sim.tick(TICK_DT, [emptyInput()]);
      if (!d.asleep && p.groundShip !== d.id) ungrounded++;
      const l = d.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
      maxDrift = Math.max(maxDrift, Math.hypot(l.x - l0.x, l.y - l0.y, l.z - l0.z));
    }
    expect(ungrounded).toBe(0); // 공중에 떴다 내려앉기를 반복하지 않는다
    expect(maxDrift).toBeLessThan(0.02); // 잔해 위의 같은 자리에 그대로 있다
  });
});

describe('구조물 면에 살짝 파묻혔을 때', () => {
  it('발이 윗면에 몇 cm 파묻혀도 옆으로 튕겨 나가지 않고 그만큼만 올라선다', () => {
    for (const asleep of [true, false]) {
      for (const tilt of [0, 0.05]) {
        const sim = new Sim(1, { autoGenerate: true, generate: gen() });
        sim.world.ensureChunk(0, 2, 0);
        const s = new Ship(sim.nextShipId++);
        for (let x = 0; x < 4; x++) s.body.setBlock(x, 0, 0, Block.Log);
        s.debris = true;
        s.noSolidify = true;
        s.placeAt(8, 42, 8); // 땅(40)에서 떠 있는 가로 통나무 (윗면 y=43)
        s.q.set(0, 0, Math.sin(tilt / 2), Math.cos(tilt / 2));
        s.asleep = asleep;
        sim.ships.push(s);
        const top = s.localToWorld(1.5, 1, 0.5, { x: 0, y: 0, z: 0 });
        const p = sim.addPlayer(top.x, top.y - 0.06, top.z + 0.35); // 6cm 파묻힘, 가장자리 근처 (옆으로 밀면 몸이 빠져나갈 수 있는 자리)
        const x0 = p.x, z0 = p.z;
        sim.tick(TICK_DT, [emptyInput()]);
        expect(Math.hypot(p.x - x0, p.z - z0)).toBeLessThan(0.03); // 옆으로 밀리지 않는다
        expect(p.y).toBeGreaterThan(top.y - 0.07); // 가라앉지도 않는다
      }
    }
  });
});

describe('수면 근처에 떠서 출렁이는 구조물 위에 서 있기', () => {
  it('윗면이 수면 아래 몇 십 cm 까지 잠겨 출렁여도 헤엄과 서 있기를 오가며 떨지 않는다', () => {
    const waterGen = () => (_cx: number, cy: number): Uint8Array => {
      const d = new Uint8Array(4096);
      for (let ly = 0; ly < 16; ly++)
        for (let lz = 0; lz < 16; lz++)
          for (let lx = 0; lx < 16; lx++) {
            const y = cy * 16 + ly;
            d[lx + (lz << 4) + (ly << 8)] = y < 30 ? Block.Stone : y < 40 ? Block.Water : 0;
          }
      return d;
    };
    for (const topY of [39.6, 39.3]) {
      const sim = new Sim(1, { autoGenerate: true, generate: waterGen() });
      for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) sim.world.ensureChunk(cx, 2, cz);
      const s = new Ship(sim.nextShipId++);
      for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) s.body.setBlock(x, 0, z, Block.Leaves);
      s.debris = true;
      s.noSolidify = true;
      s.placeAt(10, 41, 10);
      s.y += topY - s.localToWorld(2.5, 1, 2.5, { x: 0, y: 0, z: 0 }).y;
      s.asleep = true;
      sim.ships.push(s);
      const y0 = s.y;
      const top = s.localToWorld(2.5, 1, 2.5, { x: 0, y: 0, z: 0 });
      const p = sim.addPlayer(top.x, top.y + 0.02, top.z);
      let flips = 0;
      let last = -1;
      for (let i = 0; i < 300; i++) {
        s.y = y0 + 0.04 * Math.sin(i * 0.15); // 파도에 출렁이는 구조물
        const inp = emptyInput();
        inp.moveX = Math.floor(i / 30) % 2 ? 1 : -1;
        sim.tick(TICK_DT, [inp]);
        if (p.groundShip !== last) {
          flips++;
          last = p.groundShip;
        }
      }
      expect(flips).toBeLessThanOrEqual(2); // 올라선 뒤로는 계속 구조물 위
    }
  });
});

describe('가파르게 기운 구조물 위', () => {
  const setup = (deg: number, settle = deg < 45 ? 20 : 0) => {
    const sim = new Sim(1, { autoGenerate: true, generate: gen() });
    sim.world.ensureChunk(0, 2, 0);
    const s = new Ship(sim.nextShipId++);
    for (let x = 0; x < 12; x++) for (let z = 0; z < 4; z++) s.body.setBlock(x, 0, z, Block.Planks);
    s.debris = true;
    s.noSolidify = true;
    s.placeAt(8, 50, 8);
    const a = (deg * Math.PI) / 180;
    s.q.set(0, 0, Math.sin(a / 2), Math.cos(a / 2)); // z 축 회전: 로컬 +x 쪽이 올라간다
    s.asleep = true;
    sim.ships.push(s);
    const at = s.localToWorld(6, 1, 2, { x: 0, y: 0, z: 0 });
    const p = sim.addPlayer(at.x, at.y + 0.02, at.z);
    for (let i = 0; i < settle; i++) sim.tick(TICK_DT, [emptyInput()]); // 자리를 잡는다
    return { sim, s, p };
  };
  const localX = (s: Ship, p: { x: number; y: number; z: number }) => s.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 }).x;

  it('마찰각(약 50°) 보다 가파르면 서 있지 못하고 미끄러져 내려가며, 걸어서 거슬러 오를 수 없다', () => {
    const { sim, s, p } = setup(65);
    const x0 = localX(s, p);
    for (let i = 0; i < 40; i++) sim.tick(TICK_DT, [emptyInput()]);
    expect(x0 - localX(s, p)).toBeGreaterThan(0.5); // 아래(-x 쪽)로 미끄러진다
    // 오르막으로 걸어도 올라가지 못한다
    const sim2 = setup(65, 3);
    const y2 = localX(sim2.s, sim2.p);
    sim2.p.yaw = -Math.PI / 2;
    for (let i = 0; i < 40; i++) sim2.sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: 1 }]);
    expect(localX(sim2.s, sim2.p)).toBeLessThan(y2 + 0.3);
  });

  it('가파른 면을 미끄러질 때 뚝뚝 끊기지 않고 속도가 매끄럽게 붙는다 (월드↔구조물 모드를 오가지 않는다)', () => {
    for (const deg of [55, 65]) {
      const sim = new Sim(1, { autoGenerate: true, generate: gen() });
      sim.world.ensureChunk(0, 2, 0);
      const s = new Ship(sim.nextShipId++);
      for (let x = 0; x < 20; x++) for (let z = 0; z < 4; z++) s.body.setBlock(x, 0, z, Block.Planks);
      s.debris = true;
      s.noSolidify = true;
      s.placeAt(8, 60, 8);
      const a = (deg * Math.PI) / 180;
      s.q.set(0, 0, Math.sin(a / 2), Math.cos(a / 2));
      s.updateR();
      s.pq.copy(s.q);
      sim.ships.push(s);
      // 구조물은 공중에 고정해 둔다 (플레이어 무게로 구조물이 움직이거나 떨어지지 않게)
      const hold = (): void => {
        s.asleep = true;
        s.vx = s.vy = s.vz = s.wx = s.wy = s.wz = 0;
      };
      const at = s.localToWorld(15, 1, 2, { x: 0, y: 0, z: 0 });
      const p = sim.addPlayer(at.x, at.y + 0.02, at.z);
      for (let i = 0; i < 12; i++) {
        hold();
        sim.tick(TICK_DT, [emptyInput()]); // 내려앉기
      }
      let prev = localX(s, p);
      let prevD = 0;
      let drops = 0;
      let airborne = 0;
      for (let i = 0; i < 60; i++) {
        hold();
        sim.tick(TICK_DT, [emptyInput()]);
        const x = localX(s, p);
        const d = prev - x;
        prev = x;
        if (d < prevD * 0.7) drops++; // 속도가 눈에 띄게 떨어짐
        prevD = d;
        if (p.groundShip !== s.id) airborne++;
      }
      expect(drops).toBe(0);
      expect(airborne).toBe(0); // 내내 구조물 위
    }
  });

  it('가파른 면에서도 옆으로는 걸을 수 있다 (점프를 누르고 있어야만 움직이는 일이 없다)', () => {
    const { sim, s, p } = setup(65, 3);
    p.yaw = -Math.PI / 2; // +x(오르막) 쪽을 본다: 오른쪽이 z
    const z0 = s.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 }).z;
    for (let i = 0; i < 30; i++) sim.tick(TICK_DT, [{ ...emptyInput(), moveX: 1 }]);
    const z1 = s.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 }).z;
    expect(Math.abs(z1 - z0)).toBeGreaterThan(0.8);
  });

  it('완만한 경사(30°)에서는 미끄러지지 않고 그대로 선다', () => {
    const { sim, s, p } = setup(30);
    const x0 = localX(s, p);
    for (let i = 0; i < 120; i++) sim.tick(TICK_DT, [emptyInput()]);
    expect(Math.abs(localX(s, p) - x0)).toBeLessThan(0.05);
  });
});

describe('구조물이 구르거나 기울 때 시선', () => {
  it('가로축으로 굴러도 올라선 플레이어의 시선(yaw)이 따라 돌지 않는다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: gen() });
    sim.world.ensureChunk(0, 2, 0);
    const s = new Ship(sim.nextShipId++);
    for (let x = 0; x < 6; x++) s.body.setBlock(x, 0, 0, Block.Log);
    s.debris = true;
    s.noSolidify = true;
    s.placeAt(8, 60, 8);
    sim.ships.push(s);
    const at = s.localToWorld(2.5, 1, 0.5, { x: 0, y: 0, z: 0 });
    const p = sim.addPlayer(at.x, at.y + 0.01, at.z);
    p.groundShip = s.id;
    p.yaw = 0.3;
    // 구조물의 로컬 -Z 가 수직에 가까워지도록 x 축으로 굴린다 (이 구간에서 -Z 의 수평 방위각이 요동친다)
    let maxDelta = 0;
    for (let i = 0; i <= 120; i++) {
      const a = (i / 120) * Math.PI * 0.55;
      s.pq.copy(s.q);
      s.q.set(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
      s.updateR();
      const before = p.yaw;
      carryPlayer(sim, p);
      maxDelta = Math.max(maxDelta, Math.abs(p.yaw - before));
    }
    expect(maxDelta).toBeLessThan(0.05); // 굴러도 시선은 거의 그대로 (이전 방식은 한 틱에 수 rad 튄다)
  });
});

describe('플레이어 몸은 캡슐이다', () => {
  const mkSim = () => {
    const sim = new Sim(1, { autoGenerate: true, generate: gen() });
    sim.world.ensureChunk(0, 2, 0);
    return sim;
  };
  it('월드 블록 모서리: 둥근 바닥은 칸 모서리를 비껴 지나가고, 정면으로 겹치면 막힌다', () => {
    const sim = mkSim();
    sim.world.setBlock(5, 50, 5, Block.Stone); // 칸 [5,6]×[50,51]×[5,6]
    // 발이 윗면보다 10cm 아래, 칸 모서리에서 25cm 밖: 사각 기둥이면 걸리지만 캡슐의 둥근 바닥은 비껴간다
    expect(collidesAt(sim, 6.25, 50.9, 5.5)).toBe(false);
    expect(collidesAt(sim, 6.25, 50.9, 5.5, 0)).toBe(false);
    // 중심이 칸 위에 있으면 당연히 겹친다
    expect(collidesAt(sim, 5.5, 50.9, 5.5)).toBe(true);
    // 옆면에 15cm 파고들면 막힌다
    expect(collidesAt(sim, 6.15, 50.2, 5.5)).toBe(true);
  });
  it('구조물 칸 모서리도 같은 캡슐로 판정한다 (월드 블록과 같은 결과)', () => {
    const sim = mkSim();
    const s = new Ship(sim.nextShipId++);
    s.body.setBlock(0, 0, 0, Block.Planks);
    s.placeAt(5, 50, 5);
    sim.ships.push(s);
    const c = s.localToWorld(1.25, 0.9, 0.5, { x: 0, y: 0, z: 0 });
    expect(collidesAt(sim, c.x, c.y, c.z)).toBe(false);
    const d = s.localToWorld(0.5, 0.9, 0.5, { x: 0, y: 0, z: 0 });
    expect(collidesAt(sim, d.x, d.y, d.z)).toBe(true);
  });
});

describe('옆으로 누운 구조물 위', () => {
  it('90° 누운 통나무(물에 뜬 쓰러진 나무처럼) 위에서도 서서 걸을 수 있다 (마찰이 무한인 것처럼 안 움직이던 문제)', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: gen() });
    sim.world.ensureChunk(0, 2, 0);
    const s = new Ship(sim.nextShipId++);
    for (let y = 0; y < 20; y++) for (let x = 0; x < 3; x++) for (let z = 0; z < 3; z++) s.body.setBlock(x, y, z, Block.Log);
    s.debris = true;
    s.noSolidify = true;
    s.placeAt(8, 42, 8);
    const a = Math.PI / 2; // z 축 회전: 세로로 선 통나무가 -x 쪽으로 눕는다
    s.q.set(0, 0, Math.sin(a / 2), Math.cos(a / 2));
    s.updateR();
    s.pq.copy(s.q);
    sim.ships.push(s);
    for (let i = 0; i < 400; i++) sim.tick(TICK_DT, []); // 땅에 놓여 가만히 선다
    let top = -1e9;
    const v = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < s.solid.length; i += 3) {
      s.localToWorld(s.solid[i] + 0.5, s.solid[i + 1] + 0.5, s.solid[i + 2] + 0.5, v);
      top = Math.max(top, v.y + 0.5);
    }
    const p = sim.addPlayer(s.x, top + 0.02, s.z);
    for (let i = 0; i < 30; i++) sim.tick(TICK_DT, [emptyInput()]);
    const x0 = p.x;
    for (let i = 0; i < 60; i++) sim.tick(TICK_DT, [{ ...emptyInput(), moveX: 1 }]);
    expect(p.x - x0).toBeGreaterThan(3); // 1초에 걷기 속도 근처로 간다 (이전에는 0)
    expect(Math.abs(p.y - top)).toBeLessThan(0.1); // 통나무 위에 계속 서 있다
  });
});

describe('70° 넘게 가파른 구조물 면 (월드 좌표계)', () => {
  it('붙어 있으면 위치가 밀려나 순간이동하지 않고 속도로 매끄럽게 미끄러진다 (75° 에서 멈춰 붙지도 않는다)', () => {
    for (const deg of [75, 85]) {
      const sim = new Sim(1, { autoGenerate: true, generate: gen() });
      sim.world.ensureChunk(0, 2, 0);
      const s = new Ship(sim.nextShipId++);
      for (let x = 0; x < 20; x++) for (let z = 0; z < 4; z++) for (let y = 0; y < 2; y++) s.body.setBlock(x, y, z, Block.Planks);
      s.debris = true;
      s.noSolidify = true;
      s.placeAt(8, 70, 8);
      const a = (deg * Math.PI) / 180;
      s.q.set(0, 0, Math.sin(a / 2), Math.cos(a / 2));
      s.updateR();
      s.pq.copy(s.q);
      sim.ships.push(s);
      const hold = (): void => {
        s.asleep = true;
        s.vx = s.vy = s.vz = s.wx = s.wy = s.wz = 0;
      };
      const at = s.localToWorld(16, 2.0, 2, { x: 0, y: 0, z: 0 });
      const n = s.dirToWorld(0, 1, 0, { x: 0, y: 0, z: 0 });
      const p = sim.addPlayer(at.x + n.x * 0.32, at.y + n.y * 0.32 - 0.3, at.z + n.z * 0.32); // 면에 바짝 붙여 놓는다
      let prev = { x: p.x, y: p.y, z: p.z };
      let prevD = 0;
      let teleports = 0;
      let drops = 0;
      let total = 0;
      for (let i = 0; i < 50; i++) {
        hold();
        sim.tick(TICK_DT, [emptyInput()]);
        const d = Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
        prev = { x: p.x, y: p.y, z: p.z };
        total += d;
        if (d > prevD + 0.05) teleports++; // 한 틱에 갑자기 크게 옮겨짐
        if (i > 3 && d < prevD * 0.7) drops++; // 속도가 갑자기 죽음 (멈췄다 다시 떨어짐)
        prevD = d;
      }
      expect(teleports).toBe(0);
      expect(drops).toBe(0);
      expect(total).toBeGreaterThan(1.5); // 붙어서 멈추지도 않는다
    }
  });
});
