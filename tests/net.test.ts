import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { Block } from '../src/shared/world/blocks';
import { emptyInput } from '../src/shared/player';
import { GameHost } from '../src/shared/net/host';
import { GameGuest, JoinFailed } from '../src/shared/net/guest';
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
    expect(g.me.z).toBeCloseTo(hostP.z, 5);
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
