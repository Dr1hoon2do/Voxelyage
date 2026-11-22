import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { SEA_LEVEL, SEA_Y, TICK_DT } from '../src/shared/core/constants';
import { emptyInput } from '../src/shared/player';
import { Ship } from '../src/shared/ships/ship';
import { buildSloop } from '../src/shared/ships/shipBuilder';
import { SAVE_VERSION } from '../src/shared/saveFormat';
import { Sim } from '../src/shared/sim';

/** 평평한 바다: y < 24 는 돌, 24..SEA_Y 는 물 (깊이 16 m) */
function ocean() {
  return (_cx: number, cy: number, _cz: number): Uint8Array => {
    const d = new Uint8Array(4096);
    for (let ly = 0; ly < 16; ly++)
      for (let lz = 0; lz < 16; lz++)
        for (let lx = 0; lx < 16; lx++) {
          const y = cy * 16 + ly;
          d[lx + (lz << 4) + (ly << 8)] = y < 24 ? Block.Stone : y <= SEA_Y ? Block.Water : 0;
        }
    return d;
  };
}

function setup() {
  const sim = new Sim(1, { autoGenerate: true, generate: ocean() });
  const ship = new Ship(sim.nextShipId++);
  buildSloop(ship);
  ship.placeAt(-3, SEA_LEVEL - 2.1, -5);
  sim.ships.push(ship);
  sim.windAngleOverride = -Math.PI / 2; // 선수 쪽으로 부는 뒷바람
  return { sim, ship };
}
const run = (sim: Sim, secs: number) => {
  for (let i = 0; i < Math.round(secs / TICK_DT); i++) sim.tick(TICK_DT, [emptyInput()]);
};

describe('닻', () => {
  it('닻을 내리면 바닥까지 가라앉아 가만히 있는다', () => {
    const { sim, ship } = setup();
    run(sim, 2);
    const a = sim.dropAnchor(ship, 5, 3, 9, 22);
    run(sim, 8);
    expect(a.y).toBeLessThan(26); // 바닥(y=24) 근처까지 내려갔다
    expect(a.y).toBeGreaterThan(24);
    const body = sim.physics.anchors.bodyOf(a.id)!;
    expect(Math.hypot(a.vx, a.vy, a.vz)).toBeLessThan(0.5);
    expect(body).toBeDefined();
  });

  it('돛을 펴도 닻을 내린 배는 로프 길이 안에 묶여 있다', () => {
    const free = setup();
    free.ship.sailSet = 1; free.ship.sailTrim = 1.4;
    run(free.sim, 2);
    const p0 = { x: free.ship.x, z: free.ship.z };
    run(free.sim, 20);
    const driftFree = Math.hypot(free.ship.x - p0.x, free.ship.z - p0.z);
    expect(driftFree).toBeGreaterThan(30); // 닻 없이는 멀리 나아간다

    const { sim, ship } = setup();
    run(sim, 2);
    const q0 = { x: ship.x, z: ship.z };
    sim.dropAnchor(ship, 5, 3, 9, 22);
    run(sim, 5);
    ship.sailSet = 1; ship.sailTrim = 1.4;
    run(sim, 20);
    const drift = Math.hypot(ship.x - q0.x, ship.z - q0.z);
    expect(drift).toBeLessThan(driftFree * 0.5);
    expect(drift).toBeLessThan(30);
  });

  it('닻을 올리면 다시 자유롭게 움직인다', () => {
    const { sim, ship } = setup();
    run(sim, 2);
    sim.dropAnchor(ship, 5, 3, 9, 22);
    run(sim, 5);
    ship.sailSet = 1; ship.sailTrim = 1.4;
    run(sim, 10);
    const held = ship.speed;
    expect(sim.raiseAnchor(ship.id)).toBe(true);
    run(sim, 10);
    expect(sim.anchors.length).toBe(0);
    expect(ship.speed).toBeGreaterThan(held + 1);
  });

  it('저장하고 불러와도 닻이 이어진다', () => {
    const { sim, ship } = setup();
    run(sim, 2);
    const a = sim.dropAnchor(ship, 5, 3, 9, 22);
    run(sim, 5);
    const snap = JSON.parse(JSON.stringify(sim.snapshot()));
    expect(snap.v).toBe(SAVE_VERSION);
    const back = Sim.restore(snap, { autoGenerate: true });
    expect(back.anchors.length).toBe(1);
    expect(back.anchors[0].ship).toBe(a.ship);
    expect(back.anchors[0].length).toBe(22);
  });

  it('구조물이 사라지면 닻도 없어진다', () => {
    const { sim, ship } = setup();
    sim.dropAnchor(ship, 5, 3, 9);
    run(sim, 1);
    sim.ships = [];
    run(sim, 1);
    expect(sim.anchors.length).toBe(0);
    expect(sim.physics.anchors.count).toBe(0);
  });
});

import { Ship as ShipCls } from '../src/shared/ships/ship';

describe('닻 블록 조작', () => {
  function sloopSim() {
    const { sim, ship } = setup();
    run(sim, 2);
    return { sim, ship };
  }
  const aimAt = (sim: Sim, ship: ShipCls, x: number, y: number, z: number) => {
    const c = ship.localToWorld(x + 0.5, y + 0.5, z + 0.5, { x: 0, y: 0, z: 0 });
    const o = { x: c.x, y: c.y + 2.5, z: c.z + 2.5 }; // 위·뒤에서 내려다본다
    const dl = Math.hypot(c.x - o.x, c.y - o.y, c.z - o.z);
    return sim.pick(o.x, o.y, o.z, (c.x - o.x) / dl, (c.y - o.y) / dl, (c.z - o.z) / dl, 8);
  };

  it('기본 배에는 뱃머리에 닻 블록이 있다', () => {
    const { ship } = sloopSim();
    expect(ship.body.getBlock(3, 3, 1)).toBe(Block.Anchor);
  });

  it('닻 블록을 쓰면 닻을 내리고, 다시 쓰면 줄을 감아 올려 거둔다', () => {
    const { sim, ship } = sloopSim();
    const p = sim.addPlayer(100, 80, 100);
    const t = aimAt(sim, ship, 3, 3, 1)!;
    expect(t.id).toBe(Block.Anchor);
    expect(sim.use(p, t)?.type).toBe('anchorDown');
    expect(sim.anchors.length).toBe(1);
    const a = sim.anchors[0];
    run(sim, 6);
    expect(a.y).toBeLessThan(30); // 바닥 쪽으로 내려갔다
    const len0 = a.length;
    expect(sim.use(p, aimAt(sim, ship, 3, 3, 1)!)?.type).toBe('anchorUp');
    run(sim, 2);
    expect(a.length).toBeLessThan(len0 - 2); // 줄이 감긴다
    run(sim, 30);
    expect(sim.anchors.length).toBe(0); // 거두었다
  });

  it('감아 올리는 중에 다시 쓰면 멈추고, 힌트가 상태를 알려 준다', () => {
    const { sim, ship } = sloopSim();
    const p = sim.addPlayer(100, 80, 100);
    sim.use(p, aimAt(sim, ship, 3, 3, 1)!);
    run(sim, 4);
    expect(sim.useHint(p, aimAt(sim, ship, 3, 3, 1)!)).toContain('감아 올리기');
    sim.use(p, aimAt(sim, ship, 3, 3, 1)!);
    expect(sim.useHint(p, aimAt(sim, ship, 3, 3, 1)!)).toContain('멈추기');
    const len = sim.anchors[0].length;
    expect(sim.use(p, aimAt(sim, ship, 3, 3, 1)!)?.type).toBe('anchorStop');
    run(sim, 2);
    expect(sim.anchors[0].length).toBe(len); // 멈췄다
  });
});

describe('노', () => {
  function rowSim() {
    const { sim, ship } = setup();
    sim.windAngleOverride = null;
    ship.sailSet = 0;
    run(sim, 3);
    return { sim, ship };
  }

  it('기본 배에는 노가 네 개 달려 있다', () => {
    const { ship } = rowSim();
    expect(ship.oars.length / 3).toBe(4);
    expect(ship.oarSide(0)).toBe(-1);
    expect(ship.oarSide(6)).toBe(1);
  });

  it('양쪽에서 저으면 앞으로 나아가고, 한쪽만 저으면 그쪽으로 돈다', () => {
    const both = rowSim();
    for (let i = 0; i < 4; i++) both.ship.oarCmd[i] = 1;
    run(both.sim, 10);
    expect(both.ship.forwardSpeed).toBeGreaterThan(0.4);

    const one = rowSim();
    const h0 = Math.atan2(one.ship.R[2], one.ship.R[8]);
    for (let i = 0; i < 4; i++) if (one.ship.oarSide(one.ship.oars[i * 3]) < 0) one.ship.oarCmd[i] = 1; // 좌현 노만
    run(one.sim, 8);
    const dh = Math.atan2(Math.sin(Math.atan2(one.ship.R[2], one.ship.R[8]) - h0), Math.cos(Math.atan2(one.ship.R[2], one.ship.R[8]) - h0));
    expect(Math.abs(dh)).toBeGreaterThan(0.1);
    // 좌현 노만 저으면 선수는 우현(heading 감소 쪽)으로 돈다
    expect(dh).toBeLessThan(0);
  });

  it('거꾸로 저으면 뒤로 간다', () => {
    const { sim, ship } = rowSim();
    for (let i = 0; i < 4; i++) ship.oarCmd[i] = -1;
    run(sim, 10);
    expect(ship.forwardSpeed).toBeLessThan(-0.3);
  });

  it('노를 잡으면 W 로 젓고, 놓으면 멈춘다', () => {
    const { sim, ship } = rowSim();
    const p = sim.addPlayer();
    const w = ship.localToWorld(5.5, 3.2, 4.5, { x: 0, y: 0, z: 0 });
    p.x = w.x; p.y = w.y; p.z = w.z;
    run(sim, 2);
    const c = ship.localToWorld(6.5, 3.5, 4.5, { x: 0, y: 0, z: 0 }); // 우현 노 칸 (x=6)
    const eye = { x: p.x, y: p.y + 1.62, z: p.z };
    const dl = Math.hypot(c.x - eye.x, c.y - eye.y, c.z - eye.z);
    const t = sim.pick(eye.x, eye.y, eye.z, (c.x - eye.x) / dl, (c.y - eye.y) / dl, (c.z - eye.z) / dl, 5)!;
    expect(t.id).toBe(Block.Oar);
    expect(sim.use(p, t)?.type).toBe('oared');
    expect(p.oar).toBe(ship.id);
    const idx = ship.oarIndexAt(6, 3, 4);
    expect(idx).toBeGreaterThanOrEqual(0);
    sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: 1 }]);
    expect(ship.oarCmd[idx]).toBe(1);
    for (let i = 0; i < 6; i++) sim.tick(TICK_DT, [{ ...emptyInput(), dismount: true }]); // run() 은 입력을 받지 않으니 직접 틱
    expect(p.oar).toBe(0);
    expect(ship.oarCmd[idx]).toBe(0);
  });
});
