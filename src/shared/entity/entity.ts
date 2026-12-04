/**
 * Entity — 블록이 아닌, 월드를 돌아다니는 모든 것(NPC, 동물, 물고기 …)의 기본 클래스.
 *
 * 블록은 격자 칸이고 엔티티는 연속 좌표에서 움직이는 개체다. 위치·속도·방향·몸 크기(충돌 상자)를 가지고,
 * 매 틱 update 로 스스로 행동한다 (서버가 계산하고 클라이언트는 그리기만 한다).
 * 새 종류는 이 클래스를 상속하고 `defineEntityType` 으로 등록한다 (저장 불러오기에 쓰인다).
 * 그리는 방법은 클라이언트의 엔티티 모델(client/render/entities)이 따로 맡는다.
 */
import type { Sim } from '../sim';
import type { EntityBody } from './entityBody';

export interface EntitySnapshot {
  type: string;
  id: number;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  ship: number;
  /** 종류별 부가 값 */
  [extra: string]: unknown;
}

export interface EntityContext {
  sim: Sim;
  body: EntityBody;
}

export abstract class Entity {
  /** 종류 id (등록된 이름) */
  abstract readonly type: string;

  vx = 0;
  vy = 0;
  vz = 0;
  /** 지금 걷는 속력 (m/s). 걸음 애니메이션이 쓴다 */
  speed = 0;
  /** 몸에 대한 머리의 돌림 (rad) */
  headYaw = 0;
  /** 지금 하는 일의 몸짓 이름 ('none' | 'pull' | 'row' | 'steer' | 'aim' | 'swing' …) — 모델이 팔을 움직이는 데 쓴다 */
  action = 'none';
  /** 시선으로 조준할 수 있나 (발사체·찌 같은 것은 false) */
  pickable = true;
  /** 플레이어가 부딪히는 몸이 있나 (찌·그림자 같은 것은 false) */
  solid = true;
  /** 저장하는 엔티티인가 (찌 같은 잠깐 쓰는 것은 false) */
  persistent = true;
  /** true 가 되면 다음 틱에 월드에서 치워진다 */
  removed = false;
  /** 충돌 상자: 지름과 키 (m) */
  width = 0.6;
  height = 1.8;

  /** 공격이 맞는 범위(반지름, 키): 몸 상자보다 조금 넉넉해서 스치듯 빗나가지 않는다 */
  get hitRadius(): number {
    return this.width / 2 + 0.15;
  }
  get hitHeight(): number {
    return this.height + 0.1;
  }

  constructor(
    public id: number,
    public x: number,
    public y: number,
    public z: number,
    public yaw = 0,
    /** 0 이면 월드 좌표, 아니면 그 배의 로컬 좌표 */
    public ship = 0,
    public name = '',
  ) {}

  /** 한 틱 행동한다: 생각하고(방향 정하기) 움직인다 */
  abstract update(dt: number, ctx: EntityContext): void;

  snapshot(): EntitySnapshot {
    return { type: this.type, id: this.id, name: this.name, x: this.x, y: this.y, z: this.z, yaw: this.yaw, ship: this.ship };
  }

  /** 월드 좌표 (배 위에 있으면 배에서 변환) */
  worldPos(sim: Sim): { x: number; y: number; z: number } {
    if (!this.ship) return { x: this.x, y: this.y, z: this.z };
    const s = sim.getShip(this.ship);
    return s ? s.localToWorld(this.x, this.y, this.z, { x: 0, y: 0, z: 0 }) : { x: this.x, y: this.y, z: this.z };
  }
}
