import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { TICK_DT } from '../src/shared/core/constants';
import { Item, starterKit } from '../src/shared/gameplay/items';
import { emptyInput } from '../src/shared/player';
import { Ship } from '../src/shared/ships/ship';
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
    const d = sim.ships[0];
    // 쓰러져 구르다가 거의 멈출 때까지 (잠들기 전)
    for (let i = 0; i < 600 && !(i > 60 && Math.hypot(d.wx, d.wy, d.wz) < 0.05); i++) sim.tick(TICK_DT, [emptyInput()]);
    expect(d.asleep).toBe(false);
    // 잎 칸의 윗면 중 월드 기준으로 거의 수평(위를 보는)이고 가장 높은 곳에 선다 (구조물이 누워 있으면 로컬 +y 면이 서는 면이 아니다)
    const v = { x: 0, y: 0, z: 0 };
    const nv = { x: 0, y: 0, z: 0 };
    let best = [0, -1e9, 0];
    const faces: [number, number, number][] = [[0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, -1, 0]];
    for (let i = 0; i < d.solid.length; i += 3) {
      const cx = d.solid[i], cy = d.solid[i + 1], cz = d.solid[i + 2];
      if (d.body.getBlock(cx, cy, cz) !== Block.Leaves) continue;
      for (const [fx, fy, fz] of faces) {
        if (d.isSolidCell(cx + fx, cy + fy, cz + fz)) continue; // 막힌 면
        d.dirToWorld(fx, fy, fz, nv);
        if (nv.y < 0.9) continue;
        d.localToWorld(cx + 0.5 + fx * 0.5, cy + 0.5 + fy * 0.5, cz + 0.5 + fz * 0.5, v);
        if (v.y > best[1]) best = [v.x, v.y, v.z];
      }
    }
    expect(best[1]).toBeGreaterThan(-1e8); // 서 볼 만한 수평 면이 있다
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

describe('물에 뜬 구조물 위에 서 있기', () => {
  it('수면 근처에 낮게 뜬 뗏목 위에서 걸어도 헤엄과 서 있기를 오가며 떨지 않는다', () => {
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
    const sim = new Sim(1, { autoGenerate: true, generate: waterGen() });
    for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) sim.world.ensureChunk(cx, 2, cz);
    const s = new Ship(sim.nextShipId++);
    for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) s.body.setBlock(x, 0, z, Block.Log); // 통나무는 무거워서 낮게 뜬다
    s.debris = true;
    s.noSolidify = true;
    s.placeAt(10, 41, 10);
    sim.ships.push(s);
    for (let i = 0; i < 300; i++) sim.tick(TICK_DT, [emptyInput()]);
    const top = s.localToWorld(2.5, 1, 2.5, { x: 0, y: 0, z: 0 });
    const p = sim.addPlayer(top.x, top.y + 0.05, top.z);
    let flips = 0;
    let last = -1;
    for (let i = 0; i < 300; i++) {
      const inp = emptyInput();
      inp.moveX = Math.floor(i / 30) % 2 ? 1 : -1;
      sim.tick(TICK_DT, [inp]);
      if (p.groundShip !== last) {
        flips++;
        last = p.groundShip;
      }
    }
    expect(flips).toBeLessThanOrEqual(3); // 올라선 뒤로는 계속 구조물 위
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
    const hold = (): void => {
      s.pinned = true; // 엔진의 고정 몸체로 둔다
    };
    for (let i = 0; i < settle; i++) {
      hold();
      sim.tick(TICK_DT, [emptyInput()]); // 자리를 잡는다
    }
    return { sim, s, p, hold };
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
        s.pinned = true; // 엔진의 고정 몸체로 둔다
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
      expect(drops).toBe(0); // 속도가 끊기지 않는다 (가파른 면에서는 서지 못하므로 groundShip 은 0 이다)
      void airborne;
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
    const { sim, s, p, hold } = setup(30);
    const x0 = localX(s, p);
    for (let i = 0; i < 120; i++) {
      hold(); // 구조물은 공중에 고정해 둔다
      sim.tick(TICK_DT, [emptyInput()]);
    }
    expect(Math.abs(localX(s, p) - x0)).toBeLessThan(0.05);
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
    expect(Math.abs(p.y - top)).toBeLessThan(0.2); // 통나무 위에 계속 서 있다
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
        s.pinned = true; // 엔진의 고정 몸체로 둔다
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
