import { describe, expect, it, vi } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Item } from '../src/shared/gameplay/items';
import { Block } from '../src/shared/world/blocks';
import { Fish } from '../src/shared/entity/fish';
import { LandAnimal } from '../src/shared/entity/landAnimal';
import { FishingBobber } from '../src/shared/entity/fishingBobber';
import { Ship } from '../src/shared/ships/ship';
import { Npc } from '../src/shared/npc/npc';
import { Monster } from '../src/shared/entity/monster';
import { emptyInput } from '../src/shared/player';
import { GameHost } from '../src/shared/net/host';
import { GameGuest, JoinFailed } from '../src/shared/net/guest';
import { NET_TIMEOUT_MS } from '../src/shared/net/messages';
import { loopbackPair } from '../src/shared/net/link';
import { decode, encode } from '../src/shared/net/codec';

const BUILD = 'test';
const KDF = 1000;
const later = () => new Promise<void>((r) => setTimeout(r, 0));

function room(rules = { maxPlayers: 4, pvp: false }) {
  const sim = new Sim(1337, { autoGenerate: true, genVersion: 3 });
  const host = new GameHost(sim, { build: BUILD, rules, sendEvery: 1 });
  return { sim, host };
}

async function join(host: GameHost, nick: string, password = 'pw', build = BUILD): Promise<GameGuest> {
  const [a, b] = loopbackPair();
  host.accept(b);
  return GameGuest.join(a, { nick, password, build, kdfIterations: KDF });
}

async function pump(host: GameHost, ticks = 1): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    host.step();
    await later();
  }
}

describe('멀티플레이: 코덱', () => {
  it('타입 배열과 중첩 값이 그대로 오간다', () => {
    const msg = { a: new Uint8Array([1, 2, 255]), b: [new Float32Array([1.5, -2])], c: { d: 'x' } };
    const back = decode<typeof msg>(encode(msg));
    expect([...back.a]).toEqual([1, 2, 255]);
    expect([...back.b[0]]).toEqual([1.5, -2]);
    expect(back.c.d).toBe('x');
  });
});

describe('멀티플레이: 접속과 계정', () => {
  it('새 닉네임은 계정과 플레이어가 생기고, 같은 비밀번호로 다시 접속하면 같은 플레이어다', async () => {
    const { sim, host } = room();
    const g1 = await join(host, '철수');
    expect(g1.me).toBeDefined();
    expect(sim.players).toHaveLength(1);
    const id = g1.playerId;
    g1.leave();
    await later();
    const g2 = await join(host, '철수');
    expect(g2.playerId).toBe(id);
    expect(sim.players).toHaveLength(1);
  });

  it('비밀번호가 틀리면 막히고, 원문 비밀번호는 저장되지 않는다', async () => {
    const { host } = room();
    (await join(host, '영희', 'secret')).leave();
    await later();
    await expect(join(host, '영희', 'wrong')).rejects.toMatchObject({ reason: 'password' });
    const acct = host.accountList()[0];
    expect(JSON.stringify(acct)).not.toContain('secret');
    expect(acct.verifier).toMatch(/^[0-9a-f]{64}$/);
  });

  it('빌드가 다르면 막고, 이미 접속 중인 닉네임과 정원 초과도 막는다', async () => {
    const { host } = room({ maxPlayers: 2, pvp: false });
    await expect(join(host, 'a', 'pw', 'other')).rejects.toMatchObject({ reason: 'version' });
    await join(host, 'a');
    await expect(join(host, 'a')).rejects.toMatchObject({ reason: 'online' });
    await join(host, 'b');
    await expect(join(host, 'c')).rejects.toMatchObject({ reason: 'full' });
    await expect(join(host, '나쁜!닉')).rejects.toBeInstanceOf(JoinFailed);
  });

  it('계정 목록을 저장했다가 새 호스트에 넘기면 같은 비밀번호로 이어진다', async () => {
    const { sim, host } = room();
    const g = await join(host, '민수', 'pw1');
    const id = g.playerId;
    const host2 = new GameHost(sim, { build: BUILD, accounts: host.accountList(), sendEvery: 1 });
    const g2 = await join(host2, '민수', 'pw1');
    expect(g2.playerId).toBe(id);
    g2.leave();
    await later();
    await expect(join(host2, '민수', 'bad')).rejects.toMatchObject({ reason: 'password' });
  });
});

describe('멀티플레이: 상태 동기화', () => {
  it('접속자의 입력이 호스트 플레이어를 움직이고, 그 위치가 접속자에게 돌아온다', async () => {
    const { sim, host } = room();
    const g = await join(host, '철수');
    await pump(host, 5); // 땅에 선다
    const z0 = g.me.z;
    for (let i = 0; i < 40; i++) {
      g.sendInput({ ...emptyInput(), moveZ: 1 }, 0, 0);
      await pump(host);
    }
    await pump(host, 2);
    const hostP = sim.players.find((p) => p.id === g.playerId)!;
    expect(Math.abs(hostP.z - z0)).toBeGreaterThan(0.5);
    // 접속자는 자기 이동을 먼저 계산하므로 호스트보다 앞서 있되, 호스트 결과와 크게 어긋나지 않는다
    expect(g.predicting).toBe(true);
    expect(Math.abs(g.me.z - hostP.z)).toBeLessThan(1.5);
  });

  it('예측: 입력을 보내자마자 접속자 화면이 먼저 움직이고, 호스트와 오래 어긋나지 않는다', async () => {
    const { sim, host } = room();
    const g = await join(host, '철수');
    await pump(host, 30); // 땅에 선다
    const z0 = g.me.z;
    g.sendInput({ ...emptyInput(), moveZ: 1 }, 0, 0);
    expect(g.me.z).not.toBe(z0); // 호스트를 거치지 않고 이미 움직였다
    for (let i = 0; i < 90; i++) {
      g.sendInput({ ...emptyInput(), moveZ: 1 }, 0, 0);
      await pump(host);
    }
    for (let i = 0; i < 30; i++) {
      g.sendInput(emptyInput(), 0, 0);
      await pump(host);
    }
    await pump(host, 5);
    const hostP = sim.players.find((p) => p.id === g.playerId)!;
    expect(Math.abs(g.me.z - hostP.z)).toBeLessThan(0.3);
    expect(Math.abs(g.me.x - hostP.x)).toBeLessThan(0.3);
  });

  it('두 접속자가 서로를 본다', async () => {
    const { host } = room();
    const a = await join(host, 'a');
    const b = await join(host, 'b');
    await pump(host, 3);
    expect(a.sim.players.map((p) => p.id).sort()).toEqual([a.playerId, b.playerId].sort());
    expect(b.sim.players).toHaveLength(2);
  });

  it('호스트 월드의 블록 변경이 접속자 월드에 전해진다', async () => {
    const { sim, host } = room();
    const g = await join(host, 'a');
    const p = sim.players[0];
    const x = Math.floor(p.x) + 3, z = Math.floor(p.z), y = Math.floor(p.y) + 5;
    sim.world.ensureChunk(x >> 4, y >> 4, z >> 4);
    g.sim.world.ensureChunk(x >> 4, y >> 4, z >> 4);
    sim.world.setBlock(x, y, z, Block.Planks);
    await pump(host, 2);
    expect(g.sim.world.getBlock(x, y, z)).toBe(Block.Planks);
  });

  it('새로 접속한 사람은 이미 바뀐 지형을 받는다', async () => {
    const { sim, host } = room();
    const g0 = await join(host, 'a');
    const p = sim.players[0];
    const x = Math.floor(p.x) + 3, z = Math.floor(p.z), y = Math.floor(p.y) + 6;
    sim.world.ensureChunk(x >> 4, y >> 4, z >> 4);
    sim.world.setBlock(x, y, z, Block.Stone);
    await pump(host, 2);
    const g1 = await join(host, 'b');
    g1.sim.world.ensureChunk(x >> 4, y >> 4, z >> 4);
    expect(g1.sim.world.getBlock(x, y, z)).toBe(Block.Stone);
    void g0;
  });

  it('명령은 호스트가 실행하고 결과와 내 인벤토리 변화가 돌아온다', async () => {
    const { sim, host } = room();
    const g = await join(host, 'a');
    await pump(host, 2);
    const r = g.command({ type: 'select', index: 3 });
    await later();
    await pump(host, 2);
    expect((await r).ok).toBe(true);
    expect(sim.inventoryOf(sim.players[0]).sel).toBe(3);
    expect(g.sim.inventoryOf(g.me).sel).toBe(3);
  });

  it('소식(토스트)은 해당 접속자에게만 간다', async () => {
    const { sim, host } = room();
    const a = await join(host, 'a');
    const b = await join(host, 'b');
    const got: string[] = [];
    a.onNotes = (n) => got.push(...n.map((x) => `a:${x.text}`));
    b.onNotes = (n) => got.push(...n.map((x) => `b:${x.text}`));
    sim.events.push(a.playerId, '내 것');
    sim.events.push(0, '모두');
    await pump(host, 2);
    expect(got.sort()).toEqual(['a:내 것', 'a:모두', 'b:모두']);
  });
});

describe('멀티플레이: 접속자의 행동', () => {
  const idle = { moveX: 0, moveZ: 0, jump: false, down: false, sprint: false, toggleFly: false, dismount: false };

  async function creativeRoom() {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 3, creative: true });
    const host = new GameHost(sim, { build: BUILD, sendEvery: 1 });
    const g = await join(host, '철수');
    await pump(host, 3);
    return { sim, host, g };
  }

  it('접속자가 보낸 채굴(swing)이 호스트 월드를 바꾸고 접속자 월드에 돌아온다', async () => {
    const { sim, host, g } = await creativeRoom();
    const p = sim.players[0];
    const bx = Math.floor(p.x), by = Math.floor(p.y) - 1, bz = Math.floor(p.z);
    const id = sim.world.getBlock(bx, by, bz);
    expect(id).not.toBe(Block.Air);
    sim.world.ensureChunk(bx >> 4, by >> 4, bz >> 4);
    g.sim.world.ensureChunk(bx >> 4, by >> 4, bz >> 4);
    const r = g.command({ type: 'swing', target: { kind: 'world', id, x: bx, y: by, z: bz, nx: 0, ny: 1, nz: 0, dist: 1 } });
    await later();
    await pump(host, 3);
    expect((await r).ok).toBe(true);
    expect(sim.world.getBlock(bx, by, bz)).toBe(Block.Air);
    expect(g.sim.world.getBlock(bx, by, bz)).toBe(Block.Air);
  });

  it('너무 먼 곳을 겨눈 명령은 호스트가 거절한다', async () => {
    const { sim, host, g } = await creativeRoom();
    const p = sim.players[0];
    const x = Math.floor(p.x) + 40, y = Math.floor(p.y) - 1, z = Math.floor(p.z);
    sim.world.ensureChunk(x >> 4, y >> 4, z >> 4);
    const r = g.command({ type: 'swing', target: { kind: 'world', id: Block.Stone, x, y, z, nx: 0, ny: 1, nz: 0, dist: 1 } });
    await later();
    await pump(host, 2);
    expect(await r).toMatchObject({ ok: false, text: '너무 멀다' });
  });

  it('호스트의 순간 효과와 내용물 있는 블록의 상태가 접속자에게 전해진다', async () => {
    const { sim, host, g } = await creativeRoom();
    g.sim.effects.drain();
    sim.effects.push('explosion', 1, 2, 3, 4);
    sim.world.setState(5, 60, 5, { slots: { cargo: { 3: 7 } } } as never);
    await pump(host, 2);
    expect(g.sim.effects.drain().some((f) => f.kind === 'explosion' && f.size === 4)).toBe(true);
    expect(g.sim.world.stateAt(5, 60, 5)).toBeDefined();
    sim.world.states.delete('5,60,5');
    await pump(host, 2);
    expect(g.sim.world.stateAt(5, 60, 5)).toBeUndefined();
    void idle;
  });

  it('PvP 방의 접속자끼리는 서로 공격할 수 있다', async () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 3, room: { maxPlayers: 4, pvp: true } });
    const host = new GameHost(sim, { build: BUILD, rules: sim.room, sendEvery: 1 });
    const a = await join(host, 'a');
    const b = await join(host, 'b');
    await pump(host, 3);
    const pa = sim.players.find((p) => p.id === a.playerId)!, pb = sim.players.find((p) => p.id === b.playerId)!;
    pb.x = pa.x; pb.z = pa.z - 1.5; pb.y = pa.y;
    a.sendInput(idle, 0, 0);
    await pump(host, 2);
    const hp = pb.health;
    const r = a.command({ type: 'attack', dir: [0, 0, -1] });
    await later();
    await pump(host, 2);
    expect((await r).ok).toBe(true);
    expect(pb.health).toBeLessThan(hp);
  });

  it('접속자가 알려 온 적중은 호스트가 거리만 보고 받아들인다 (너무 멀면 거절)', async () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 3, room: { maxPlayers: 4, pvp: true } });
    const host = new GameHost(sim, { build: BUILD, rules: sim.room, sendEvery: 1 });
    const a = await join(host, 'a');
    const b = await join(host, 'b');
    await pump(host, 3);
    const pa = sim.players.find((p) => p.id === a.playerId)!, pb = sim.players.find((p) => p.id === b.playerId)!;
    // b 는 a 가 바라보는 방향에서 벗어나 있지만(예측 위치 차이), a 화면에서는 맞았다고 본 상황
    pb.x = pa.x + 2.6; pb.z = pa.z; pb.y = pa.y;
    a.sendInput(idle, 0, 0);
    await pump(host, 2);
    const hp = pb.health;
    const r = a.command({ type: 'attack', dir: [0, 0, -1], hit: { kind: 'player', id: b.playerId } });
    await later();
    await pump(host, 2);
    expect((await r).ok).toBe(true);
    expect(pb.health).toBeLessThan(hp);
    // 한참 먼 대상을 맞혔다고 우기면 맞지 않는다
    pb.x = pa.x + 40;
    const hp2 = pb.health;
    pa.swingCd = 0;
    a.command({ type: 'attack', dir: [0, 0, -1], hit: { kind: 'player', id: b.playerId } });
    await later();
    await pump(host, 2);
    expect(pb.health).toBeGreaterThanOrEqual(hp2); // 피해 없음 (체력 회복만)
  });
});

describe('멀티플레이: 저장과 재접속', () => {
  it('나간 사람의 캐릭터는 세계에서 빠지고, 저장했다가 다시 열어도 같은 닉네임으로 이어진다', async () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 3, room: { maxPlayers: 3, pvp: true } });
    const me = sim.startNewGame();
    const host = new GameHost(sim, { build: BUILD, rules: sim.room, sendEvery: 1 });
    host.bindLocal('방장', me.id);
    const g = await join(host, '철수');
    const id = g.playerId;
    sim.inventoryOf(sim.players.find((p) => p.id === id)!).add(Item.Stone, 2);
    const at = { ...sim.players.find((p) => p.id === id)! };
    g.leave();
    await later();
    expect(sim.players.map((p) => p.id)).toEqual([me.id]); // 세계에서는 빠졌다 (맞지도 않는다)
    // 저장하고 새 세계로 불러온다
    const snap = JSON.parse(JSON.stringify(host.saveSnapshot()));
    expect(snap.accounts.map((a: { nick: string }) => a.nick)).toEqual(['철수']); // 방장의 계정은 저장하지 않는다
    expect(snap.hostPlayer).toBe(me.id);
    const sim2 = Sim.restore(snap, { autoGenerate: true });
    expect(sim2.room).toEqual({ maxPlayers: 3, pvp: true });
    const host2 = new GameHost(sim2, { build: BUILD, rules: sim2.room, accounts: sim2.savedAccounts, sendEvery: 1 });
    host2.adoptSaved(me.id);
    host2.bindLocal('방장', me.id);
    expect(sim2.players.map((p) => p.id)).toEqual([me.id]);
    const g2 = await join(host2, '철수');
    expect(g2.playerId).toBe(id);
    expect(g2.me.x).toBeCloseTo(at.x, 5);
    expect(sim2.inventoryOf(g2.me).count(Item.Stone)).toBe(2);
    // 새 사람은 나간 사람의 id 를 다시 받지 않는다
    const g3 = await join(host2, '영희');
    expect(new Set([me.id, id, g3.playerId]).size).toBe(3);
  });

  it('방장의 닉네임으로는 다른 사람이 접속할 수 없다', async () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 3 });
    const me = sim.startNewGame();
    const host = new GameHost(sim, { build: BUILD, sendEvery: 1 });
    host.bindLocal('방장', me.id);
    await expect(join(host, '방장', 'anything')).rejects.toMatchObject({ reason: 'password' });
  });
});

describe('멀티플레이: 서버 소개와 저장된 계정', () => {
  it('접속하자마자 호스트가 세계 id 와 이름을 알려 준다', async () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 3 });
    const host = new GameHost(sim, { build: BUILD, worldId: 'w-abc', worldName: '우리 세계', sendEvery: 1 });
    const [a, b] = loopbackPair();
    host.accept(b);
    const room = await GameGuest.open(a);
    expect(room.info).toMatchObject({ world: 'w-abc', name: '우리 세계' });
    const g = await room.join({ nick: '철수', password: 'pw', build: BUILD, kdfIterations: KDF });
    expect(g.verifier).toMatch(/^[0-9a-f]{64}$/);
  });

  it('저장해 둔 검증값으로는 비밀번호 없이 다시 들어가고, 틀린 검증값은 막힌다', async () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 3 });
    const host = new GameHost(sim, { build: BUILD, worldId: 'w1', worldName: 'x', sendEvery: 1 });
    const open = async () => {
      const [a, b] = loopbackPair();
      host.accept(b);
      return GameGuest.open(a);
    };
    const first = await (await open()).join({ nick: '철수', password: 'pw', build: BUILD, kdfIterations: KDF });
    const saved = first.verifier;
    first.leave();
    await later();
    const again = await (await open()).join({ nick: '철수', verifier: saved, build: BUILD });
    expect(again.playerId).toBe(first.playerId);
    again.leave();
    await later();
    await expect((await open()).join({ nick: '철수', verifier: 'a'.repeat(64), build: BUILD })).rejects.toMatchObject({ reason: 'password' });
  });
});

describe('멀티플레이: 접속자 화면 보간', () => {
  it('호스트 상태가 와도 내 시선은 덮이지 않는다', async () => {
    const { host } = room();
    const g = await join(host, '철수');
    g.me.yaw = 1.25;
    g.me.pitch = -0.4;
    await pump(host, 3);
    expect(g.me.yaw).toBe(1.25);
    expect(g.me.pitch).toBe(-0.4);
  });

  it('present 는 지난 두 상태 사이를 시간에 맞춰 보간하고, 크게 벌어지면 바로 맞춘다', async () => {
    const { host } = room();
    const g = await join(host, '철수');
    await pump(host, 2); // 오가는 중인 상태가 끝난 뒤에 시작한다
    const poses = (g as unknown as { poses: { t: number; players: Map<number, [number, number, number]>; ships: Map<number, unknown>; ents: Map<number, unknown> }[] }).poses;
    poses.length = 0;
    const id = g.playerId;
    const at = (t: number, x: number) => poses.push({ t, players: new Map([[id, [x, 0, 0]]]), ships: new Map(), ents: new Map() });
    at(1000, 0);
    at(1100, 4);
    g.present(1000 + 90 + 50);; // 두 상태의 한가운데
    expect(g.me.x).toBeCloseTo(2, 5);
    g.present(1000 + 90 + 500); // 최신 상태보다 뒤: 최신 값에 머문다
    expect(g.me.x).toBeCloseTo(4, 5);
    poses.length = 0;
    at(2000, 0);
    at(2100, 50); // 순간이동
    g.present(2000 + 90 + 50);
    expect(g.me.x).toBe(50);
  });
});

describe('멀티플레이: 가까운 것만, 바뀐 것만 보내기', () => {
  it('가까운 엔티티만 받고, 멀어지면 지워진다', async () => {
    const { sim, host } = room();
    const g = await join(host, '철수');
    await pump(host, 3);
    const me = sim.players.find((p) => p.id === g.playerId)!;
    const near = sim.entities.spawn(new Npc(sim.entities.newId(), 'merchant', '상인', me.x + 10, me.y, me.z, 0));
    const far = sim.entities.spawn(new Npc(sim.entities.newId(), 'merchant', '먼 상인', me.x + 900, me.y, me.z, 0));
    await pump(host, 3);
    const ids = () => g.sim.entities.list.map((e) => e.id);
    expect(ids()).toContain(near.id);
    expect(ids()).not.toContain(far.id);
    far.x = me.x + 20; // 가까워지면 나타난다
    await pump(host, 3);
    expect(ids()).toContain(far.id);
    near.removed = true; // 사라지면 지워진다
    sim.entities.list = sim.entities.list.filter((e) => e !== near);
    await pump(host, 3);
    expect(ids()).not.toContain(near.id);
  });

  it('몬스터는 종류와 둥지 표식 그대로 접속자에게 보인다', async () => {
    const { sim, host } = room();
    const g = await join(host, '철수');
    await pump(host, 3);
    const me = sim.players.find((p) => p.id === g.playerId)!;
    const boss = sim.monsters.spawnAt('slime_king', me.x + 8, me.y, me.z);
    boss.site = 'lair:1,2';
    await pump(host, 3);
    const copy = g.sim.entities.list.find((e) => e.id === boss.id) as Monster;
    expect(copy.def.id).toBe('slime_king');
    expect(copy.site).toBe('lair:1,2');
    expect(copy.maxHealth).toBe(boss.maxHealth);
  });

  it('달라지지 않은 엔티티는 다시 보내지 않는다', async () => {
    const { sim, host } = room();
    const g = await join(host, '철수');
    await pump(host, 3);
    const me = sim.players.find((p) => p.id === g.playerId)!;
    const e = sim.entities.spawn(new Npc(sim.entities.newId(), 'merchant', '상인', me.x + 10, me.y, me.z, 0));
    e.update = () => undefined; // 가만히 있는 상태로 둔다
    const sent: number[] = [];
    const orig = g['applyState' as keyof GameGuest] as unknown as (m: { entities: unknown[] }) => void;
    (g as unknown as { applyState: (m: { entities: unknown[] }) => void }).applyState = function (m) {
      sent.push(m.entities.length);
      return orig.call(g, m);
    };
    await pump(host, 6);
    expect(sent.length).toBeGreaterThan(3);
    expect(sent[0]).toBe(1); // 처음 한 번
    expect(sent.slice(1).every((n) => n === 0)).toBe(true);
  });
});

describe('멀티플레이: 저장하지 않는 엔티티도 접속자에게 보인다', () => {
  it('물고기, 동물, 낚시찌가 종류와 값 그대로 전해진다', async () => {
    const { sim, host } = room();
    const g = await join(host, '철수');
    await pump(host, 3);
    const me = sim.players.find((p) => p.id === g.playerId)!;
    const fish = sim.entities.spawn(new Fish(sim.entities.newId(), me.x + 5, me.y, me.z, 3, sim.seed));
    const cow = sim.entities.spawn(new LandAnimal(sim.entities.newId(), me.x + 6, me.y, me.z, 'cow', sim.seed));
    const bob = sim.entities.spawn(new FishingBobber(sim.entities.newId(), g.playerId, me.x + 2, me.y, me.z, 0, 0, 0, 5));
    bob.state = 'bite';
    bob.update = () => undefined; // 가만히 둔다 (뭍에서는 곧 사라진다)
    await pump(host, 3);
    const find = (id: number) => g.sim.entities.list.find((e) => e.id === id);
    const f = find(fish.id) as Fish | undefined;
    expect(f?.type).toBe('fish');
    expect(f?.size).toBeCloseTo(fish.size, 6);
    expect((find(cow.id) as LandAnimal | undefined)?.species).toBe('cow');
    expect((find(bob.id) as FishingBobber | undefined)?.state).toBe('bite');
    expect(g.sim.fishing.castOf(g.me)?.id).toBe(bob.id); // 자기 찌를 찾을 수 있다
  });
});

describe('멀티플레이: 선원 지침, 대포 장전, 날씨 고정', () => {
  it('접속자에게 선원 지침과 장전된 대포와 날씨 고정이 전해진다', async () => {
    const { sim, host } = room();
    const g = await join(host, '철수');
    await pump(host, 3);
    const me = sim.players.find((p) => p.id === g.playerId)!;
    const ship = new Ship(sim.nextShipId++);
    ship.body.setBlock(0, 0, 0, Block.Planks);
    ship.refresh();
    ship.placeAt(me.x + 5, me.y, me.z);
    sim.ships.push(ship);
    sim.crew.ordersOf(ship.id).sails = 'full';
    sim.combat.loadCannon(ship.id, 1, 2, 3);
    sim.weatherOverride = 'storm';
    await pump(host, 4);
    expect(g.sim.crew.ordersOf(ship.id).sails).toBe('full');
    expect(g.sim.combat.loadedCannons()).toContain(`${ship.id}:1,2,3`);
    expect(g.sim.weatherOverride).toBe('storm');
  });
});

describe('멀티플레이: 배 위에서 걷기', () => {
  it('움직이는 배 위에서도 접속자 화면이 먼저 움직이고, 배 기준으로 호스트와 어긋나지 않는다', async () => {
    const gen = () => (_cx: number, cy: number): Uint8Array => {
      const d = new Uint8Array(4096);
      for (let ly = 0; ly < 16; ly++)
        for (let lz = 0; lz < 16; lz++)
          for (let lx = 0; lx < 16; lx++) {
            const y = cy * 16 + ly;
            d[lx + (lz << 4) + (ly << 8)] = y < 20 ? Block.Stone : y < 40 ? Block.Water : 0;
          }
      return d;
    };
    const sim = new Sim(1, { autoGenerate: true, generate: gen() });
    const host = new GameHost(sim, { build: BUILD, rules: { maxPlayers: 4, pvp: false }, sendEvery: 2 });
    const g = await join(host, '철수');
    const me = sim.players.find((p) => p.id === g.playerId)!;
    const ship = new Ship(sim.nextShipId++);
    for (let x = 0; x < 9; x++) for (let z = 0; z < 9; z++) ship.body.setBlock(x, 0, z, Block.Planks);
    ship.refresh();
    ship.placeAt(me.x + 80, 39, me.z + 80);
    ship.vx = 2;
    ship.wy = 0.15;
    sim.ships.push(ship);
    const w = ship.localToWorld(4.5, 1.2, 4.5, { x: 0, y: 0, z: 0 });
    me.x = w.x; me.y = w.y; me.z = w.z; me.vx = me.vy = me.vz = 0;
    await pump(host, 40);
    expect(me.groundShip).toBe(ship.id);
    const gship = () => g.sim.ships.find((s) => s.id === ship.id)!;
    const local = (s: Ship, p: { x: number; y: number; z: number }) => s.worldToLocal(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
    let worst = 0;
    const l0 = local(gship(), g.me);
    for (let i = 0; i < 120; i++) {
      g.sendInput({ ...emptyInput(), moveZ: 1 }, 0, 0);
      g.present(performance.now());
      await pump(host);
      if (i === 5) expect(g.predicting).toBe(true);
      if (i > 20) {
        const a = local(gship(), g.me), b = local(ship, me);
        worst = Math.max(worst, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
    const l1 = local(gship(), g.me);
    expect(Math.hypot(l1.x - l0.x, l1.z - l0.z)).toBeGreaterThan(1); // 배 위를 걸어갔다
    expect(worst).toBeLessThan(0.4);
  });
});

describe('멀티플레이: 채팅', () => {
  it('접속자의 채팅은 호스트와 모든 접속자에게, 호스트의 채팅은 모든 접속자에게 닉네임과 함께 간다', async () => {
    const { host } = room();
    const a = await join(host, '철수');
    const b = await join(host, '영희');
    const got: string[] = [];
    const hostGot: string[] = [];
    a.onChat = (f, t) => got.push(`a:${f}:${t}`);
    b.onChat = (f, t) => got.push(`b:${f}:${t}`);
    host.onChat = (f, t) => hostGot.push(`${f}:${t}`);
    host.bindLocal('방장', 1);
    a.say('  안녕  ');
    await pump(host, 2);
    host.say(null, '어서 와');
    host.say(null, '   ');
    await pump(host, 2);
    expect(got).toEqual(expect.arrayContaining(['a:철수:안녕', 'b:철수:안녕', 'a:방장:어서 와', 'b:방장:어서 와']));
    expect(hostGot).toEqual(['철수:안녕', '방장:어서 와']);
  });
});

describe('멀티플레이: 연결 끊김 감시', () => {
  it('방장에게서 일정 시간 아무것도 안 오면 끊긴 것으로 본다', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    try {
      const { host } = room();
      const g = await join(host, '철수');
      let closed = 0;
      g.onClose = () => closed++;
      await vi.advanceTimersByTimeAsync(NET_TIMEOUT_MS - 2000);
      await pump(host, 2); // 방장이 상태를 보내면 시간이 다시 센다
      await vi.advanceTimersByTimeAsync(NET_TIMEOUT_MS - 2000);
      expect(closed).toBe(0);
      await vi.advanceTimersByTimeAsync(NET_TIMEOUT_MS + 2000);
      expect(closed).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('멀티플레이: 방장의 접속자 감시', () => {
  it('아무것도 안 보내는 접속자는 끊고 캐릭터를 세계에서 뺀다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { host, sim } = room();
      const g = await join(host, '철수');
      const id = g.playerId;
      expect(sim.players.some((p) => p.id === id)).toBe(true);
      vi.setSystemTime(Date.now() + NET_TIMEOUT_MS + 1000);
      host.step();
      expect(sim.players.some((p) => p.id === id)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('멀티플레이: PvP 켜고 끄기', () => {
  it('방장이 바꾸면 접속자에게도 바로 적용된다', async () => {
    const { host, sim } = room();
    const g = await join(host, '철수');
    const got: string[] = [];
    g.onChat = (f, t) => got.push(`${f}:${t}`);
    expect(g.sim.room.pvp).toBe(false);
    host.setPvp(true);
    await pump(host, 2);
    expect(sim.room.pvp).toBe(true);
    expect(g.sim.room.pvp).toBe(true);
    expect(got).toContain('알림:PvP 가 켜졌다');
    host.setPvp(false);
    await pump(host, 2);
    expect(g.sim.room.pvp).toBe(false);
  });
});

describe('멀티플레이: 남이 캐는 블록의 균열', () => {
  it('호스트가 캐는 블록의 피해가 접속자 월드에 보이고, 부서지면 지워진다', async () => {
    const sim = new Sim(1337, { autoGenerate: true, genVersion: 3 });
    const host = new GameHost(sim, { build: BUILD, sendEvery: 1 });
    const g = await join(host, '철수');
    await pump(host, 3);
    const p = sim.players[0];
    const x = Math.floor(p.x) + 3, y = Math.floor(p.y) - 1, z = Math.floor(p.z);
    sim.world.ensureChunk(x >> 4, y >> 4, z >> 4);
    g.sim.world.ensureChunk(x >> 4, y >> 4, z >> 4);
    sim.world.setBlock(x, y, z, Block.Stone);
    await pump(host, 2);
    sim.world.addDamage(x, y, z, 0.4);
    await pump(host, 2);
    expect(g.sim.world.getDamage(x, y, z)).toBeCloseTo(0.4, 2);
    sim.world.setBlock(x, y, z, Block.Air);
    await pump(host, 2);
    expect(g.sim.world.getDamage(x, y, z)).toBe(0);
  });

  it('배 블록의 피해도 접속자 배에 보인다', async () => {
    const { sim, host } = room();
    const g = await join(host, '철수');
    await pump(host, 3);
    const p = sim.players[0];
    const ship = new Ship(sim.nextShipId++);
    ship.body.setBlock(0, 0, 0, Block.Planks);
    ship.refresh();
    ship.placeAt(p.x + 5, p.y, p.z);
    sim.ships.push(ship);
    await pump(host, 3);
    const gs = g.sim.ships.find((s) => s.id === ship.id);
    expect(gs).toBeDefined();
    ship.body.addDamage(0, 0, 0, 0.5);
    await pump(host, 2);
    expect(gs!.body.getDamage(0, 0, 0)).toBeCloseTo(0.5, 2);
  });
});

describe('멀티플레이: 거래 재고', () => {
  it('한 접속자가 사면 다른 접속자 화면의 상인 재고와 시세가 바로 줄어든다', async () => {
    const { sim, host } = room();
    const a = await join(host, '철수');
    const b = await join(host, '영희');
    await pump(host, 3);
    const pa = sim.players.find((p) => p.id === a.playerId)!;
    const pb = sim.players.find((p) => p.id === b.playerId)!;
    pb.x = pa.x + 0.5; pb.y = pa.y; pb.z = pa.z;
    const npc = sim.spawnNpc('merchant', pa.x + 1.5, pa.y, pa.z, 0);
    sim.inventoryOf(pa).add(Item.Coin, 200);
    await pump(host, 4);
    const before = b.sim.tradeQuote(b.me, npc.id)!.wares.find((w) => w.item === Item.Plank)!.stock;
    expect(before).toBeGreaterThan(2);
    const r = await (async () => { const p = a.command({ type: 'buy', npc: npc.id, item: Item.Plank, n: 2 }); await later(); await pump(host, 3); return p; })();
    expect(r.ok).toBe(true);
    await pump(host, 2);
    expect(b.sim.tradeQuote(b.me, npc.id)!.wares.find((w) => w.item === Item.Plank)!.stock).toBe(before - 2);
  });
});
