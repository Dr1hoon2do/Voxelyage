/**
 * SimEvents — 시뮬레이션이 플레이어에게 알리는 짧은 소식(입질, 먹기, 거래 결과 …)을 모아 두는 줄.
 * 시스템은 화면을 모른다. 클라이언트가 매 프레임 drain 해서 토스트로 보여 준다 (멀티에서는 해당 플레이어에게 보낸다).
 */
export interface SimNote {
  /** 받을 플레이어 id (0 = 모두) */
  player: number;
  text: string;
  kind: '' | 'good' | 'bad';
}

export class SimEvents {
  private queue: SimNote[] = [];

  push(player: number, text: string, kind: SimNote['kind'] = ''): void {
    this.queue.push({ player, text, kind });
    if (this.queue.length > 64) this.queue.shift();
  }

  /** 쌓인 소식을 모두 꺼낸다 */
  drain(): SimNote[] {
    const out = this.queue;
    this.queue = [];
    return out;
  }
}
