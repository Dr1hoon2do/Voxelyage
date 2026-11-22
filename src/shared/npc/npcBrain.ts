/**
 * NpcBrain — NPC 의 마음: 서 있다가 집 둘레를 어슬렁거리고, 가까이 온 플레이어를 바라본다.
 * 결정은 월드 시계와 NPC id 로 정해지는 난수로 해서 같은 입력이면 같은 행동이다 (서버 판정).
 * 걷고 싶은 속도와 머리·몸의 방향만 정하고, 실제 이동은 NpcBody 가 한다.
 */
import { hash2 } from '../core/noise';
import type { Npc } from './npc';

export interface NpcAiState {
  mode: 'idle' | 'walk';
  /** 이 상태로 남은 시간 (초) */
  t: number;
  tx: number;
  tz: number;
  /** 어슬렁거리는 횟수 (난수 씨앗) */
  n: number;
}

const WALK_SPEED = 1.15;
const NOTICE = 5; // 이 안의 플레이어를 바라본다
const TALK = 3; // 이 안에 있으면 걸음을 멈추고 마주 본다
const TURN = 4.5; // 몸 회전 속도 (rad/s)
const HEAD_TURN = 6;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** 플레이어 yaw 규칙(전방 = (−sin, −cos))으로 (dx,dz) 방향의 yaw */
const yawTo = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

export class NpcBrain {
  private readonly ai = new Map<number, NpcAiState>();

  constructor(private readonly seed: number) {}

  private stateOf(n: Npc): NpcAiState {
    let s = this.ai.get(n.id);
    if (!s) {
      s = { mode: 'idle', t: 1 + hash2(n.id, 3, this.seed) * 3, tx: n.x, tz: n.z, n: 0 };
      this.ai.set(n.id, s);
    }
    return s;
  }

  /** 이번 틱에 걷고 싶은 속도를 돌려주고 npc 의 방향(yaw, headYaw)을 갱신한다. nearest: 가장 가까운 플레이어 */
  think(n: Npc, dt: number, near: { x: number; z: number; d: number } | null): { vx: number; vz: number } {
    const s = this.stateOf(n);
    s.t -= dt;
    let vx = 0, vz = 0;
    let faceYaw: number | null = null;
    let lookYaw: number | null = null;

    if (near && near.d < TALK) {
      // 말을 걸 만큼 가까우면 서서 마주 본다
      s.mode = 'idle';
      s.t = Math.max(s.t, 1.5);
      faceYaw = yawTo(near.x - n.x, near.z - n.z);
    } else if (s.mode === 'walk') {
      const dx = s.tx - n.x, dz = s.tz - n.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.25 || s.t <= 0 || (n.speed < 0.1 && s.t < 3.5)) {
        s.mode = 'idle';
        s.t = 2 + hash2(n.id, s.n++, this.seed) * 5;
      } else {
        vx = (dx / dist) * WALK_SPEED;
        vz = (dz / dist) * WALK_SPEED;
        faceYaw = yawTo(dx, dz);
      }
    } else if (s.t <= 0) {
      // 집 둘레의 한 점으로 걸어간다
      const a = hash2(n.id, s.n, this.seed + 11) * Math.PI * 2;
      const r = 1.5 + hash2(n.id, s.n, this.seed + 12) * (n.wander - 1.5);
      s.tx = n.homeX + Math.cos(a) * r;
      s.tz = n.homeZ + Math.sin(a) * r;
      s.mode = 'walk';
      s.t = 8;
      s.n++;
    }

    if (near && near.d < NOTICE) lookYaw = yawTo(near.x - n.x, near.z - n.z);
    if (faceYaw !== null) n.yaw = wrap(n.yaw + Math.max(-TURN * dt, Math.min(TURN * dt, wrap(faceYaw - n.yaw))));
    // 머리: 눈에 띈 플레이어를 몸에 대해 ±70° 까지 따라가고, 없으면 정면
    const wantHead = lookYaw === null ? 0 : Math.max(-1.2, Math.min(1.2, wrap(lookYaw - n.yaw)));
    n.headYaw += (wantHead - n.headYaw) * Math.min(1, HEAD_TURN * dt);
    return { vx, vz };
  }

  forget(id: number): void {
    this.ai.delete(id);
  }
}
