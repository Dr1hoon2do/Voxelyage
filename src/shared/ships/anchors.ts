/**
 * 닻 데이터. 구조물에 로프로 매인 무거운 몸체의 상태만 가진다 (움직임은 물리 엔진: physics/anchorBodies.ts).
 */
export interface Anchor {
  id: number;
  /** 매인 구조물 id */
  ship: number;
  /** 구조물 로컬 좌표의 로프 고정점 (블록 좌표계) */
  lx: number;
  ly: number;
  lz: number;
  /** 로프 최대 길이 (m) */
  length: number;
  /** 올리는 중: 줄이 줄어들며 닻이 끌려 올라온다 (저장하지 않는다) */
  hoisting?: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface AnchorSnapshot {
  id: number;
  ship: number;
  lx: number;
  ly: number;
  lz: number;
  length: number;
  x: number;
  y: number;
  z: number;
}
