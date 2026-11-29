/**
 * CartSystem — 수레 끌기.
 * 손잡이를 잡으면 플레이어는 평소처럼 걸어 다니고, 손잡이(수레)가 줄에 끌리듯 따라온다 (정해진 방향·자리는 없다).
 * 끄는 힘은 짐 무게로 정해진다: 기준 무게(12kg)의 12.5배(150kg)까지는 편하게, 그 위 25배(300kg)까지는 끄는 힘이 35% 줄고, 넘으면 못 끈다.
 * 수레가 못 따라오면 플레이어가 손잡이에서 멀어질 수 없다 (손잡이가 처진 만큼 속도가 줄고 끝에서 멈춘다).
 * 달리기는 막고 점프는 된다. 수레는 한 칸 높은 턱에 막히면 위로 튀어 올라 넘는다 (stepAhead). 손잡이를 다시 쓰거나 너무 멀어지면 놓는다.
 */
import { CONFIG } from '../core/config';
import type { PlayerState } from '../player';
import type { Ship } from '../ships/ship';
import { BLOCK_BASE, Block } from '../world/blocks';
import type { Sim } from '../sim';

const tmp = { x: 0, y: 0, z: 0 };

export class CartSystem {
  private readonly noAbsorb = new Map<number, number>();

  constructor(private readonly sim: Sim) {}

  /**
   * 수레에 실린 무게 (kg): 상자 칸에 든 짐 + 수레 위에 얹힌 바닥 아이템 + 올라탄 사람(몸무게와 소지품, 끄는 사람은 뺀다).
   */
  cargoKg(ship: Ship): number {
    const sim = this.sim;
    let kg = sim.blockStates.cargoKg(ship.body);
    for (const d of sim.dropSystem.list) if (d.n > 0 && d.ship === ship.id) kg += sim.blockStates.unitMassOf(d.item) * d.n;
    for (const p of sim.players) if (!p.dead && p.groundShip === ship.id && p.cart !== ship.id) kg += p.mass;
    return kg;
  }

  /** 상자 칸 안에 가만히 떨어진 바닥 아이템을 보관함에 넣는다. 용량이 넘치는 몫은 상자 밖 위로 튕겨 낸다 (수레 위에 무게 없이 쌓아 나르는 것을 막는다) */
  private absorbDrops(): void {
    const sim = this.sim;
    const now = sim.time;
    for (const d of [...sim.dropSystem.list]) {
      if (d.n <= 0 || d.ship <= 0 || Math.abs(d.vy) > 0.6) continue;
      if ((this.noAbsorb.get(d.id) ?? 0) > now) continue;
      const ship = sim.getShip(d.ship);
      if (!ship) continue;
      const l = ship.worldToLocal(d.x, d.y, d.z, tmp);
      const cx = Math.floor(l.x), cy = Math.floor(l.y - 0.2), cz = Math.floor(l.z);
      if (BLOCK_BASE[ship.body.getBlock(cx, cy, cz)] !== Block.CartBox) continue;
      const fx = l.x - cx, fz = l.z - cz, fy = l.y - cy;
      if (fx < 0.1 || fx > 0.9 || fz < 0.1 || fz > 0.9 || fy < 0.25 || fy > 1.4) continue; // 상자 안쪽 바닥 위만
      const place = { kind: 'ship' as const, ship, x: cx, y: cy, z: cz };
      const stored = sim.blockStates.storeLoose(place, d.item, d.n);
      d.n -= stored;
      if (d.n <= 0) continue;
      // 넘친 몫: 상자 위로 튕겨 낸다 (잠깐 다시 담기지 않게 한다)
      const out = ship.dirToWorld(fx - 0.5, 0, fz - 0.5, { x: 0, y: 0, z: 0 });
      const ol = Math.hypot(out.x, out.z) || 1;
      const top = ship.localToWorld(cx + fx, cy + 1.6, cz + fz, { x: 0, y: 0, z: 0 });
      const nd = sim.dropSystem.spawnDrop(d.item, d.n, top.x, top.y, top.z, (out.x / ol) * 2.5 + ship.vx, 3 + ship.vy, (out.z / ol) * 2.5 + ship.vz);
      this.noAbsorb.set(nd.id, now + 2.5);
      d.n = 0;
    }
    sim.dropSystem.prune();
    if (this.noAbsorb.size > 64) for (const [k, t] of this.noAbsorb) if (t < now) this.noAbsorb.delete(k);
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
   * 그보다 멀어지면 플레이어 쪽으로 끌려온다.
   */
  update(): void {
    const sim = this.sim;
    const K = CONFIG.cart;
    this.absorbDrops();
    // 끌지 않는 수레는 힘을 0 으로
    for (const s of sim.ships) {
      s.pullFx = s.pullFy = s.pullFz = 0;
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
      // 손잡이 점의 속도 (몸체 속도 + 회전)에서 플레이어 속도를 뺀 상대 속도
      const rX = h.x - ship.x, rY = h.y - ship.y, rZ = h.z - ship.z;
      const vhx = ship.vx + (ship.wy * rZ - ship.wz * rY) - p.vx;
      const vhz = ship.vz + (ship.wx * rY - ship.wy * rX) - p.vz;
      const clamp2 = (x: number, z: number, m: number): [number, number] => {
        const l = Math.hypot(x, z);
        return l > m && l > 0 ? [(x / l) * m, (z / l) * m] : [x, z];
      };
      // 꽉 잡은 느낌: 줄이 당겨졌을 때 끄는 용수철(힘 한도 있음) + 항상 플레이어 속도에 맞추려는 감쇠(손잡이가 플레이어와 같이 움직이고, 멈추면 같이 선다)
      const rolling = ship.wheelsTouching > 0; // 바퀴가 땅에 닿아 있어야 굴러서 힘이 잘 먹는다 (뒤집히거나 바퀴가 떠 있으면 땅에 끌린다)
      const amax = (rolling ? K.maxAccel : K.dragAccel) * scale; // 바퀴가 있으면 굴러서 힘이 잘 먹고, 없으면 땅에 끌린다
      const [sx, sz] = e > 0 && dist > 1e-6 ? clamp2(K.follow * e * (dx / dist), K.follow * e * (dz / dist), amax) : [0, 0];
      const [dxA, dzA] = scale > 0 ? clamp2(-K.damping * vhx, -K.damping * vhz, rolling ? K.brakeAccel : K.dragAccel) : [0, 0];
      const ax = sx + dxA, az = sz + dzA;
      ship.pullFx = ship.mass * ax;
      ship.pullFy = 0;
      ship.pullFz = ship.mass * az;
      ship.pullX = h.x;
      ship.pullY = h.y;
      ship.pullZ = h.z;
    }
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
