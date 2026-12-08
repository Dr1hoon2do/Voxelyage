/**
 * AttackFx — 몬스터 공격이 세상에 일으키는 효과(상태 없는 도구 모음): 부채꼴 타격, 충격파(땅이 패인다), 바위(블록 뜯어 던지기, 운석), 순간이동, 탄 부채.
 * 어떤 공격을 언제 쓸지는 Monster(상태 기계)와 MonsterAttack 하위 클래스가 정한다.
 * 피해는 플레이어에게만 간다 (마을 사람이 휘말리지 않게). 블록은 자연 지형만 패인다 (집과 구조물은 그대로).
 */
import { hash2 } from '../../core/noise';
import { Block, BLOCK_INFO } from '../../world/blocks';
import type { Monster } from '../monster';
import { ThrownRock } from '../thrownRock';
import type { PlayerState } from '../../player';
import type { Sim } from '../../sim';

/** 패일 수 있는 자연 블록과 한 번에 받는 피해 비율 (1 이면 바로 부서진다) */
const NATURAL: Record<number, number> = { [Block.Dirt]: 1, [Block.Grass]: 1, [Block.Sand]: 1, [Block.Gravel]: 1, [Block.Leaves]: 1, [Block.Stone]: 0.45 };


export class AttackFx {
  private static alive(sim: Sim): PlayerState[] {
    return sim.players.filter((p) => !p.dead);
  }

  /** 플레이어에게 피해를 주고 밀어낸다 (dx, dz: 밀리는 방향) */
  static hurtPlayer(sim: Sim, p: PlayerState, dmg: number, name: string, dx: number, dz: number, push = 5, lift = 3): void {
    if (dmg <= 0) return;
    sim.vitals.damage(p, dmg, name);
    const l = Math.hypot(dx, dz) || 1;
    p.vx += (dx / l) * push;
    p.vz += (dz / l) * push;
    p.vy = Math.max(p.vy, lift);
    sim.effects.push('hit', p.x, p.y + 1, p.z, 1);
  }

  /** 몬스터 앞 부채꼴(폭 arcDeg, 거리 reach)에 든 플레이어를 친다. 맞으면 true */
  static strikeCone(m: Monster, sim: Sim, reach: number, arcDeg: number, dmg: number, push: number): boolean {
    const fx = -Math.sin(m.yaw), fz = -Math.cos(m.yaw);
    let hit = false;
    for (const p of AttackFx.alive(sim)) {
      const dx = p.x - m.x, dz = p.z - m.z, d = Math.hypot(dx, dz);
      if (d > reach + 0.4 || Math.abs(p.y - m.y) > m.def.height + 1) continue;
      const cos = d < 0.01 ? 1 : (dx * fx + dz * fz) / d;
      if (Math.acos(Math.max(-1, Math.min(1, cos))) > ((arcDeg / 2) * Math.PI) / 180) continue;
      AttackFx.hurtPlayer(sim, p, dmg, m.def.name, dx, dz, push);
      hit = true;
    }
    return hit;
  }

  /** (x,y,z) 둘레 반지름 R 의 자연 블록에 피해를 준다 (fraction 은 부서지기 쉬운 정도에 곱한다) */
  static crater(sim: Sim, x: number, y: number, z: number, R: number, strength = 1, spare = 0): void {
    const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
    let n = 0;
    const r = Math.ceil(R);
    for (let dy = -1; dy <= -1 && n < 30; dy++)
      for (let dz = -r; dz <= r; dz++)
        for (let dx = -r; dx <= r; dx++) {
          const r2 = dx * dx + dz * dz;
        if (r2 > R * R || r2 < spare * spare || n >= 30) continue;
          const bx = cx + dx, by = cy + dy, bz = cz + dz;
          const frac = NATURAL[sim.world.getBlock(bx, by, bz)];
          if (!frac) continue;
          if (sim.mining.hurt({ kind: 'world', x: bx, y: by, z: bz, nx: 0, ny: 1, nz: 0, dist: 0, id: sim.world.getBlock(bx, by, bz) }, frac * strength).broken) {
            sim.effects.push('break', bx + 0.5, by + 0.5, bz + 0.5, 1);
            n++;
          }
        }
  }

  /** 충격파: 몬스터 둘레 radius 안의 플레이어에게 피해(가까울수록 큼)를 주고 땅을 판다 */
  static shockwave(sim: Sim, x: number, y: number, z: number, radius: number, dmg: number, name: string, digs = true, spare = 0): void {
    sim.effects.push('explosion', x, y + 0.3, z, Math.min(5, radius));
    for (const p of AttackFx.alive(sim)) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < radius + 0.5 && Math.abs(p.y - y) < 3) AttackFx.hurtPlayer(sim, p, dmg * (1 - Math.min(0.6, d / (radius + 1))), name, p.x - x, p.z - z, 6, 4.5);
    }
    if (digs) AttackFx.crater(sim, x, y - 0.2, z, Math.min(3.2, radius * 0.6), 1, spare);
  }

  /** 목표 지점으로 포물선을 그려 날아가는 바위를 던진다 */
  static lobRock(m: Monster, sim: Sim, from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, color: number, dmg: number, size: number, speed = 17): void {
    const g = ThrownRock.GRAVITY;
    const dx = to.x - from.x, dz = to.z - from.z, d = Math.max(1, Math.hypot(dx, dz));
    const t = Math.max(0.4, d / speed);
    const vy = (to.y - from.y + 0.5 * g * t * t) / t;
    sim.entities.spawn(new ThrownRock(sim.entities.newId(), m.id, from.x, from.y, from.z, dx / t, vy, dz / t, dmg, color, size));
  }

  /** 몬스터 근처 땅에서 블록 하나를 뜯어 낸다. 뜯은 블록의 색을 돌려준다 (없으면 회색 돌) */
  static ripBlock(m: Monster, sim: Sim): number {
    for (let k = 0; k < 12; k++) {
      const a = hash2(m.id, k + Math.floor(sim.time * 4), sim.seed) * Math.PI * 2;
      const bx = Math.floor(m.x + Math.cos(a) * 2.2), bz = Math.floor(m.z + Math.sin(a) * 2.2), by = Math.floor(m.y) - 1;
      const id = sim.world.getBlock(bx, by, bz);
      if (!NATURAL[id]) continue;
      const hex = BLOCK_INFO[id]?.hex ?? 0x7a7a80;
      if (sim.mining.hurt({ kind: 'world', x: bx, y: by, z: bz, nx: 0, ny: 1, nz: 0, dist: 0, id }, 1).broken) {
        sim.effects.push('break', bx + 0.5, by + 0.5, bz + 0.5, 1);
        return hex;
      }
    }
    return 0x7a7a80;
  }

  /** 목표 위 하늘에서 바위를 떨어뜨린다 (퍼진 자리에) */
  static meteors(m: Monster, sim: Sim, at: { x: number; z: number }, n: number, dmg: number): void {
    for (let i = 0; i < n; i++) {
      const a = hash2(m.id, i, Math.floor(sim.time * 5) + sim.seed) * Math.PI * 2, r = i === 0 ? 0 : 2 + hash2(i, m.id, sim.seed) * 5;
      const x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r;
      const y = sim.gen.surfaceAt(Math.floor(x), Math.floor(z)) + 1;
      sim.entities.spawn(new ThrownRock(sim.entities.newId(), m.id, x, y + 18 + i * 2, z, 0, -10, 0, dmg, m.def.accent, 0.9));
    }
  }

  /** 플레이어 뒤로 순간이동 */
  static blink(m: Monster, sim: Sim, p: PlayerState): void {
    sim.effects.push('smoke', m.x, m.y + 1, m.z, 1);
    const dx = p.x - m.x, dz = p.z - m.z, l = Math.hypot(dx, dz) || 1;
    m.x = p.x + (dx / l) * 2.8;
    m.z = p.z + (dz / l) * 2.8;
    m.y = Math.max(sim.gen.surfaceAt(Math.floor(m.x), Math.floor(m.z)) + 1, p.y);
    m.yaw = Math.atan2(-(p.x - m.x), -(p.z - m.z));
    sim.effects.push('smoke', m.x, m.y + 1, m.z, 1);
  }

  /** 탄을 부채꼴로 쏜다 (n 발, 폭 spread rad) */
  static fanShot(m: Monster, sim: Sim, p: PlayerState, n: number, spread: number, dmg: number): void {
    const oy = m.y + m.def.height * 0.7;
    const base = Math.atan2(p.z - m.z, p.x - m.x);
    const dy = p.y + 1 - oy, dist = Math.hypot(p.x - m.x, p.z - m.z) || 1;
    for (let i = 0; i < n; i++) {
      const a = base + (n === 1 ? 0 : (i / (n - 1) - 0.5) * spread);
      const l = Math.hypot(1, dy / dist);
      sim.combat.spawnBullet(dmg, 36, 0.01, 'monster', m.id, 0, 0, m.x, oy, m.z, Math.cos(a) / l, dy / dist / l, Math.sin(a) / l);
    }
  }
}
