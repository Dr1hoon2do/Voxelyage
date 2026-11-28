/**
 * CartSystem — 수레 끌기.
 * 손잡이를 잡으면 플레이어 몸에 손잡이가 붙는다: 플레이어는 평소처럼 걸어 다니고, 손잡이(수레)가 플레이어가 움직이는 대로 따라온다
 * (플레이어가 정한 자리 = 잡을 때의 상대 위치가 목표이고, 손잡이가 거기로 용수철처럼 끌려간다).
 * 끄는 힘은 짐 무게로 정해진다: 기준 무게(12kg)의 12.5배(150kg)까지는 편하게, 그 위 25배(300kg)까지는 끄는 힘이 35% 줄고, 넘으면 못 끈다.
 * 수레가 못 따라오면 플레이어가 손잡이에서 멀어질 수 없다 (손잡이가 처진 만큼 속도가 줄고 끝에서 멈춘다).
 * 달리기와 점프는 막는다. 손잡이를 다시 쓰거나 너무 멀어지면 놓는다.
 */
import { CONFIG } from '../core/config';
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

  /** 짐 무게로 정해지는 끄는 힘 배율: 1 편함, 0.65 힘듦, 0 못 끎 */
  pullScale(kg: number): number {
    const K = CONFIG.cart, base = CONFIG.inventory.base;
    if (kg <= base * K.comfort) return 1;
    if (kg <= base * K.hard) return K.slowScale;
    return 0;
  }

  /** 손잡이를 잡는다. 잡은 자리(플레이어 기준 오른쪽·앞쪽)를 기억한다 */
  grab(p: PlayerState, ship: Ship, x: number, y: number, z: number): void {
    p.cart = ship.id;
    p.cartCell = [x, y, z];
    p.fly = false;
    const h = ship.localToWorld(x + 0.5, y + 0.5, z + 0.5, tmp);
    const dx = h.x - p.x, dz = h.z - p.z;
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    let r = dx * rx + dz * rz, f = dx * fx + dz * fz;
    const d = Math.hypot(r, f);
    if (d < 0.9) {
      r = 0;
      f = 1; // 너무 가까우면 앞쪽 1m 에 둔다
    } else if (d > 2) {
      r = (r / d) * 2;
      f = (f / d) * 2;
    }
    p.cartOff = [r, f];
  }

  release(p: PlayerState, ship?: Ship): void {
    p.cart = 0;
    if (ship) ship.pullFx = ship.pullFz = 0;
  }

  /** 손잡이가 플레이어를 따라가게 힘을 정한다 (물리 한 틱 전에 부른다) */
  update(): void {
    const sim = this.sim;
    const K = CONFIG.cart;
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
      if (Math.hypot(h.x - p.x, h.z - p.z) > K.reach) {
        this.release(p, ship);
        sim.events.push(p.id, '손잡이에서 너무 멀어져 놓쳤다', 'bad');
        continue;
      }
      // 목표: 플레이어 기준 잡은 자리
      const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      const tx = p.x + rx * p.cartOff[0] + fx * p.cartOff[1];
      const tz = p.z + rz * p.cartOff[0] + fz * p.cartOff[1];
      const ex = tx - h.x, ez = tz - h.z;
      // 손잡이 점의 속도 (몸체 속도 + 회전)
      const rX = h.x - ship.x, rY = h.y - ship.y, rZ = h.z - ship.z;
      const vhx = ship.vx + (ship.wy * rZ - ship.wz * rY);
      const vhz = ship.vz + (ship.wx * rY - ship.wy * rX);
      let ax = K.follow * ex - K.damping * vhx, az = K.follow * ez - K.damping * vhz;
      const scale = this.pullScale(this.cargoKg(ship));
      const amax = K.maxAccel * scale;
      const al = Math.hypot(ax, az);
      if (al > amax) {
        ax = (ax / al) * amax;
        az = (az / al) * amax;
      }
      ship.pullFx = ship.mass * ax;
      ship.pullFz = ship.mass * az;
      ship.pullX = h.x;
      ship.pullY = h.y;
      ship.pullZ = h.z;
    }
  }

  /** 잡고 있는 동안의 이동 속도 배율: 손잡이가 처질수록 느려지고 끝에서 멈춘다 */
  speedScale(p: PlayerState): number {
    if (!p.cart) return 1;
    const ship = this.sim.getShip(p.cart);
    if (!ship) return 1;
    const K = CONFIG.cart;
    const [cx, cy, cz] = p.cartCell;
    const h = ship.localToWorld(cx + 0.5, cy + 0.5, cz + 0.5, tmp);
    const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw), fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const e = Math.hypot(p.x + rx * p.cartOff[0] + fx * p.cartOff[1] - h.x, p.z + rz * p.cartOff[0] + fz * p.cartOff[1] - h.z);
    if (e <= K.leash) return 1;
    return Math.max(0, 1 - (e - K.leash) / (K.leashMax - K.leash));
  }
}
