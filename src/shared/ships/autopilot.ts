/**
 * ShipAutopilot — 목적지로 가려면 키·돛·노를 어떻게 해야 하는지 계산한다 (선원이 그대로 따라 한다).
 * 계산만 하고 배를 직접 움직이지 않는다: 키는 방향 오차와 회전 속도로(PD), 돛 각도는 지금 바람에서 앞으로 미는 힘이
 * 가장 큰 각도로 고르고, 맞바람(바람 쪽 ±55° 안)이면 지그재그(태킹)로 가며, 바람이 약하거나 막히면 노를 젓는다.
 */
import { CONFIG } from '../core/config';
import { headingOf } from '../core/math3d';
import { sailForce } from './sail';
import { trimRange } from './sailRig';
import type { Ship } from './ship';
import type { ShipOrders } from './shipOrders';

/** 지금 계산한 바람직한 상태 (null = 건드리지 않는다) */
export interface Desired {
  steer: number | null;
  sailSet: number | null;
  /** 돛 그룹 id → 각도 */
  trim: Map<number, number>;
  /** 노 명령 -1..1 */
  row: number;
  arrived: boolean;
  /** 돛으로는 못 가서 노로만 가는 중 (돛 자리 선원은 필요 없다) */
  rowOnly: boolean;
  /** 닻을 올려야 하나 (출발하려는데 내려져 있다) */
  needAnchorUp: boolean;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const MIN_VMG = 4; // 이 아래의 앞으로 나아가는 힘으로는 돛으로 못 간다 (노를 쓴다)
const ARRIVE = 10; // m
const KP = 1.5;
const KD = 0.9;
const TMP = [0, 0, 0];

export class ShipAutopilot {
  /** 지금 바람과 배 상태로 가장 앞으로 밀어 주는 돛 각도 */
  bestTrim(ship: Ship, groupIndex: number, windX: number, windZ: number, windSpeed: number): number {
    const g = ship.sailGroups[groupIndex];
    const h = headingOf(ship.q);
    const fx = -Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
    const [lo, hi] = trimRange(g);
    let best = g.trim, bf = -Infinity;
    for (let i = 0; i <= 24; i++) {
      const trim = lo + ((hi - lo) * i) / 24;
      sailForce(CONFIG.ship.sail, 1, 1, trim, windX * windSpeed, windZ * windSpeed, ship.vx, ship.vz, fx, fz, rx, rz, TMP);
      const f = TMP[0] * fx + TMP[1] * fz;
      if (f > bf) {
        bf = f;
        best = trim;
      }
    }
    return best;
  }

  /** 목적지 방위 want 둘레(±110°)에서 '앞으로 미는 힘 × 목적지 쪽 성분'이 가장 큰 뱃머리 방향 */
  bestHeading(ship: Ship, want: number, windX: number, windZ: number, windSpeed: number, orders: ShipOrders): { heading: number; score: number } {
    const v = Math.max(2.5, ship.speed);
    let best = want, bs = -Infinity;
    for (let k = -22; k <= 22; k++) {
      const h = want + (k * 5 * Math.PI) / 180;
      const fx = -Math.sin(h), fz = -Math.cos(h), rx = Math.cos(h), rz = -Math.sin(h);
      let f = 0;
      for (const g of ship.sailGroups) {
        const [lo, hi] = trimRange(g);
        let gf = 0;
        for (let i = 0; i <= 12; i++) {
          const trim = lo + ((hi - lo) * i) / 12;
          sailForce(CONFIG.ship.sail, 1, 1, trim, windX * windSpeed, windZ * windSpeed, fx * v, fz * v, fx, fz, rx, rz, TMP);
          gf = Math.max(gf, TMP[0] * fx + TMP[1] * fz);
        }
        f += gf;
      }
      let score = f * Math.cos(h - want);
      if (k !== 0 && Math.sign(k) === orders.tack) score *= 1.04; // 지금 가던 쪽을 조금 선호 (왔다 갔다 하지 않게)
      if (score > bs) {
        bs = score;
        best = h;
      }
    }
    return { heading: best, score: bs };
  }

  compute(ship: Ship, orders: ShipOrders, windX: number, windZ: number, windSpeed: number, anchored: boolean): Desired {
    const out: Desired = { steer: null, sailSet: null, trim: new Map(), row: 0, arrived: false, rowOnly: false, needAnchorUp: false };
    if (orders.sails === 'full') out.sailSet = 1;
    else if (orders.sails === 'furl') out.sailSet = 0;
    if (orders.rowing === 'fwd') out.row = 1;
    else if (orders.rowing === 'back') out.row = -1;

    const goal = orders.goto;
    if (!goal) {
      // 목적지가 없어도 펴라고 한 돛은 가장 좋은 각도로 맞춘다
      if (out.sailSet && out.sailSet > 0) ship.sailGroups.forEach((g, i) => out.trim.set(g.id, this.bestTrim(ship, i, windX, windZ, windSpeed)));
      return out;
    }
    const dx = goal.x - ship.x, dz = goal.z - ship.z;
    const dist = Math.hypot(dx, dz);
    if (dist < ARRIVE) {
      out.arrived = true;
      out.sailSet = 0;
      out.steer = 0;
      out.row = 0;
      return out;
    }
    if (anchored) {
      out.needAnchorUp = true;
      return out;
    }
    const heading = headingOf(ship.q);
    const want = Math.atan2(-dx, -dz);
    // 지금 바람에서 목적지 쪽으로 가장 잘 나아가는 뱃머리 방향을 찾는다 (뒷바람이면 곧장, 맞바람이면 비스듬히)
    let target = want;
    let rowOnly = false;
    const best = this.bestHeading(ship, want, windX, windZ, windSpeed, orders);
    if (best.score < MIN_VMG) {
      // 돛으로는 앞으로 못 간다(맞바람이 너무 정면이거나 바람이 약하다): 목적지를 향해 노로 간다
      rowOnly = true;
    } else {
      target = best.heading;
      // 기준 항로선에서 너무 벗어났으면 반대쪽 비스듬한 방향으로 바꾼다 (지그재그)
      if (orders.origin && Math.abs(wrap(best.heading - want)) > 0.25) {
        const lx = goal.x - orders.origin.x, lz = goal.z - orders.origin.z;
        const ll = Math.hypot(lx, lz) || 1;
        const cross = ((ship.x - orders.origin.x) * lz - (ship.z - orders.origin.z) * lx) / ll;
        const along = ((-Math.sin(best.heading)) * lz - (-Math.cos(best.heading)) * lx) / ll;
        if (Math.abs(cross) > Math.max(25, ll * 0.12) && Math.sign(cross) === Math.sign(along)) orders.tack = (orders.tack * -1) as 1 | -1;
      }
    }
    const err = wrap(target - heading);
    out.steer = Math.max(-1, Math.min(1, -KP * err + KD * ship.wy));
    if (rowOnly) {
      out.rowOnly = true;
      out.sailSet = 0; // 돛을 접고 노로 간다
      if (Math.abs(err) < 0.5) out.row = 1;
      else out.row = 0.5; // 크게 돌아야 하면 천천히 젓는다
      return out;
    }
    // 돛: 가까워지면 줄이고, 크게 돌아야 하면 조금 줄인다
    out.sailSet = orders.sails === 'furl' ? 0 : dist < 28 ? 0.35 : Math.abs(err) > 1.2 ? 0.6 : 1;
    ship.sailGroups.forEach((g, i) => out.trim.set(g.id, this.bestTrim(ship, i, windX, windZ, windSpeed)));
    // 멈춰 서 버렸으면 노를 거든다
    if (out.row === 0 && ship.speed < 0.25) out.row = 1;
    return out;
  }
}
