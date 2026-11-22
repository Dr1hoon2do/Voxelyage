/**
 * Npc — 월드에 서 있는 사람 하나. 서버(시뮬레이션)가 소유하고 클라이언트는 그리기만 한다.
 * 위치는 ship 이 0 이면 월드 좌표, 아니면 그 배의 로컬 좌표다 (배 위에 선 선원·상인).
 * 장사를 하는 종류면 merchant 장부를 가진다.
 */
import { Merchant, type MerchantSnapshot } from './merchant';
import { NPC_KINDS } from './kinds';

export interface NpcSnapshot {
  id: number;
  kind: string;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  ship: number;
  /** 어디서 생겼나 (항구 표식). 같은 곳에서 두 번 생기지 않게 한다 */
  key: string;
  homeX?: number;
  homeZ?: number;
  merchant?: MerchantSnapshot;
}

export class Npc {
  merchant: Merchant | null = null;
  /** 속도 (m/s)와 현재 걸음 속력 — 몸 이동(NpcBody)이 정한다. 저장하지 않는다 */
  vx = 0;
  vy = 0;
  vz = 0;
  speed = 0;
  /** 몸에 대한 머리의 돌림 (rad, 플레이어를 바라볼 때) */
  headYaw = 0;
  /** 집(어슬렁거림의 중심)과 거기서 떠날 수 있는 반경 (m) */
  homeX: number;
  homeZ: number;
  wander = 5;

  constructor(
    readonly id: number,
    readonly kind: string,
    public name: string,
    public x: number,
    public y: number,
    public z: number,
    public yaw: number,
    public ship = 0,
    readonly key = '',
  ) {
    this.homeX = x;
    this.homeZ = z;
  }

  get def() {
    return NPC_KINDS[this.kind];
  }

  /** 서 있는 몸의 높이(m) */
  static readonly HEIGHT = 1.8;
  static readonly RADIUS = 0.45;

  snapshot(): NpcSnapshot {
    return { id: this.id, kind: this.kind, name: this.name, x: this.x, y: this.y, z: this.z, yaw: this.yaw, ship: this.ship, key: this.key, homeX: this.homeX, homeZ: this.homeZ, merchant: this.merchant?.snapshot() };
  }

  static from(s: NpcSnapshot, day: number): Npc {
    const n = new Npc(s.id, s.kind, s.name, s.x, s.y, s.z, s.yaw, s.ship, s.key);
    n.homeX = s.homeX ?? s.x;
    n.homeZ = s.homeZ ?? s.z;
    const m = NPC_KINDS[s.kind]?.merchant;
    if (m) {
      n.merchant = new Merchant(m, day);
      if (s.merchant) n.merchant.restore(s.merchant);
    }
    return n;
  }
}
