/**
 * CartSystem — 수레 끌기와 수레 위 짐.
 * 손잡이를 잡으면 플레이어는 평소처럼 걸어 다니고, 잡은 순간의 손잡이와의 거리가 그대로 유지된 채 수레가 따라온다 (방향은 자유라서 수레는 돌아 따라온다).
 * 끄는 속도와 한계는 수레에 실린 무게(cargoKg)로 정해진다: 상자 칸의 짐, 수레 위의 바닥 아이템, 올라탄 사람.
 * 달리기는 막고 점프는 된다. 턱은 바퀴로 굴러서 오르고, 한 칸 높이는 경사 블록으로 오른다. 손잡이를 다시 쓰거나 너무 멀어지면 놓는다.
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

  /** 사람 힘의 한계: 짐이 기준 무게의 hard 배(300kg)를 넘으면 못 끈다 (1 끌 수 있음, 0 못 끎) */
  pullScale(kg: number): number {
    return kg <= CONFIG.inventory.base * CONFIG.cart.hard ? 1 : 0;
  }

  /**
   * 수레를 끌 때 걷는 속도 배율(기본 이동 속도 대비): 빈 수레 90%, 짐이 기준 무게의 5배(60kg)마다 10%p 느려진다 (60kg 80%, 120kg 70%).
   */
  cartSpeed(kg: number): number {
    const K = CONFIG.cart;
    return Math.max(K.minSpeed, K.emptySpeed - K.speedPerStep * (kg / (CONFIG.inventory.base * K.stepMul)));
  }

  /** 손잡이를 잡는다 */
  grab(p: PlayerState, ship: Ship, x: number, y: number, z: number): void {
    p.cart = ship.id;
    p.cartCell = [x, y, z];
    const h = ship.localToWorld(x + 0.5, y + 0.5, z + 0.5, tmp);
    p.cartDist = Math.max(0.6, Math.min(CONFIG.cart.grabReach, Math.hypot(p.x - h.x, p.z - h.z)));
    p.fly = false;
    if (ship.asleep) ship.wake(); // 가만히 있어 잠든 수레는 힘을 받지 않으므로 깨운다
  }

  release(p: PlayerState, ship?: Ship): void {
    p.cart = 0;
    if (ship) ship.pullFx = ship.pullFz = 0;
  }

  /**
   * 손잡이가 플레이어를 따라가게 힘을 정한다 (물리 한 틱 전에 부른다).
   * 손잡이는 플레이어에게서 잡은 거리(cartDist)만큼 떨어진 자리에 붙들린다: 플레이어와 손잡이를 잇는 방향은 그대로 두고 거리만 맞추는 용수철(멀면 끌고 가까우면 민다),
   * 그리고 항상 플레이어 속도에 맞추는 감쇠. 방향은 자유라서 수레는 플레이어를 따라 돌며 끌려온다.
   */
  update(): void {
    const sim = this.sim;
    const K = CONFIG.cart;
    this.absorbDrops();
    // 끌지 않는 수레는 힘을 0 으로
    for (const s of sim.ships) {
      s.pullFx = s.pullFz = 0;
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
      if (ship.asleep && Math.abs(dist - p.cartDist) > 0.05) ship.wake(); // 끌려 나갈 때도 잠들어 있으면 깨운다
      const scale = this.pullScale(this.cargoKg(ship));
      const e = dist - p.cartDist; // 잡은 거리에서 벌어진(+) 또는 좁혀진(-) 길이
      // 손잡이 점의 속도 (몸체 속도 + 회전)에서 플레이어 속도를 뺀 상대 속도
      const rX = h.x - ship.x, rY = h.y - ship.y, rZ = h.z - ship.z;
      const vhx = ship.vx + (ship.wy * rZ - ship.wz * rY) - p.vx;
      const vhz = ship.vz + (ship.wx * rY - ship.wy * rX) - p.vz;
      const clamp2 = (x: number, z: number, m: number): [number, number] => {
        const l = Math.hypot(x, z);
        return l > m && l > 0 ? [(x / l) * m, (z / l) * m] : [x, z];
      };
      // 꽉 잡은 느낌: 줄이 당겨졌을 때 끄는 용수철(힘 한도 있음) + 항상 플레이어 속도에 맞추려는 감쇠(손잡이가 플레이어와 같이 움직이고, 멈추면 같이 선다)
      const rolling = ship.wheelsTouching > 0; // 바퀴가 땅에 닿아 있어야 굴러서 힘이 잘 먹는다 (바퀴가 없거나 떠 있으면 땅에 끌린다)
      const amax = (rolling ? K.maxAccel : K.dragAccel) * scale;
      const [sx, sz] = dist > 1e-6 ? clamp2(K.follow * e * (dx / dist), K.follow * e * (dz / dist), amax) : [0, 0];
      const [dxA, dzA] = scale > 0 ? clamp2(-K.damping * vhx, -K.damping * vhz, rolling ? K.brakeAccel : K.dragAccel) : [0, 0];
      const ax = sx + dxA, az = sz + dzA;
      ship.pullFx = ship.mass * ax;
      ship.pullFz = ship.mass * az;
      ship.pullX = h.x;
      ship.pullY = h.y;
      ship.pullZ = h.z;
    }
  }

  /** 잡고 있는 동안의 이동 속도 배율: 손잡이가 잡은 거리보다 많이 처질수록 느려진다 */
  speedScale(p: PlayerState): number {
    if (!p.cart) return 1;
    const ship = this.sim.getShip(p.cart);
    if (!ship) return 1;
    const K = CONFIG.cart;
    const [cx, cy, cz] = p.cartCell;
    const h = ship.localToWorld(cx + 0.5, cy + 0.5, cz + 0.5, tmp);
    const e = Math.hypot(p.x - h.x, p.z - h.z) - p.cartDist;
    const base = this.cartSpeed(this.cargoKg(ship));
    if (e <= K.leash) return base;
    // 완전히 멈추지는 않는다: 손잡이가 많이 처져도 천천히는 걸을 수 있어야 수레 쪽으로 돌아가거나 방향을 틀 수 있다
    return base * Math.max(K.leashFloor, 1 - (e - K.leash) / (K.leashMax - K.leash));
  }
}
