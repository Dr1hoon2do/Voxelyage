/** 가방 화면이 게임에서 받는 것: 시뮬레이션, 플레이어, 서버 명령 보내기 */
import type { ClientCommand } from '../../shared/protocol';
import type { PlayerState } from '../../shared/player';
import type { Sim } from '../../shared/sim';

export interface InvContext {
  sim: Sim;
  player: PlayerState;
  /** 서버 명령 한 건 (sim.apply) */
  cmd(c: ClientCommand): { ok: boolean; text?: string };
  /** 앞 바닥으로 버릴 때의 방향 */
  dropDir(): [number, number];
  toast(text: string, kind?: string): void;
}

export const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
