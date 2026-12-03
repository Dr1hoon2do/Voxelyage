/**
 * SimEffects — 시뮬레이션이 화면에 알리는 순간 효과(총구 불꽃, 폭발, 물보라, 피격 …). 상태가 아니라 '일어난 일'이다.
 * 클라이언트가 프레임마다 drain 해서 입자·소리로 보여 준다 (멀티에서는 가까운 플레이어에게 보낸다).
 */
export interface SimFx {
  kind: 'muzzle' | 'explosion' | 'splash' | 'hit' | 'smoke' | 'break';
  x: number;
  y: number;
  z: number;
  /** 크기 (폭발 반경 등) */
  size: number;
}

export class SimEffects {
  private queue: SimFx[] = [];
  /** 효과가 생길 때마다 알림을 받는 곳 (멀티플레이 호스트가 접속자에게 전한다) */
  readonly watchers: ((f: SimFx) => void)[] = [];

  push(kind: SimFx['kind'], x: number, y: number, z: number, size = 1): void {
    const f = { kind, x, y, z, size };
    for (const w of this.watchers) w(f);
    this.queue.push(f);
    if (this.queue.length > 128) this.queue.shift();
  }

  drain(): SimFx[] {
    const out = this.queue;
    this.queue = [];
    return out;
  }
}
