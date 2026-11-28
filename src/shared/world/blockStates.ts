/**
 * 블록 상태: 내용물이 있는 설치 블록(화덕, 건조대, 물통 …)의 데이터와 정의.
 *
 * 상태는 블록이 있는 World(월드 또는 선박 몸체)에 칸 좌표로 붙어 있다. 땅의 블록이 배로 조립되거나 잔해가 되거나 굳을 때
 * 블록 피해와 같이 따라간다 (World.moveState). 정의(BlockStateDef)는 어떤 블록이 어떤 칸(slot)을 가지는지, 무엇을
 * 받는지, 얼마나 담는지(질량 kg)를 선언한다. 데이터는 content/blockStates.ts 에 있다.
 */
import { BLOCK_BASE } from './blocks';

/** 칸의 내용물: 아이템 키 → 개수 (인벤토리와 같은 형식) */
export type SlotContents = Record<number, number>;

export interface BlockState {
  /** 이 상태를 만든 블록(기준 id). 칸의 블록이 바뀌면 낡은 상태로 보고 버린다 */
  kind: number;
  slots: Record<string, SlotContents>;
  /** 타이머 등 시스템이 쓰는 값 (게임 시간 초) */
  timers?: Record<string, number>;
}

export interface SlotDef {
  name: string;
  label: string;
  /** 담을 수 있는 질량 (kg) */
  capacity: number;
  /** 이 기본 아이템 id 를 받는가 (용도에 맞는 재료만 들어간다) */
  accepts(item: number): boolean;
}

export interface BlockStateDef {
  block: number;
  title: string;
  slots: SlotDef[];
}

const DEFS: Record<number, BlockStateDef> = {};

export function defineBlockState(def: BlockStateDef): void {
  DEFS[def.block] = def;
}

/** 이 블록(방향 변형 포함)의 상태 정의. 상태가 없는 블록이면 undefined */
export const blockStateDef = (blockId: number): BlockStateDef | undefined => DEFS[BLOCK_BASE[blockId]];

export const newBlockState = (def: BlockStateDef): BlockState => ({
  kind: def.block,
  slots: Object.fromEntries(def.slots.map((s) => [s.name, {}])),
});

export interface BlockStateSnapshot {
  x: number;
  y: number;
  z: number;
  state: BlockState;
}
