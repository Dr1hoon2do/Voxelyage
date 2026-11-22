import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { meshChunk } from '../src/shared/world/mesher';
import { Quat, headingOf } from '../src/shared/core/math3d';
import { emptyInput } from '../src/shared/player';
import { Ship } from '../src/shared/ships/ship';
import { ropeEnds } from '../src/shared/ships/sailRig';
import { buildSloop } from '../src/shared/ships/shipBuilder';
import { Sim } from '../src/shared/sim';
import { World } from '../src/shared/world/world';

/** 평평한 바다: y < 24 는 돌, 24..SEA_Y 는 물. z < wallZ 에는 암벽이 있다. */
function oceanGen(wallZ = -1e9) {
  return (_cx: number, cy: number, cz: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let ly = 0; ly < 16; ly++)
      for (let lz = 0; lz < 16; lz++)
        for (let lx = 0; lx < 16; lx++) {
          const y = cy * 16 + ly;
          const z = cz * 16 + lz;
          let id = 0;
          if (z < wallZ && y < 70) id = Block.Stone;
          else if (y < 24) id = Block.Stone;
          else if (y <= SEA_Y) id = Block.Water;
          d[lx + (lz << 4) + (ly << 8)] = id;
        }
    return d;
  };
}

function oceanSim(wallZ?: number) {
  const sim = new Sim(1, { autoGenerate: true, generate: oceanGen(wallZ) });
  const ship = new Ship(sim.nextShipId++);
  buildSloop(ship);
  ship.placeAt(-3, SEA_LEVEL - 2.1, -5);
  sim.ships.push(ship);
  sim.windAngleOverride = -Math.PI / 2; // 선수(-z) 쪽으로 부는 뒷바람 — 돛이 힘을 받는 방향
  return { sim, ship };
}

const run = (sim: Sim, seconds: number, input = emptyInput()) => {
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) sim.tick(TICK_DT, [input]);
};

describe('월드 생성', () => {
  it('시작 섬은 바다 위로 솟고, 먼 곳은 물 블록이다', () => {
    const sim = new Sim(1337, { autoGenerate: true });
    expect(sim.gen.surfaceAt(0, 0)).toBeGreaterThan(SEA_LEVEL + 4);
    // 섬에서 충분히 먼 해저 위는 물
    let water = 0;
    for (let x = 200; x < 232; x += 4) if (sim.world.getBlock(x, SEA_Y, 300) === Block.Water) water++;
    expect(water).toBeGreaterThan(4);
  });

  it('같은 시드는 같은 지형', () => {
    const a = new Sim(7, { autoGenerate: true }).gen;
    const b = new Sim(7, { autoGenerate: true }).gen;
    for (let i = 0; i < 40; i++) expect(a.surfaceAt(i * 17, i * 9)).toBe(b.surfaceAt(i * 17, i * 9));
  });

  it('시작 선박 위치는 섬 북쪽의 깊은 바다', () => {
    const sim = new Sim(1337, { autoGenerate: true });
    const s = sim.findStart();
    expect(sim.gen.surfaceAt(s.x + 2, s.z + 5)).toBeLessThanOrEqual(SEA_LEVEL - 6);
    expect(s.z).toBeLessThan(-20);
  });
});

describe('물 블록', () => {
  it('메시에 반투명 물 면이 따로 나오고, 수면 윗면은 0.9 높이다', () => {
    const w = new World({ autoGenerate: true, generate: oceanGen() });
    for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) w.ensureChunk(dx, 2 + dy, dz);
    const m = meshChunk(w, w.getChunk(0, 2, 0)!);
    expect(m.water).not.toBeNull();
    // 수면(y=39 → 로컬 7) 윗면의 y = 7.9
    const ys = Array.from(m.water!.positions).filter((_, i) => i % 3 === 1);
    expect(Math.max(...ys)).toBeCloseTo(7.9, 5);
    // 물속 청크 안쪽(수면 아래)에는 면이 없다: 수면 윗면 256칸 + 옆면 없음
    expect(m.water!.indices.length / 6).toBe(256);
  });

  it('수면 아래를 파면 물이 차오른다 (수면 높이까지만)', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: oceanGen() });
    // 해저 바닥(y=23)에 구덩이를 파는 대신, 물 한가운데에 고체 블록을 놓았다 캔다
    sim.world.setBlock(5, 30, 5, Block.Stone);
    sim.world.setBlock(5, 30, 5, Block.Air);
    expect(sim.world.getBlock(5, 30, 5)).toBe(Block.Air);
    for (let i = 0; i < 5; i++) sim.water.step(64);
    expect(sim.world.getBlock(5, 30, 5)).toBe(Block.Water);
    // 수면 위 칸은 차지 않는다
    sim.world.setBlock(5, SEA_Y + 3, 5, Block.Stone);
    sim.world.setBlock(5, SEA_Y + 3, 5, Block.Air);
    sim.water.step(64);
    expect(sim.world.getBlock(5, SEA_Y + 3, 5)).toBe(Block.Air);
  });
});

describe('선박 물리', () => {
  it('선박은 물에 뜨고, 흘수가 적당하며, 뒤집히지 않는다', () => {
    const { sim, ship } = oceanSim();
    sim.addPlayer(100, 60, 100);
    run(sim, 25);
    expect(Number.isFinite(ship.y)).toBe(true);
    // 용골 밑바닥(로컬 y=0)의 월드 높이
    const keel = ship.localToWorld(3.5, 0, 5, { x: 0, y: 0, z: 0 }).y;
    const deck = ship.localToWorld(3.5, 3, 5, { x: 0, y: 0, z: 0 }).y; // 갑판 윗면
    expect(keel).toBeGreaterThan(36.5);
    expect(keel).toBeLessThan(39);
    expect(deck).toBeGreaterThan(SEA_LEVEL); // 갑판이 수면 위
    expect(deck - SEA_LEVEL).toBeLessThan(2.5);
    expect(ship.R[4]).toBeGreaterThan(0.98); // 거의 수평
    expect(ship.speed).toBeLessThan(0.3); // 정지
    // 선체 안쪽은 건조 영역으로 인식된다
    expect(ship.dryCount).toBeGreaterThan(20);
    const inside = ship.localToWorld(3.5, 1.5, 5.5, { x: 0, y: 0, z: 0 });
    expect(ship.isDryWorld(inside.x, inside.y, inside.z)).toBe(true);
  });

  it('돛을 펴면 앞(-z)으로 나아가고, 방향타로 선회한다', () => {
    const { sim, ship } = oceanSim();
    sim.addPlayer(100, 60, 100);
    run(sim, 8);
    const z0 = ship.z;
    ship.sailSet = 1; ship.sailTrim = 1.4;
    run(sim, 30);
    expect(ship.forwardSpeed).toBeGreaterThan(2.5);
    expect(ship.z).toBeLessThan(z0 - 20); // -z 방향으로 전진
    expect(ship.R[4]).toBeGreaterThan(0.85); // 돛 때문에 기울어도 전복되지 않는다

    const h0 = headingOf(ship.q);
    ship.steer = 1; // 우현 = 시계 방향 = heading 감소
    run(sim, 3);
    const dh = Math.atan2(Math.sin(headingOf(ship.q) - h0), Math.cos(headingOf(ship.q) - h0));
    expect(dh).toBeLessThan(-0.4);
    expect(dh).toBeGreaterThan(-2.5); // 한 바퀴 돌아버리지는 않는다
    expect(ship.R[4]).toBeGreaterThan(0.7);
  });

  it('암벽에 부딪히면 뚫고 나가지 않고, 선체가 충격 피해를 입는다', () => {
    const { sim, ship } = oceanSim(-45);
    sim.addPlayer(100, 60, 100);
    run(sim, 5);
    const before = ship.solid.length / 3;
    ship.sailSet = 1; ship.sailTrim = 1.4;
    run(sim, 40);
    ship.refresh();
    // 남은 선체의 어떤 블록 중심도 벽(z=-45)을 넘지 않는다
    let minZ = Infinity;
    for (let i = 0; i < ship.solid.length; i += 3) minZ = Math.min(minZ, ship.localToWorld(ship.solid[i] + 0.5, ship.solid[i + 1] + 0.5, ship.solid[i + 2] + 0.5, { x: 0, y: 0, z: 0 }).z);
    expect(minZ).toBeGreaterThan(-45.2);
    expect(ship.speed).toBeLessThan(6);
    // 세게 들이받은 선수가 상했다 (피해가 쌓였거나 일부가 부서졌다)
    let hurt = ship.solid.length / 3 < before;
    for (const c of ship.body.chunks.values()) if (c.damage?.some((d) => d > 0)) hurt = true;
    expect(hurt).toBe(true);
  });

  it('블록을 더하면 질량중심이 옮겨져도 이미 있던 블록의 월드 위치는 그대로다', () => {
    const { sim, ship } = oceanSim();
    sim.addPlayer(100, 60, 100);
    run(sim, 10);
    const before = ship.localToWorld(3.5, 3.5, 8.5, { x: 0, y: 0, z: 0 });
    ship.body.setBlock(10, 3, 9, Block.Stone); // 한쪽에 무거운 블록 (돌)
    ship.refresh();
    const after = ship.localToWorld(3.5, 3.5, 8.5, { x: 0, y: 0, z: 0 });
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    expect(after.z).toBeCloseTo(before.z, 6);
  });
});

describe('선박 위의 플레이어', () => {
  it('항해 중에도 갑판에 서 있다 (움직이는 발판)', () => {
    const { sim, ship } = oceanSim();
    const p = sim.addPlayer();
    const w = ship.localToWorld(3.5, 3.2, 9.4, { x: 0, y: 0, z: 0 });
    p.x = w.x;
    p.y = w.y;
    p.z = w.z;
    run(sim, 6);
    expect(p.groundShip).toBe(ship.id);
    const l0 = ship.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
    ship.sailSet = 1; ship.sailTrim = 1.4;
    ship.steer = 0.6;
    run(sim, 20);
    expect(p.groundShip).toBe(ship.id);
    const l1 = ship.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
    expect(Math.hypot(l1.x - l0.x, l1.z - l0.z)).toBeLessThan(1.0); // 20초 항해·선회 동안 갑판에서 거의 밀리지 않는다
    expect(Math.abs(l1.y - l0.y)).toBeLessThan(0.4);
  });

  it('조타륜을 잡으면 돛 조절과 방향타로 조종하고, 내릴 수 있다', () => {
    const { sim, ship } = oceanSim();
    const p = sim.addPlayer();
    const w = ship.localToWorld(4.5, 3.2, 9.6, { x: 0, y: 0, z: 0 });
    p.x = w.x;
    p.y = w.y;
    p.z = w.z;
    run(sim, 3);
    // 눈높이에서 조타륜 중심(로컬 4.5, 3.5, 8.5)을 겨냥한다
    const eye = { x: p.x, y: p.y + 1.62, z: p.z };
    const hc = ship.localToWorld(4.5, 3.5, 8.5, { x: 0, y: 0, z: 0 });
    const dl = Math.hypot(hc.x - eye.x, hc.y - eye.y, hc.z - eye.z);
    const t = sim.pick(eye.x, eye.y, eye.z, (hc.x - eye.x) / dl, (hc.y - eye.y) / dl, (hc.z - eye.z) / dl, 4);
    expect(t?.id).toBe(Block.Helm);
    expect(sim.interactHelm(p, t!).type).toBe('mounted');
    run(sim, 1, { ...emptyInput(), moveX: 1 }); // 조타륜을 우현으로 돌린다
    expect(p.mounted).toBe(ship.id);
    expect(ship.steer).toBeGreaterThan(0.5);
    run(sim, 1, { ...emptyInput(), moveX: -1 });
    const wheel = ship.steer;
    run(sim, 0.1, { ...emptyInput(), dismount: true });
    expect(p.mounted).toBe(0);
    expect(ship.steer).toBe(wheel); // 놓아도 키는 그 자리에 남는다
  });

  it('할야드를 잡으면 W/S 로 돛을 올리고 내리고, 시트를 잡으면 A/D 로 각도를 돌린다. 달리면 배가 나아간다', () => {
    const { sim, ship } = oceanSim();
    const p = sim.addPlayer();
    const w = ship.localToWorld(2.6, 3.2, 6.7, { x: 0, y: 0, z: 0 });
    p.x = w.x;
    p.y = w.y;
    p.z = w.z;
    run(sim, 3);
    const g = ship.sailGroups[0];
    /** 줄의 매듭 근처(갑판에서 위로 0.7 m 쯤)를 눈높이에서 겨냥해 조준한다 */
    const aimAt = (kind: 'halyard' | 'sheet') => {
      const e = ropeEnds(g, kind);
      const len = Math.hypot(e.tx - e.bx, e.ty - e.by, e.tz - e.bz);
      const f = 0.7 / len;
      const hc = ship.localToWorld(e.bx + (e.tx - e.bx) * f, e.by + (e.ty - e.by) * f, e.bz + (e.tz - e.bz) * f, { x: 0, y: 0, z: 0 });
      const eye = { x: p.x, y: p.y + 1.62, z: p.z };
      const dl = Math.hypot(hc.x - eye.x, hc.y - eye.y, hc.z - eye.z);
      return sim.pick(eye.x, eye.y, eye.z, (hc.x - eye.x) / dl, (hc.y - eye.y) / dl, (hc.z - eye.z) / dl, 6);
    };
    // 할야드: 올리고 내린다 (각도는 안 변한다)
    const t1 = aimAt('halyard');
    expect(t1?.rope).toBe('halyard');
    expect(sim.use(p, t1!)?.type).toBe('roped');
    expect(p.rope).toBe(ship.id);
    const trim0 = g.trim;
    run(sim, 3, { ...emptyInput(), moveZ: 1, moveX: 1 });
    expect(g.set).toBeGreaterThan(0.9);
    expect(g.trim).toBe(trim0);
    run(sim, 0.1, { ...emptyInput(), dismount: true });
    expect(p.rope).toBe(0);
    // 시트: 각도만 변한다 (뒷바람이라 쉼 자세 = 직각으로 활짝). 돛대 반대쪽 줄걸이라 그쪽으로 옮겨 선다
    const w2 = ship.localToWorld(4.4, 3.2, 6.7, { x: 0, y: 0, z: 0 });
    p.x = w2.x;
    p.z = w2.z;
    run(sim, 0.5);
    const t2 = aimAt('sheet');
    expect(t2?.rope).toBe('sheet');
    expect(sim.use(p, t2!)?.type).toBe('roped');
    const set1 = g.set;
    run(sim, 2, { ...emptyInput(), moveX: -1, moveZ: 1 });
    expect(g.trim).toBeLessThan(trim0 - 0.5);
    expect(g.set).toBe(set1);
    run(sim, 3, { ...emptyInput(), moveX: 1 });
    expect(g.trim).toBeGreaterThan(trim0 - 0.2);
    run(sim, 0.1, { ...emptyInput(), dismount: true });
    run(sim, 8);
    expect(ship.forwardSpeed).toBeGreaterThan(1);
    // 내리기 (다시 할야드 쪽으로)
    const w3 = ship.localToWorld(2.6, 3.2, 6.7, { x: 0, y: 0, z: 0 });
    p.x = w3.x;
    p.z = w3.z;
    run(sim, 0.5);
    const t3 = aimAt('halyard');
    sim.use(p, t3!);
    run(sim, 3.2, { ...emptyInput(), moveZ: -1 });
    expect(g.set).toBeLessThan(0.1);
    run(sim, 0.1, { ...emptyInput(), dismount: true });
    expect(p.rope).toBe(0);
  });

  it('배가 기울어 있어도 갑판 위를 막힘 없이 걸을 수 있다', () => {
    const { sim, ship } = oceanSim();
    const p = sim.addPlayer();
    const w = ship.localToWorld(5.5, 3.2, 9.5, { x: 0, y: 0, z: 0 });
    p.x = w.x;
    p.y = w.y;
    p.z = w.z;
    run(sim, 5);
    ship.sailSet = 1; ship.sailTrim = 1.4;
    ship.steer = 1; // 급히 꺾으면 옆으로 기운다
    run(sim, 6);
    expect(Math.abs(ship.R[3])).toBeGreaterThan(0.05); // 실제로 기울어 있다
    const z0 = ship.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 }).z;
    let maxStall = 0;
    let stall = 0;
    for (let i = 0; i < 50; i++) {
      p.yaw = headingOf(ship.q); // 선수 방향을 보며 전진
      const before = ship.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
      sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: 1 }]);
      const after = ship.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
      stall = before.z - after.z < 0.02 && i > 10 ? stall + 1 : 0;
      maxStall = Math.max(maxStall, stall);
    }
    const z1 = ship.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 }).z;
    expect(z0 - z1).toBeGreaterThan(3); // 0.8초에 3m 이상 전진 (걷기 5 m/s, 선수 뱃전은 5.5m 앞)
    expect(maxStall).toBeLessThan(8);
  });

  it('물에서 가만히 있으면 가라앉고, 점프를 누르고 있으면 수면까지만 떠오른다', () => {
    const { sim } = oceanSim();
    const p = sim.addPlayer(40, 36, 40);
    run(sim, 1);
    const y0 = p.y;
    run(sim, 1.5);
    expect(p.inWater).toBe(true);
    expect(p.y).toBeLessThan(y0 - 0.5);
    for (let i = 0; i < 300; i++) sim.tick(TICK_DT, [{ ...emptyInput(), jump: true }]);
    expect(p.y + 1.62).toBeGreaterThan(SEA_LEVEL - 0.6);
    expect(p.y).toBeLessThan(SEA_LEVEL); // 물 밖으로 솟구치지 않는다
  });

  it('물에서 수면 위 한 칸 이내의 선체 가장자리는 타고 올라 갑판에 오른다', () => {
    const { sim, ship } = oceanSim();
    run(sim, 8);
    const p = sim.addPlayer();
    // 우현 옆 물 속 (로컬 x=4.5+1.5, z=6.5 → 양현 중앙의 방현재 틈)
    const w = ship.localToWorld(8.2, 1.2, 6.5, { x: 0, y: 0, z: 0 });
    p.x = w.x;
    p.y = SEA_LEVEL - 1.6;
    p.z = w.z;
    p.yaw = Math.PI / 2; // -x 쪽(선체 방향)을 본다: 전방 = (-sin, -cos) = (-1, 0)
    let boarded = false;
    for (let i = 0; i < 360 && !boarded; i++) {
      sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: 1, jump: true }]);
      if (p.groundShip === ship.id && !p.inWater) boarded = true;
    }
    expect(boarded).toBe(true);
  });

  it('수면에서 한 칸보다 높은 벽은 타고 오르지 못한다', () => {
    const { sim, ship } = oceanSim();
    run(sim, 8);
    const p = sim.addPlayer();
    const w = ship.localToWorld(8.2, 1.2, 2.5, { x: 0, y: 0, z: 0 }); // 방현재가 있는 높은 현측
    p.x = w.x;
    p.y = SEA_LEVEL - 1.6;
    p.z = w.z;
    p.yaw = Math.PI / 2;
    let boarded = false;
    for (let i = 0; i < 360 && !boarded; i++) {
      sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: 1 }]);
      if (p.groundShip === ship.id && !p.inWater) boarded = true;
    }
    expect(boarded).toBe(false);
  });
});

describe('기운 선박 위에서 걷기', () => {
  /** 땅 위에 평평한 갑판을 놓고(양쪽에 뱃전 벽) roll/pitch 만큼 기울여 고정한 뒤 플레이어를 세운다 */
  function tiltedDeck(roll: number, pitch: number, at: [number, number] = [5.5, 8.5]) {
    const { sim, ship } = oceanSim();
    const q = new Quat(0, 0, Math.sin(roll / 2), Math.cos(roll / 2));
    const qp = new Quat(Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2));
    ship.q.set(
      qp.w * q.x + qp.x * q.w + qp.y * q.z - qp.z * q.y,
      qp.w * q.y - qp.x * q.z + qp.y * q.w + qp.z * q.x,
      qp.w * q.z + qp.x * q.y - qp.y * q.x + qp.z * q.w,
      qp.w * q.w - qp.x * q.x - qp.y * q.y - qp.z * q.z,
    ).normalize();
    ship.updateR();
    ship.px = ship.x; ship.py = ship.y; ship.pz = ship.z; ship.pq.copy(ship.q);
    // 기운 채로 고정해 둔다 (부력이 되돌리지 않게 매 틱 속도를 지운다)
    const hold = (): void => {
      ship.pinned = true; // 엔진의 고정 몸체로 둔다
    };
    const p = sim.addPlayer();
    const w = ship.localToWorld(at[0], 3.05, at[1], { x: 0, y: 0, z: 0 });
    p.x = w.x; p.y = w.y; p.z = w.z;
    p.yaw = headingOf(ship.q);
    const step = (input: ReturnType<typeof emptyInput>) => {
      hold();
      sim.tick(TICK_DT, [input]);
    };
    for (let i = 0; i < 30; i++) step(emptyInput()); // 착지
    const local = () => ship.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
    return { ship, p, step, local };
  }

  for (const [roll, pitch] of [[0.25, 0], [-0.3, 0], [0, 0.25], [0.2, -0.2], [0, 0.4], [0.35, 0.2]] as const) {
    it(`roll ${roll} / pitch ${pitch} 로 기울어도 갑판에 서서 걷는다 (끼임·위로 튐 없음)`, () => {
      const { p, ship, step, local } = tiltedDeck(roll, pitch);
      expect(p.groundShip).toBe(ship.id);
      expect(local().y).toBeLessThan(3.3); // 갑판 위에 서 있다 (로컬 높이 3 근처)
      expect(local().y).toBeGreaterThan(2.9);
      let stall = 0, maxStall = 0, maxY = 0;
      const z0 = local().z;
      for (let i = 0; i < 40; i++) {
        p.yaw = headingOf(ship.q);
        const b = local();
        step({ ...emptyInput(), moveZ: 1 }); // 선수 쪽으로 전진
        const a = local();
        stall = b.z - a.z < 0.02 && i > 8 ? stall + 1 : 0;
        maxStall = Math.max(maxStall, stall);
        maxY = Math.max(maxY, a.y - 3);
      }
      expect(z0 - local().z).toBeGreaterThan(2);
      expect(maxStall).toBeLessThan(5);
      expect(maxY).toBeLessThan(0.3); // 튀어 오르지 않는다
      expect(p.groundShip).toBe(ship.id);
    });
  }

  // 기운 뱃전 벽에 계속 밀어도 벽을 넘거나 위로 튀지 않는다
  for (const [roll, dir] of [[0.1, -1], [0.3, -1], [0.5, -1], [-0.5, 1], [0.3, 1]] as const) {
    it(`roll ${roll} 로 기운 ${dir > 0 ? '우현' : '좌현'} 뱃전에 계속 부딪혀도 벽을 넘거나 위로 튀지 않는다`, () => {
      const { p, ship, step, local } = tiltedDeck(roll, 0, [3.5, 8.5]);
      let maxY = 0, minX = 99, maxX = -99;
      for (let i = 0; i < 150; i++) {
        p.yaw = headingOf(ship.q);
        step({ ...emptyInput(), moveX: dir });
        const l = local();
        maxY = Math.max(maxY, l.y - 3);
        minX = Math.min(minX, l.x);
        maxX = Math.max(maxX, l.x);
      }
      expect(maxX).toBeLessThan(6 - 0.3 + 0.25); // 우현 벽(로컬 x=6)을 뚫지 않는다
      expect(minX).toBeGreaterThan(1 + 0.3 - 0.25); // 좌현 벽(로컬 x=0~1)을 뚫지 않는다 (월드에서 똑바로 선 몸이라 기운 벽에서는 로컬 기준으로 조금 더 파고든다)
      expect(maxY).toBeLessThan(0.6); // 벽 위로 튀어 오르지 않는다
      // 배 밖으로 나가지 않는다 (크게 기울면 뱃전과 갑판 사이 좁은 모서리에 끼어 서지는 못할 수 있다)
      expect(local().x).toBeGreaterThan(0.5);
      expect(local().x).toBeLessThan(6.5);
      expect(local().y).toBeLessThan(4.2);
    });
  }

  it('기울어진 배 위에서 점프하면 갑판 위로 솟았다가 다시 착지한다', () => {
    const { p, ship, step, local } = tiltedDeck(0.2, 0, [3.5, 9.5]);
    let maxY = 0;
    step({ ...emptyInput(), jump: true });
    for (let i = 0; i < 70; i++) {
      step(emptyInput());
      maxY = Math.max(maxY, local().y - 3);
    }
    expect(maxY).toBeGreaterThan(0.5); // 실제로 뛰었다
    expect(p.groundShip).toBe(ship.id); // 다시 갑판에 내려앉았다
    expect(local().y).toBeLessThan(3.3);
  });
});

describe('선박 조립', () => {
  it('월드에 지은 배 모양을 조타륜 기준으로 선박으로 만든다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: oceanGen() });
    const w = sim.world;
    // 수면 위 허공에 판자 바닥과 조타륜 (공중에 지어도 이어진 craft 블록이면 조립됨)
    for (let x = 0; x < 4; x++) for (let z = 0; z < 6; z++) w.setBlock(x, 50, z, Block.Planks);
    w.setBlock(1, 51, 2, Block.Helm);
    w.setBlock(2, 51, 2, Block.Sail);
    w.setBlock(10, 50, 10, Block.Planks); // 이어지지 않은 블록은 남는다
    w.setBlock(3, 50, 7, Block.Stone); // craft 가 아닌 블록은 따라오지 않는다
    const p = sim.addPlayer(1, 60, 1);
    const res = sim.interactHelm(p, { kind: 'world', id: Block.Helm, x: 1, y: 51, z: 2, nx: 0, ny: 1, nz: 0, dist: 1 });
    expect(res.type).toBe('assembled');
    expect(sim.ships).toHaveLength(1);
    const ship = sim.ships[0];
    expect(ship.solid.length / 3).toBe(4 * 6 + 2);
    expect(w.getBlock(1, 51, 2)).toBe(Block.Air);
    expect(w.getBlock(0, 50, 0)).toBe(Block.Air);
    expect(w.getBlock(10, 50, 10)).toBe(Block.Planks);
    expect(w.getBlock(3, 50, 7)).toBe(Block.Stone);
    // 같은 자리에 그대로 놓인다
    const l = ship.localToWorld(0.5, 0.5, 0.5, { x: 0, y: 0, z: 0 });
    expect(l.x).toBeCloseTo(1.5, 6);
    expect(l.y).toBeCloseTo(51.5, 6);
    expect(l.z).toBeCloseTo(2.5, 6);
  });
});

describe('저장', () => {
  it('선박을 저장했다 불러오면 같은 상태다', () => {
    const { sim, ship } = oceanSim();
    sim.addPlayer(100, 60, 100);
    run(sim, 6);
    ship.sailSet = 0.5; ship.sailTrim = 1.4;
    const snap = JSON.parse(JSON.stringify({ ...sim.snapshot(), ships: [] })); // 플레이어/시간 직렬화 확인
    expect(snap.seed).toBe(1);
    const copy = Ship.deserialize(ship.serialize());
    expect(copy.solid.length).toBe(ship.solid.length);
    expect(copy.mass).toBeCloseTo(ship.mass, 6);
    expect(copy.x).toBeCloseTo(ship.x, 9);
    expect(copy.sailSet).toBe(0.5);
    expect(copy.dryCount).toBe(ship.dryCount);
  });
});
