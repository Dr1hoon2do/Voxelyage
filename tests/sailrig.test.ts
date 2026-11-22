import { describe, expect, it } from 'vitest';
import { buildSailGroups, clothHeight, ropeEnds, rayPanel, rayRope, restTrim } from '../src/shared/ships/sailRig';

let n = 0;
const nid = () => ++n;
const wall = (x0: number, x1: number, y0: number, y1: number, z: number): number[] => {
  const c: number[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) c.push(x, y, z);
  return c;
};

describe('돛 뭉치', () => {
  it('붙어 있는 돛 블록은 한 뭉치, 떨어져 있으면 따로다', () => {
    const cells = [...wall(0, 6, 5, 9, 4), ...wall(0, 2, 5, 7, 12)];
    const g = buildSailGroups(cells, [], nid);
    expect(g.length).toBe(2);
    expect(g.map((x) => x.cells.length / 3).sort((a, b) => a - b)).toEqual([9, 35]);
  });
  it('모서리만 닿으면(대각선) 이어지지 않는다', () => {
    expect(buildSailGroups([0, 0, 0, 1, 1, 1], [], nid).length).toBe(2);
  });
  it('쉼 각도는 블록이 늘어선 방향을 따른다', () => {
    const g = buildSailGroups(wall(0, 6, 5, 9, 4), [], nid)[0];
    expect(g.axis).toBe(0);
    expect(g.trim).toBeCloseTo(restTrim(0));
    expect(g.cx).toBeCloseTo(3.5);
    expect(g.len).toBe(7);
  });
  it('블록을 더하거나 빼도 폄·각도·id 가 이어진다', () => {
    const a = buildSailGroups(wall(0, 6, 5, 9, 4), [], nid)[0];
    a.set = 0.6;
    a.trim = 0.9;
    const b = buildSailGroups([...wall(0, 6, 5, 9, 4), 7, 7, 4], [a], nid)[0];
    expect(b.id).toBe(a.id);
    expect(b.set).toBe(0.6);
    expect(b.trim).toBe(0.9);
  });
  it('가운데 블록을 빼서 둘로 갈라지면 큰 쪽이 상태를 물려받는다', () => {
    const a = buildSailGroups(wall(0, 6, 5, 5, 4), [], nid)[0];
    a.set = 1;
    const cells = wall(0, 6, 5, 5, 4).filter((_, i, arr) => !(arr[Math.floor(i / 3) * 3] === 5));
    const gs = buildSailGroups(cells, [a], nid);
    expect(gs.length).toBe(2);
    const big = gs.find((g) => g.cells.length === 15)!;
    expect(big.set).toBe(1);
    expect(gs.find((g) => g.cells.length === 3)!.set).toBe(0);
  });
  it('접으면 천이 위에 말려 높이가 줄어든다', () => {
    const g = buildSailGroups(wall(0, 6, 5, 9, 4), [], nid)[0];
    g.set = 1;
    expect(clothHeight(g)).toBeCloseTo(5);
    g.set = 0;
    expect(clothHeight(g)).toBeLessThan(0.5);
  });
});

describe('돛 천 조준', () => {
  const g = () => {
    const s = buildSailGroups(wall(0, 6, 5, 9, 4), [], nid)[0];
    s.set = 1;
    return s;
  };
  it('쉼 자세(선체와 직각)의 천을 앞에서 맞춘다', () => {
    const s = g();
    const h = rayPanel(s, 3.5, 7.5, 9, 0, 0, -1, 10)!;
    expect(h).not.toBeNull();
    expect(h.t).toBeCloseTo(4.5 - 0.0, 0);
    expect(h.z).toBe(4);
    expect(h.y).toBe(7);
  });
  it('각도를 돌리면 천이 따라 돌아서 원래 자리에서는 빗나간다', () => {
    const s = g();
    s.trim = 0; // 선체와 나란히
    expect(rayPanel(s, 0.5, 7.5, 9, 0, 0, -1, 20)).toBeNull(); // 원래 칸(x=0)은 이제 천이 없다
    expect(rayPanel(s, 3.5, 7.5, 9, 0, 0, -1, 20)).toBeNull(); // 천은 가장자리만 보여 정면 레이는 지나친다
    expect(rayPanel(s, 9, 7.5, 4.5, -1, 0, 0, 20)).not.toBeNull(); // 옆에서는 맞는다
  });
  it('접으면 위쪽만 맞는다', () => {
    const s = g();
    s.set = 0;
    expect(rayPanel(s, 3.5, 5.5, 9, 0, 0, -1, 20)).toBeNull();
    expect(rayPanel(s, 3.5, 9.9, 9, 0, 0, -1, 20)).not.toBeNull();
  });
});

import { Block } from '../src/shared/world/blocks';
import { Ship } from '../src/shared/ships/ship';
import { Sim } from '../src/shared/sim';
import { TICK_DT, SEA_LEVEL } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';

function twoSailShip() {
  const sim = new Sim(1, { autoGenerate: true });
  const ship = new Ship(sim.nextShipId++);
  for (let z = 0; z < 12; z++) for (let x = 0; x < 7; x++) ship.body.setBlock(x, 0, z, Block.Planks);
  for (let y = 1; y <= 8; y++) ship.body.setBlock(3, y, 3, Block.Log);
  for (let y = 1; y <= 8; y++) ship.body.setBlock(3, y, 9, Block.Log);
  for (let y = 4; y <= 7; y++) for (let x = 1; x <= 5; x++) {
    ship.body.setBlock(x, y, 3, Block.Sail); // 앞 돛
    ship.body.setBlock(x, y, 9, Block.Sail); // 뒤 돛 (앞 돛과 떨어져 있다)
  }
  const st = sim.findStart(); // 섬을 피해 깊은 바다에 띄운다
  ship.placeAt(st.x, SEA_LEVEL - 1.2, st.z);
  sim.ships.push(ship);
  return { sim, ship };
}

describe('Ship 의 돛 뭉치', () => {
  it('떨어진 돛은 따로 조절된다', () => {
    const { ship } = twoSailShip();
    ship.prepare();
    expect(ship.sailGroups.length).toBe(2);
    const [a, b] = ship.sailGroups;
    a.set = 1;
    expect(ship.sailGroups[1].set).toBe(0);
    expect(ship.sailSet).toBe(1);
    expect(b.id).not.toBe(a.id);
  });

  it('한 뭉치만 펴면 그 돛만 힘을 낸다', () => {
    const { sim, ship } = twoSailShip();
    ship.prepare();
    sim.windAngleOverride = -Math.PI / 2;
    const f0 = new Float64Array(6), f1 = new Float64Array(6);
    const env = { world: sim.world, windX: 0, windZ: -1, windSpeed: 8 };
    ship.sailGroups[0].set = 1;
    ship.computeForces(env, f0);
    ship.sailGroups[1].set = 1;
    ship.computeForces(env, f1);
    const horizontal = (f: Float64Array) => Math.hypot(f[0], f[2]);
    expect(horizontal(f1)).toBeGreaterThan(horizontal(f0) * 1.5);
  });

  it('저장하고 불러오면 뭉치별 폄·각도가 그대로다', () => {
    const { sim, ship } = twoSailShip();
    ship.prepare();
    ship.sailGroups[0].set = 0.4;
    ship.sailGroups[0].trim = 0.3;
    ship.sailGroups[1].set = 0.9;
    ship.sailGroups[1].trim = -1.1;
    const back = Sim.restore(structuredClone(sim.snapshot()), { autoGenerate: true }).ships[0];
    back.prepare();
    expect(back.sailGroups.map((g) => [g.set, g.trim])).toEqual(ship.sailGroups.map((g) => [g.set, g.trim]));
  });

  it('돛은 천이라 몸이 부딪히지 않고 지나간다 (돛 칸 한가운데로 떨어져 갑판에 선다)', () => {
    const { sim, ship } = twoSailShip();
    const p = sim.addPlayer(100, 80, 100); // 배에서 멀리 두고 배를 먼저 안정시킨다
    for (let i = 0; i < 240; i++) sim.tick(TICK_DT, [emptyInput()]);
    const h = ship.localToWorld(1.5, 7.5, 3.5, { x: 0, y: 0, z: 0 }); // 앞 돛 칸 위쪽 한가운데
    p.x = h.x; p.y = h.y; p.z = h.z;
    p.vx = p.vy = p.vz = 0;
    for (let i = 0; i < 150; i++) sim.tick(TICK_DT, [emptyInput()]);
    const l = ship.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
    expect(p.groundShip).toBe(ship.id);
    expect(l.y).toBeLessThan(2); // 갑판(y=1) 위에 섰다: 돛 칸(y 4~7)에 걸려 있지 않다
  });

  it('돛 천을 조준하면 돛 블록(칸)이 대상이다. 돌린 천은 원래 칸 자리에서 맞지 않는다', () => {
    const { ship } = twoSailShip();
    ship.prepare();
    const g = ship.sailGroups[0];
    g.set = 1;
    g.trim = Math.PI / 2; // 쉼 자세 (x 방향)
    const world = (x: number, y: number, z: number) => ship.localToWorld(x, y, z, { x: 0, y: 0, z: 0 });
    const o = world(3.5, 5.5, 8), t = world(3.5, 5.5, 3.5);
    const d = { x: t.x - o.x, y: t.y - o.y, z: t.z - o.z };
    const L = Math.hypot(d.x, d.y, d.z);
    const hit = ship.raycast(o.x, o.y, o.z, d.x / L, d.y / L, d.z / L, 10);
    expect(hit && ship.body.getBlock(hit.x, hit.y, hit.z)).toBe(Block.Sail);
    g.trim = 0; // 선체와 나란히: 정면에서는 천이 얇은 모서리뿐
    const hit2 = ship.raycast(o.x, o.y, o.z, d.x / L, d.y / L, d.z / L, 10);
    expect(hit2 === null || ship.body.getBlock(hit2.x, hit2.y, hit2.z) !== Block.Sail).toBe(true);
  });
});

import { buildSloop } from '../src/shared/ships/shipBuilder';
import { CONFIG } from '../src/shared/core/config';

/** 평평한 바다 (y < 24 는 돌, 그 위 SEA_Y 까지 물) */
const flatOcean = (_cx: number, cy: number, _cz: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++)
    for (let i = 0; i < 256; i++) {
      const y = cy * 16 + ly;
      d[i + (ly << 8)] = y < 24 ? Block.Stone : y <= SEA_LEVEL - 1 ? Block.Water : 0;
    }
  return d;
};

describe('용골과 풍향계', () => {
  /** 바람 없이 배를 옆으로 3 m/s 밀어 놓고 0.3초 뒤 남은 옆 속도 */
  function sideCoast(withKeel: boolean) {
    const sim = new Sim(1234, { autoGenerate: true, generate: flatOcean });
    const ship = new Ship(sim.nextShipId++);
    buildSloop(ship);
    if (withKeel) for (let z = 2; z <= 9; z++) ship.body.setBlock(3, -1, z, Block.Keel);
    ship.placeAt(-3, SEA_LEVEL - 2.1, -5);
    sim.ships.push(ship);
    for (let i = 0; i < 240; i++) sim.tick(TICK_DT, [emptyInput()]);
    const f = ship.forward({ x: 0, y: 0, z: 0 });
    const rx = -f.z, rz = f.x; // 옆(우현) 방향
    ship.vx = rx * 3;
    ship.vz = rz * 3;
    ship.wake(); // 안정되어 잠들었을 수 있다
    for (let i = 0; i < 20; i++) sim.tick(TICK_DT, [emptyInput()]); // 0.33초 뒤: 아직 남아 있을 때 비교한다
    return { left: Math.abs(ship.vx * rx + ship.vz * rz), ship };
  }

  it('용골은 옆으로 밀리는 것을 줄인다', () => {
    const a = sideCoast(false), b = sideCoast(true);
    expect(b.ship.keels.length / 3).toBe(8);
    expect(b.left).toBeLessThan(a.left * 0.8);
  });

  it('용골 블록은 무게가 있어 평형추 역할도 한다 (질량중심이 내려간다)', () => {
    const sim = new Sim(1, { autoGenerate: true });
    const a = new Ship(sim.nextShipId++), b = new Ship(sim.nextShipId++);
    for (const s of [a, b]) buildSloop(s);
    for (let z = 2; z <= 9; z++) b.body.setBlock(3, -1, z, Block.Keel);
    a.prepare();
    b.prepare();
    expect(b.comY).toBeLessThan(a.comY);
  });

  it('돛대 꼭대기 풍향계는 배의 풍향계 목록에 잡힌다', () => {
    const s = new Ship(1);
    buildSloop(s);
    s.prepare();
    expect(s.vanes.length).toBe(3);
    expect(CONFIG.ship.keel.lat).toBeGreaterThan(CONFIG.ship.dragLat);
  });
});

describe('돛 구멍과 줄', () => {
  const sail = () => {
    const s = buildSailGroups(wall(0, 6, 5, 9, 4), [], nid)[0];
    s.set = 1;
    s.deck = 3;
    return s;
  };

  it('뚫린 구멍으로 쏜 레이는 천에 맞지 않고 지나간다', () => {
    const cells = wall(0, 6, 5, 9, 4).filter((_, i, a) => !(a[Math.floor(i / 3) * 3] === 3 && a[Math.floor(i / 3) * 3 + 1] === 7)); // (3,7) 칸을 뺀다
    const s = buildSailGroups(cells, [], nid)[0];
    s.set = 1;
    expect(s.cells.length / 3).toBe(34); // 구멍이 있어도 한 뭉치
    expect(rayPanel(s, 3.5, 7.5, 9, 0, 0, -1, 10)).toBeNull(); // 구멍 한가운데
    expect(rayPanel(s, 3.5, 6.5, 9, 0, 0, -1, 10)).not.toBeNull(); // 바로 아래 칸은 맞는다
  });

  it('줄은 갑판에 매여 있고 아래쪽을 조준하면 잡힌다. 위쪽 높은 곳은 잡히지 않는다', () => {
    const s = sail();
    const e = ropeEnds(s, 'halyard');
    expect(e.by).toBeCloseTo(s.deck + CLEAT_HEIGHT);
    expect(e.ty).toBeGreaterThan(9);
    const hit = rayRope(s, e.bx, e.by + 0.6, e.bz + 3, 0, 0, -1, 10); // 줄 앞 3 m 에서 바라본다
    expect(hit?.kind).toBe('halyard');
    expect(rayRope(s, e.bx, e.by + 5, e.bz + 3, 0, 0, -1, 10)).toBeNull(); // 활대 가까운 위쪽은 손이 닿지 않는다
  });

  it('두 줄은 서로 다른 자리에 있어 따로 조준된다', () => {
    const s = sail();
    const h = ropeEnds(s, 'halyard'), t = ropeEnds(s, 'sheet');
    expect(rayRope(s, t.bx, t.by + 0.6, t.bz + 3, 0, 0, -1, 10)?.kind).toBe('sheet');
    expect(rayRope(s, h.bx, h.by + 0.6, h.bz + 3, 0, 0, -1, 10)?.kind).toBe('halyard');
    expect(Math.abs(h.bx - t.bx)).toBeGreaterThan(0.8);
  });

  it('시트의 위 끝은 붐을 따라 움직이고, 할야드 위 끝은 회전축에 있다', () => {
    const s = sail();
    s.trim = Math.PI / 2;
    const a = ropeEnds(s, 'sheet');
    s.trim = 0;
    const b = ropeEnds(s, 'sheet');
    expect(Math.hypot(a.tx - b.tx, a.tz - b.tz)).toBeGreaterThan(3);
    expect(ropeEnds(s, 'halyard').tx).toBeCloseTo(s.px - MAST_FACE);
  });
});

import { CLEAT_HEIGHT, MAST_FACE, panelCenter, setPivot, trimRange, SQUARE_SWING } from '../src/shared/ships/sailRig';

describe('돛의 회전축(돛대)', () => {
  it('기본 배: 돛대(z=5)를 축으로 잡고, 천은 돛대 앞 한 칸에 걸린다', () => {
    const s = new Ship(1);
    buildSloop(s);
    s.prepare();
    const g = s.sailGroups[0];
    expect(g.px).toBeCloseTo(3.5);
    expect(g.pz).toBeCloseTo(5.5);
    expect(g.dn).toBeCloseTo(1); // 선수 쪽(법선 방향)으로 한 칸
    expect(g.du).toBeCloseTo(0);
  });

  it('돌 때 천이 돛대를 통과하지 않는다 (천 판과 돛대 축 사이 거리가 늘 한 칸)', () => {
    const s = new Ship(1);
    buildSloop(s);
    s.prepare();
    const g = s.sailGroups[0];
    const [lo, hi] = trimRange(g);
    for (let k = 0; k <= 8; k++) {
      const trim = lo + ((hi - lo) * k) / 8;
      const c = panelCenter(g, trim);
      // 천 판의 법선 (cosθ, -sinθ) 방향으로 잰, 돛대 축에서 판까지의 거리
      const d = (c.x - g.px) * Math.cos(trim) + (c.z - g.pz) * -Math.sin(trim);
      expect(d).toBeCloseTo(1);
      expect(d).toBeGreaterThan(0.75); // 돛대 단면(한 칸)의 반 대각선(0.71)보다 멀다
    }
  });

  it('사각돛은 기본(직각)에서 좌우로 조금만 돈다', () => {
    const s = new Ship(1);
    buildSloop(s);
    s.prepare();
    const g = s.sailGroups[0];
    const [lo, hi] = trimRange(g);
    expect(g.trim).toBeCloseTo(Math.PI / 2); // 기본 = 돛대와 직각
    expect(hi - Math.PI / 2).toBeCloseTo(SQUARE_SWING);
    expect(Math.PI / 2 - lo).toBeCloseTo(SQUARE_SWING);
  });

  it('앞뒤 방향 돛은 돛대에서 뒤로 뻗고, 중심선에서 좌우 90° 까지 돈다', () => {
    const s = new Ship(2);
    for (let z = 0; z < 10; z++) s.body.setBlock(3, 0, z, Block.Planks);
    for (let y = 1; y <= 7; y++) s.body.setBlock(3, y, 2, Block.Log);
    for (let y = 3; y <= 6; y++) for (let z = 3; z <= 7; z++) s.body.setBlock(3, y, z, Block.Sail); // 돛대 뒤쪽으로 늘어선 돛
    s.prepare();
    const g = s.sailGroups[0];
    expect(g.axis).toBe(1);
    expect(g.trim).toBeCloseTo(0);
    expect(g.pz).toBeCloseTo(2.5); // 가장 앞쪽 돛대
    expect(g.du).toBeCloseTo(3); // 천 중심은 돛대에서 뒤로 3 m
    expect(trimRange(g)).toEqual([-Math.PI / 2, Math.PI / 2]);
    const rest = panelCenter(g, 0);
    expect(rest.z).toBeCloseTo(5.5); // 쉼 자세에서는 원래 자리 그대로
    const out = panelCenter(g, Math.PI / 2);
    expect(out.x).toBeCloseTo(g.px + 3); // 90° 돌리면 돛대 옆으로 뻗는다
    expect(out.z).toBeCloseTo(g.pz);
  });

  it('setPivot 은 쉼 자세의 천 중심을 바꾸지 않는다', () => {
    const g = buildSailGroups(wall(0, 6, 5, 9, 4), [], nid)[0];
    setPivot(g, 3.5, 5.5);
    const c = panelCenter(g, g.trim);
    expect(c.x).toBeCloseTo(g.cx);
    expect(c.z).toBeCloseTo(g.cz);
  });
});
