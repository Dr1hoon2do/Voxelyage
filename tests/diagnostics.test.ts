import { describe, expect, it } from 'vitest';
import { Block } from '../src/shared/world/blocks';
import { TICK_DT } from '../src/shared/core/constants';
import { DiagnosticRecorder } from '../src/shared/diagnostics';
import { emptyInput } from '../src/shared/player';
import { Sim } from '../src/shared/sim';

const flatGen = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++)
    for (let lz = 0; lz < 16; lz++)
      for (let lx = 0; lx < 16; lx++) {
        const y = cy * 16 + ly;
        d[lx + (lz << 4) + (ly << 8)] = y < 39 ? Block.Stone : y === 39 ? Block.Grass : 0;
      }
  return d;
};
const mk = () => {
  const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
  sim.world.ensureChunk(0, 2, 0);
  sim.recorder = new DiagnosticRecorder();
  const p = sim.addPlayer(5.5, 40, 5.5);
  return { sim, p };
};

describe('진단 기록', () => {
  it('틱마다 플레이어와 발밑 판정을 기록하고, JSON 으로 내보낸다', () => {
    const { sim } = mk();
    for (let i = 0; i < 90; i++) sim.tick(TICK_DT, [{ ...emptyInput(), moveZ: 1 }]);
    const j = JSON.parse(sim.recorder!.export());
    expect(j.version).toBe(1);
    expect(j.ticks.length).toBe(90);
    const last = j.ticks[j.ticks.length - 1];
    expect(last.p.onGround).toBe(true);
    expect(last.g.walkable).toBe(true);
    expect(last.g.ny).toBeGreaterThan(0.9);
    expect(last.in.mz).toBe(1);
    expect(j.anomalies).toHaveLength(0); // 평범하게 걸으면 이상 없음
  });

  it('링 버퍼는 최근 12초만 남긴다', () => {
    const { sim } = mk();
    for (let i = 0; i < 900; i++) sim.tick(TICK_DT, [emptyInput()]);
    const j = JSON.parse(sim.recorder!.export());
    expect(j.ticks.length).toBe(720);
    expect(j.ticks[j.ticks.length - 1].tick).toBe(900);
  });

  it('한 틱에 크게 옮겨지면 순간이동으로 표시하고, 그 앞뒤 구간을 내보낸다', () => {
    const { sim, p } = mk();
    for (let i = 0; i < 60; i++) sim.tick(TICK_DT, [emptyInput()]);
    p.x += 6; // 순간이동
    for (let i = 0; i < 30; i++) sim.tick(TICK_DT, [emptyInput()]);
    const rec = sim.recorder!;
    expect(rec.anomalies.some((a) => a.kind === 'teleport')).toBe(true);
    const j = JSON.parse(rec.export());
    expect(j.ticks.some((t: { flags: string[] }) => t.flags.includes('teleport'))).toBe(true);
  });

  it('가까운 구조물 상태도 함께 기록한다', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flatGen() });
    sim.world.ensureChunk(0, 2, 0);
    sim.recorder = new DiagnosticRecorder();
    sim.addPlayer(5.5, 40, 5.5);
    for (let i = 0; i < 5; i++) sim.tick(TICK_DT, [emptyInput()]);
    expect(JSON.parse(sim.recorder.export()).ticks[0].ships).toEqual([]);
  });
});
