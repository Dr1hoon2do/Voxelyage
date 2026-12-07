import type { OrdersSnapshot } from '../ships/shipOrders';
/**
 * 멀티플레이 메시지. 호스트(방장 브라우저)가 시뮬레이션을 돌리고, 접속자는 입력과 명령만 보내고 상태를 받는다.
 * 모든 값은 JSON(codec.ts)으로 직렬화된다.
 */
import type { PlayerInput, PlayerState } from '../player';
import type { ClientCommand, CommandResult } from '../protocol';
import type { SimSnapshot } from '../sim';
import type { ShipSnapshot } from '../ships/ship';
import type { EntitySnapshot } from '../entity/entity';
import type { DropSnapshot } from '../gameplay/drops';
import type { AnchorSnapshot } from '../ships/anchors';
import type { ItemInstanceSnapshot } from '../gameplay/itemInstances';
import type { Inventory } from '../gameplay/items';
import type { SimNote } from '../systems/events';
import type { RoomRules } from '../room';
import type { SimFx } from '../systems/effects';
import type { BlockStateSnapshot } from '../world/blockStates';
import type { SkillState } from '../skills/skillDefs';

/** 메시지 형식이 바뀌면 올린다. 다르면 접속을 막고 새로 고침을 안내한다 */
export const NET_VERSION = 1;

export type { RoomRules };

/* ---------- 접속자 → 호스트 ---------- */
export type ClientMsg =
  | { t: 'hello'; net: number; build: string; nick: string }
  /** verifier 는 새 계정일 때만 (비밀번호로 만든 검증값) */
  | { t: 'auth'; proof: string; verifier?: string }
  /** seq: 접속자가 매기는 입력 번호. 호스트가 처리한 마지막 번호를 상태에 실어 돌려준다 */
  | { t: 'ping' }
  | { t: 'input'; input: PlayerInput; yaw: number; pitch: number; seq: number }
  | { t: 'cmd'; id: number; cmd: ClientCommand }
  /** 채팅: 호스트가 보낸 사람 이름을 붙여 모두에게 돌려준다 */
  | { t: 'chat'; text: string };

/* ---------- 호스트 → 접속자 ---------- */
export interface NetShip {
  id: number;
  pos: number[];
  q: number[];
  v: number[];
  w: number[];
  steer: number;
  /** 노 젓는 명령, 바퀴 회전각 (화면용) */
  oc: number[];
  ws: number[];
  sg: { c: [number, number, number]; set: number; trim: number }[];
}

export interface StateMsg {
  t: 'state';
  tick: number;
  time: number;
  players: PlayerState[];
  /** 지금 접속해 있는 플레이어 id -> 닉네임 (방장 포함). 화면은 이 사람들만 그린다 */
  names: Record<number, string>;
  /** 플레이어 id -> 손에 든 아이템 키 (남이 든 것을 그릴 때 쓴다) */
  held: Record<number, number>;
  /** 움직임이 바뀐 배만 (가까운 배 중에서) */
  ships: NetShip[];
  /** 가까이 있는 배 전체의 id: 여기 없는 배는 접속자가 지운다 */
  shipIds: number[];
  /** 장전된 대포 (바뀌었을 때만) */
  cannons?: string[];
  /** 크리에이티브 날씨 고정 (바뀌었을 때만, 자동이면 null) */
  weather?: 'clear' | 'cloudy' | 'rain' | 'storm' | null;
  /** 가까운 배의 선원 지침 (바뀐 것만) */
  orders?: OrdersSnapshot[];
  /** 접속자가 아직 모르는 선박의 전체 (새로 생긴 배) */
  shipsFull: ShipSnapshot[];
  /** 가까이 있는 엔티티 중 새로 생기거나 바뀐 것만 */
  entities: EntitySnapshot[];
  /** 접속자가 갖고 있다가 지워야 하는 엔티티 id (없어졌거나 멀어진 것) */
  entGone: number[];
  nextEntityId: number;
  drops: DropSnapshot[];
  anchors: AnchorSnapshot[];
  /** 바뀐 블록: ship 0 이 월드, 아니면 그 배의 칸 */
  blocks: { s: number; x: number; y: number; z: number; id: number }[];
  /** 바뀐 블록 피해(균열): ship 0 이 월드, v 는 누적 피해 (남이 캐는 균열도 보이게 한다) */
  dmg?: { s: number; x: number; y: number; z: number; v: number }[];
  /** 내 숙련 (바뀌었을 때만) */
  skills?: Record<string, SkillState>;
  /** 내 인벤토리와 개별 아이템 (바뀌었을 때만) */
  inv?: ReturnType<Inventory['snapshot']>;
  items?: ItemInstanceSnapshot[];
  /** 호스트가 이번에 실제로 처리한 내 마지막 입력 번호 (입력이 비어 되풀이한 틱이면 -1) */
  ack: number;
  notes: SimNote[];
  /** 순간 효과(폭발, 총구 불꽃, 타격 …) */
  fx: SimFx[];
  /** 월드의 내용물 있는 블록(화덕, 보관함)의 상태: 바뀌었을 때만 */
  states?: BlockStateSnapshot[];
  /** 배 위의 내용물 있는 블록의 상태: 바뀐 배만 */
  shipStates?: { id: number; states: BlockStateSnapshot[] }[];
}

export type HostMsg =
  /** 접속하자마자 호스트가 보내는 방 소개: 이 서버(세계)를 알아보는 데 쓴다 */
  | { t: 'info'; world: string; name: string; rules: RoomRules }
  | { t: 'challenge'; salt: string; nonce: string; isNew: boolean; rules: RoomRules }
  | { t: 'welcome'; playerId: number; snapshot: SimSnapshot; chunks: [number, Uint8Array][]; rules: RoomRules; names: Record<number, string> }
  | { t: 'reject'; reason: 'version' | 'nick' | 'full' | 'online' | 'password' | 'protocol' }
  | { t: 'cmdResult'; id: number; result: CommandResult }
  | { t: 'chat'; from: string; text: string }
  | { t: 'pvp'; on: boolean }
  | StateMsg;

/** 상대에게서 이만큼(ms) 아무것도 안 오면 연결이 끊긴 것으로 본다 (접속자와 방장 모두) */
export const NET_TIMEOUT_MS = 5000;
