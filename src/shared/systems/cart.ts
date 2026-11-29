/**
 * CartSystem — 수레 끌기.
 * 손잡이를 잡으면 플레이어는 평소처럼 걸어 다니고, 손잡이(수레)가 줄에 끌리듯 따라온다 (정해진 방향·자리는 없다).
 * 끄는 힘은 짐 무게로 정해진다: 기준 무게(12kg)의 12.5배(150kg)까지는 편하게, 그 위 25배(300kg)까지는 끄는 힘이 35% 줄고, 넘으면 못 끈다.
 * 수레가 못 따라오면 플레이어가 손잡이에서 멀어질 수 없다 (손잡이가 처진 만큼 속도가 줄고 끝에서 멈춘다).
 * 달리기는 막고 점프는 된다. 수레는 한 칸 높은 턱에 막히면 위로 튀어 올라 넘는다 (stepAhead). 손잡이를 다시 쓰거나 너무 멀어지면 놓는다.
 */
import { CONFIG } from '../core/config';
import { TICK_DT } from '../core/constants';
import type { PlayerState } from '../player';
import type { Ship } from '../ships/ship';
import { BLOCK_BASE, Block } from '../world/blocks';
import type { Sim } from '../sim';

const tmp = { x: 0, y: 0, z: 0 };

export class CartSystem {
  constructor(private readonly sim: Sim) {}

  /** 수레에 실린 짐의 무게 (kg) */
  cargoKg(ship: Ship): number {
    return this.sim.blockStates.cargoKg(ship.body);
  }

  /** 사람 힘의 한계: 짐이 기준 무게의 hard 배(300kg)를 넘으면 못 끈다 (1 끌 수 있음, 0 못 끎). 그 아래는 무게가 물리로 그대로 느려짐을 만든다 (massScale) */
  pullScale(kg: number): number {
    return kg <= CONFIG.inventory.base * CONFIG.cart.hard ? 1 : 0;
  }

  /**
   * 수레를 끌 때 걷는 속도 배율(기본 이동 속도 대비): 빈 수레 90%, 짐이 기준 무게의 5배(60kg)마다 10%p 느려진다 (60kg 80%, 120kg 70%).
   * 수레는 이 속도를 따라올 만큼 힘이 있다고 본다 (짐 무게는 속도로만 반영한다).
   */
  cartSpeed(kg: number): number {
    const K = CONFIG.cart;
    return Math.max(K.minSpeed, K.emptySpeed - K.speedPerStep * (kg / (CONFIG.inventory.base * K.stepMul)));
  }

  /** 손잡이를 잡는다 */
  grab(p: PlayerState, ship: Ship, x: number, y: number, z: number): void {
    p.cart = ship.id;
    p.cartCell = [x, y, z];
    p.fly = false;
    if (ship.asleep) ship.wake(); // 가만히 있어 잠든 수레는 힘을 받지 않으므로 깨운다
  }

  release(p: PlayerState, ship?: Ship): void {
    p.cart = 0;
    if (ship) ship.pullFx = ship.pullFy = ship.pullFz = 0;
  }

  /**
   * 손잡이가 플레이어를 따라가게 힘을 정한다 (물리 한 틱 전에 부른다).
   * 손잡이는 플레이어에게 가는 줄에 매달린 것처럼 움직인다: 플레이어와 hold(m) 안이면 힘이 없고(어느 쪽에 서 있어도 된다),
   * 그보다 멀어지면 플레이어 쪽으로 끌려온다. 막힌 턱은 튀어 올라 넘는다.
   */
  update(): void {
    const sim = this.sim;
    const K = CONFIG.cart;
    // 끌지 않는 수레는 힘을 0 으로
    for (const s of sim.ships) {
      s.pullFx = s.pullFy = s.pullFz = 0;
      if (s.glide) this.stepGlide(s);
    }
    for (const p of sim.players) {
      if (!p.cart) continue;
      const ship = sim.getShip(p.cart);
      const [cx, cy, cz] = p.cartCell;
      if (!ship || p.dead || p.fly || p.mounted || p.rope || p.oar || BLOCK_BASE[ship.body.getBlock(cx, cy, cz)] !== Block.CartHandle) {
        this.release(p, ship);
        continue;
      }
      const h = ship.localToWorld(cx + 0.5, cy + 0.5, cz + 0.5, tmp);
      const dx = p.x - h.x, dz = p.z - h.z, dist = Math.hypot(dx, dz);
      if (dist > K.reach) {
        this.release(p, ship);
        sim.events.push(p.id, '손잡이에서 너무 멀어져 놓쳤다', 'bad');
        continue;
      }
      if (ship.asleep && dist > K.hold) ship.wake(); // 끌려 나갈 때도 잠들어 있으면 깨운다
      const scale = this.pullScale(this.cargoKg(ship));
      const e = dist - K.hold; // 줄이 당겨진 길이
      let ax = 0, az = 0;
      if (e > 0 && dist > 1e-6) {
        // 손잡이 점의 속도 (몸체 속도 + 회전)
        const rX = h.x - ship.x, rY = h.y - ship.y, rZ = h.z - ship.z;
        const vhx = ship.vx + (ship.wy * rZ - ship.wz * rY) - p.vx; // 플레이어에 대한 손잡이의 상대 속도
        const vhz = ship.vz + (ship.wx * rY - ship.wy * rX) - p.vz;
        ax = K.follow * e * (dx / dist) - K.damping * vhx;
        az = K.follow * e * (dz / dist) - K.damping * vhz;
        const amax = K.maxAccel * scale;
        const al = Math.hypot(ax, az);
        if (al > amax) {
          ax = (ax / al) * amax;
          az = (az / al) * amax;
        }
      }
      // 턱 오르기: 막힌 한 칸 턱을 부드럽게 한 칸 들어 올려 넘는다 (튀지 않고 수평으로)
      if (scale > 0 && e > 0.2 && !ship.glide && sim.time - ship.glideEnd > K.glideGap && Math.hypot(ship.vx, ship.vz) < 1.2 && this.stepAhead(ship, dx / dist, dz / dist) && this.canRaise(ship)) {
        ship.glide = { t: 0, total: K.glideTime, dy: 1.05, y0: ship.y };
      }
      ship.pullFx = ship.mass * ax;
      ship.pullFy = 0;
      ship.pullFz = ship.mass * az;
      ship.pullX = h.x;
      ship.pullY = h.y;
      ship.pullZ = h.z;
    }
  }

  /** 수레 전체를 한 칸 올려도 지형에 끼지 않나 (칸 중심들을 한 칸 위로 옮겨 본다) */
  private canRaise(ship: Ship): boolean {
    const w = this.sim.world;
    for (let i = 0; i < ship.solid.length; i += 3) {
      const c = ship.localToWorld(ship.solid[i] + 0.5, ship.solid[i + 1] + 0.5, ship.solid[i + 2] + 0.5, tmp);
      if (w.isSolid(Math.floor(c.x), Math.floor(c.y + 1.2), Math.floor(c.z))) return false;
    }
    return true;
  }

  /** 들어 올리는 동안: 수레를 수평으로 맞추고 매끄럽게 올린다 (회전 속도 0, 위로 일정 속도) */
  private stepGlide(ship: Ship): void {
    const g = ship.glide!;
    const dt = TICK_DT;
    g.t += dt;
    const k = Math.min(1, g.t / g.total);
    // 위로 올리되 수평 자세(방위만 유지)로 맞춘다
    const yaw = Math.atan2(2 * (ship.q.w * ship.q.y + ship.q.x * ship.q.z), 1 - 2 * (ship.q.y * ship.q.y + ship.q.x * ship.q.x));
    ship.q.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
    ship.updateR();
    ship.y = g.y0 + g.dy * k;
    ship.vy = k < 1 ? g.dy / g.total : 0;
    ship.wx = ship.wz = 0;
    if (k >= 1) {
      ship.glide = null;
      ship.glideEnd = this.sim.time;
    }
  }

  /** 바퀴 앞(가려는 방향 dx,dz)이 땅 위로 한 칸 솟은 턱이고 그 위가 비어 있는가 */
  private stepAhead(ship: Ship, dx: number, dz: number): boolean {
    const w = this.sim.world;
    const cells = [...ship.wheels, ...ship.cartHandles]; // 바퀴와 손잡이(손잡이도 충돌 상자가 있어 턱에 막힌다)
    for (let i = 0; i < cells.length; i += 3) {
      const c = ship.localToWorld(cells[i] + 0.5, cells[i + 1] + 0.5, cells[i + 2] + 0.5, tmp);
      const x = Math.floor(c.x + dx * 0.8), z = Math.floor(c.z + dz * 0.8), y = Math.floor(c.y - 0.2);
      if (w.isSolid(x, y, z) && !w.isSolid(x, y + 1, z) && !w.isSolid(x, y + 2, z) && !w.isSolid(x, y + 3, z)) return true;
    }
    return false;
  }

  /** 잡고 있는 동안의 이동 속도 배율: 줄이 많이 당겨질수록 느려지고 끝에서 멈춘다 */
  speedScale(p: PlayerState): number {
    if (!p.cart) return 1;
    const ship = this.sim.getShip(p.cart);
    if (!ship) return 1;
    const K = CONFIG.cart;
    const [cx, cy, cz] = p.cartCell;
    const h = ship.localToWorld(cx + 0.5, cy + 0.5, cz + 0.5, tmp);
    const e = Math.hypot(p.x - h.x, p.z - h.z) - K.hold;
    const base = this.cartSpeed(this.cargoKg(ship));
    if (e <= K.leash) return base;
    // 완전히 멈추지는 않는다: 줄이 끝까지 당겨져도 천천히는 걸을 수 있어야 수레 쪽으로 돌아가거나 방향을 틀 수 있다
    return base * Math.max(K.leashFloor, 1 - (e - K.leash) / (K.leashMax - K.leash));
  }
}
