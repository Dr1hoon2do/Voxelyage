import { describe, expect, it } from 'vitest';
import { Sim } from '../src/shared/sim';
import { LandAnimal } from '../src/shared/entity/landAnimal';
import { CONFIG } from '../src/shared/core/config';

const flat = () => (_cx: number, cy: number): Uint8Array => {
  const d = new Uint8Array(4096);
  for (let ly = 0; ly < 16; ly++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) d[lx + (lz << 4) + (ly << 8)] = cy * 16 + ly < 39 ? 1 : 0;
  return d;
};

describe('공격이 맞는 범위', () => {
  const setup = (species: 'boar' | 'cow' | 'chicken', dist: number) => {
    const sim = new Sim(1, { autoGenerate: true, generate: flat() });
    const p = sim.addPlayer(0.5, 39, 0.5);
    const a = sim.entities.spawn(new LandAnimal(sim.entities.newId(), 0.5, 39, 0.5 - dist, species, sim.seed));
    return { sim, p, a, eye: p.y + CONFIG.player.eye };
  };

  it('바로 앞의 멧돼지는 아래를 보고 겨눠도 맞는다 (윗면)', () => {
    const { sim, p, a, eye } = setup('boar', 1.0);
    const dy = p.y + 0.5 - eye, dz = -1.0, l = Math.hypot(dy, dz);
    const h = sim.combat.rayTest(p.x, eye, p.z, 0, dy / l, dz / l, 2.2, { team: 'player', ignorePlayer: p.id, water: false });
    expect(h?.kind).toBe('entity');
    expect(h && h.kind === 'entity' ? h.entity.id : 0).toBe(a.id);
  });

  it('옆으로 조금 빗나가거나 발치를 겨눠도 가까이 있으면 맞는다', () => {
    const { sim, p, a, eye } = setup('boar', 1.2);
    const ang = 0.3;
    const dx = Math.sin(ang), dz = -Math.cos(ang);
    const h = sim.combat.meleeTarget(p.x, eye, p.z, dx, -0.2, dz, 2.2, p.id);
    expect(h?.kind).toBe('entity');
    expect(h && h.kind === 'entity' ? h.entity.id : 0).toBe(a.id);
  });

  it('멀리 있거나 반대쪽을 보면 맞지 않는다', () => {
    const { sim, p, eye } = setup('boar', 5);
    expect(sim.combat.meleeTarget(p.x, eye, p.z, 0, 0, -1, 2.2, p.id)?.kind).not.toBe('entity');
    const near = setup('cow', 1.2);
    expect(near.sim.combat.meleeTarget(near.p.x, near.eye, near.p.z, 0, 0, 1, 2.2, near.p.id)?.kind).not.toBe('entity');
  });

  it('몸 크기에 맞게 범위가 잡힌다 (소 > 멧돼지 > 닭)', () => {
    const sim = new Sim(1, { autoGenerate: true, generate: flat() });
    const r = (s: 'boar' | 'cow' | 'chicken') => new LandAnimal(1, 0, 39, 0, s, 1).hitRadius;
    expect(r('cow')).toBeGreaterThan(r('boar'));
    expect(r('boar')).toBeGreaterThan(r('chicken'));
    expect(sim.entities.list.length).toBe(0);
  });
});
