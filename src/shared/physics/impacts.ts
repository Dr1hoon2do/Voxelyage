/**
 * 충돌 충격 수집: 엔진의 접촉력 이벤트와 접촉점으로, 어느 칸이 어느 칸(또는 월드 복셀)에 얼마의 에너지로 부딪혔는지 알아낸다.
 * 피해 적용은 Sim 이 한다 (재질·취성은 게임 규칙이라서).
 */
import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '../core/config';
import type { Ship } from '../ships/ship';
import type { PhysicsCore } from './core';

/** 충돌로 생긴 충격 한 건: a 의 칸 (ax,ay,az)(로컬)이 b 의 칸 또는 월드 복셀과 부딪혔다 */
export interface Impact {
  a: Ship;
  ax: number; ay: number; az: number;
  /** 상대가 구조물이면 그 몸체 (월드 지형이면 null) */
  b: Ship | null;
  /** 상대 칸: 구조물이면 로컬 좌표, 월드면 월드 복셀 좌표 */
  bx: number; by: number; bz: number;
  /** 에너지 (J) */
  energy: number;
}

interface Pt { x: number; y: number; z: number }

export class ImpactCollector {
  readonly queue = new RAPIER.EventQueue(true);
  private readonly va = [0, 0, 0];
  private readonly vb = [0, 0, 0];
  private readonly seen = new Set<string>();
  private readonly pts: Pt[] = [];

  constructor(private readonly core: PhysicsCore) {}

  /** 이번 서브스텝에서 쌓인 이벤트를 비우며 충격을 out 에 모은다 */
  collect(out: Impact[]): void {
    const { world, registry, ships } = this.core;
    const minV = CONFIG.work.impactMinSpeed;
    const massUnit = CONFIG.ship.massUnitKg;
    const { va, vb, seen, pts } = this;
    seen.clear();
    this.queue.drainContactForceEvents((ev) => {
      const A = registry.get(ev.collider1()), B = registry.get(ev.collider2());
      if (!A || !B) return;
      const sa = A.kind === 'ship' ? A.ship : null;
      const sb = B.kind === 'ship' ? B.ship : null;
      if (!sa && !sb) return;
      const ship = (sa ?? sb)!;
      const other = sa && sb ? sb : null;
      const key = other ? `${ship.id}|${other.id}` : `${ship.id}|t`;
      if (seen.has(key)) return; // 같은 쌍은 한 번만 (접촉점 전체를 한꺼번에 본다)
      const ra = ships.get(ship), rb = other ? ships.get(other) : undefined;
      if (!ra || (other && !rb)) return;
      pts.length = 0;
      let nx = 0, ny = 1, nz = 0;
      world.contactPair(world.getCollider(ev.collider1()), world.getCollider(ev.collider2()), (m) => {
        const n = m.normal();
        nx = n.x; ny = n.y; nz = n.z;
        for (let i = 0; i < m.numSolverContacts(); i++) {
          const sp = m.solverContactPoint(i);
          if (sp) pts.push(sp);
        }
      });
      if (!pts.length) return;
      // 법선은 collider1 에서 collider2 쪽이다. 접근 속도는 (2 의 속도 - 1 의 속도)·n 의 음수
      let fastest = 0;
      for (const p of pts) {
        let rel: number;
        this.velAt(ship, ra.pre, p, va);
        if (other && rb) {
          this.velAt(other, rb.pre, p, vb);
          rel = (vb[0] - va[0]) * nx + (vb[1] - va[1]) * ny + (vb[2] - va[2]) * nz;
          if (!sa) rel = -rel; // collider1 이 other 쪽이면 부호가 뒤집힌다
        } else {
          const d = va[0] * nx + va[1] * ny + va[2] * nz;
          rel = sa ? -d : d; // 지형 쪽에서 본 법선
        }
        fastest = Math.max(fastest, Math.abs(rel));
      }
      if (fastest < minV) return;
      seen.add(key);
      const meff = other ? 1 / (1 / ship.mass + 1 / other.mass) : ship.mass;
      const energy = (0.5 * meff * massUnit * fastest * fastest) / pts.length;
      for (const p of pts) {
        const imp = this.locate(ship, other, p, nx, ny, nz, sa === ship);
        if (imp) out.push({ ...imp, energy });
      }
    });
  }

  /** 서브스텝 직전 속도(pre: v3, w3)로 한 점의 속도를 구한다 */
  private velAt(s: Ship, pre: Float64Array, p: Pt, out: number[]): void {
    const rx = p.x - s.x, ry = p.y - s.y, rz = p.z - s.z;
    out[0] = pre[0] + (pre[4] * rz - pre[5] * ry);
    out[1] = pre[1] + (pre[5] * rx - pre[3] * rz);
    out[2] = pre[2] + (pre[3] * ry - pre[4] * rx);
  }

  /** 접촉점이 닿은 칸들을 찾는다 */
  private locate(ship: Ship, other: Ship | null, p: Pt, nx: number, ny: number, nz: number, shipIsFirst: boolean): Omit<Impact, 'energy'> | null {
    const game = this.core.game;
    const eps = 0.06; // 법선 방향 ±: 접촉점에서 ship 쪽 / 상대 쪽으로 조금씩 들어가 본다
    const tmp = { x: 0, y: 0, z: 0 };
    for (const sign of [1, -1]) {
      const sx = shipIsFirst ? -sign : sign; // ship 안쪽으로 가는 방향
      const lp = ship.worldToLocal(p.x + nx * eps * sx, p.y + ny * eps * sx, p.z + nz * eps * sx, tmp);
      const ax = Math.floor(lp.x), ay = Math.floor(lp.y), az = Math.floor(lp.z);
      if (!ship.isSolidCell(ax, ay, az)) continue;
      const ox = p.x - nx * eps * sx, oy = p.y - ny * eps * sx, oz = p.z - nz * eps * sx;
      if (other) {
        const lo = other.worldToLocal(ox, oy, oz, tmp);
        const bx = Math.floor(lo.x), by = Math.floor(lo.y), bz = Math.floor(lo.z);
        if (!other.isSolidCell(bx, by, bz)) continue;
        return { a: ship, ax, ay, az, b: other, bx, by, bz };
      }
      const bx = Math.floor(ox), by = Math.floor(oy), bz = Math.floor(oz);
      if (!game.isSolid(bx, by, bz)) continue;
      return { a: ship, ax, ay, az, b: null, bx, by, bz };
    }
    return null;
  }
}
