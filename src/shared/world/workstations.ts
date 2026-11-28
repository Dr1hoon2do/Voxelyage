/**
 * 작업대(작동하는 설치 블록): 상태(BlockState)를 가진 블록 중 시간이 흐르며 스스로 움직이거나(불, 물 모으기)
 * 사용자가 누르는 동작(불 붙이기)이 있는 것. 블록마다 defineWorkstation 한 번으로 선언한다 (content/workstations.ts).
 * 시스템(systems/blockStates.ts)이 월드와 배 위의 모든 상태를 돌며 update 를 부르고, 창에 상태 글과 동작 단추를 보여 준다.
 */
import { BLOCK_BASE } from './blocks';
import type { BlockState } from './blockStates';
import type { PlayerState } from '../player';
import type { Ship } from '../ships/ship';
import type { Sim } from '../sim';
import type { World } from './world';

export interface WorkCtx {
  sim: Sim;
  body: World;
  ship?: Ship;
  x: number;
  y: number;
  z: number;
  state: BlockState;
  /** 이번 틱의 게임 시간 (초). 실제 1초 = 하루 길이에 따라 86400 / dayLength 게임 초 */
  gs: number;
  /** 이번 틱의 실제 시간 (초) */
  dt: number;
}

export interface WorkAction {
  id: string;
  label: string;
  /** 지금 할 수 있나. 못 하면 이유를 돌려준다 (단추가 흐려지고 이유가 보인다) */
  can?(c: WorkCtx, p: PlayerState): string | null;
  /** 한다. 결과 글을 돌려준다 */
  run(c: WorkCtx, p: PlayerState): string;
}

export interface Workstation {
  block: number;
  update?(c: WorkCtx): void;
  /** 창 위쪽에 보이는 상태 글 */
  status?(c: WorkCtx): string;
  actions?: WorkAction[];
}

const STATIONS: Record<number, Workstation> = {};

export function defineWorkstation(w: Workstation): void {
  STATIONS[w.block] = w;
}

export const workstationOf = (blockId: number): Workstation | undefined => STATIONS[BLOCK_BASE[blockId]];
