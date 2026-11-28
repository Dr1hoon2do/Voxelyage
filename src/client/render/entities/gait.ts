/**
 * 몸짓 관리: 걸음, 파닥임, 꼬리 흔들기 같은 반복 동작을 모델에서 떼어 한곳에서 다룬다.
 *
 *  Limb          관절 하나: 피벗(관절 자리에 둔 Group)과 걸음 위상. 팔다리 메시는 피벗 아래에 매달려 피벗이 돌면 관절을 축으로 움직인다.
 *  GaitAnimator  걷는 다리들: 움직인 거리에 맞춰 위상을 돌리고(발이 땅에서 미끄러지지 않는다), 멈추면 천천히 제자리로 돌아온다.
 *  Oscillator    시간에 따른 흔들림 한 개: 꼬리, 날개, 머리 쪼기 …
 *
 * 모델의 좌표 약속: 모델은 앞이 +z 인 상태로 EntityViews 에 넘긴다(EntityViews 가 방향을 맞춘다).
 * 팔다리 축은 x 축 회전이다. 위쪽 끝(관절)을 축으로 하고, 양의 회전은 발끝을 뒤(-z)로 보낸다.
 */
import * as THREE from 'three';

/** 관절 하나. pivot 은 몸에 붙는 자리(엉덩이, 어깨)에 둔 Group */
export class Limb {
  constructor(
    readonly pivot: THREE.Object3D,
    /** 걸음 위상(라디안): 서로 엇갈리게 걸으려면 π 만큼 다르게 */
    readonly phase = 0,
    /** 흔들림 배율 */
    readonly amp = 1,
  ) {}
}

export interface GaitOptions {
  /** 한 걸음 주기(두 발이 한 번씩 나감)에 나아가는 거리 (m) */
  stride: number;
  /** 최대로 휘두르는 각도 (rad) */
  maxSwing: number;
  /** 이 속력(m/s)이면 최대로 휘두른다 */
  fullSpeed: number;
}

export class GaitAnimator {
  private phase_ = 0;
  private level_ = 0;

  /** 지금 걸음 주기의 위상(rad)과 걸음 정도(0~1): 몸이 오르내리는 것처럼 걸음에 맞추는 다른 몸짓이 읽는다 */
  get phase(): number {
    return this.phase_;
  }
  get level(): number {
    return this.level_;
  }

  constructor(
    private readonly limbs: readonly Limb[],
    private readonly o: GaitOptions,
  ) {}

  /** 프레임마다: speed 는 엔티티의 지금 속력 */
  update(dt: number, speed: number): void {
    this.phase_ = (this.phase_ + (speed / this.o.stride) * dt * Math.PI * 2) % (Math.PI * 2);
    const k = Math.min(1, speed / this.o.fullSpeed);
    this.level_ += (k - this.level_) * Math.min(1, dt * 8);
    const follow = Math.min(1, dt * 14);
    for (const l of this.limbs) {
      const target = Math.sin(this.phase_ + l.phase) * this.o.maxSwing * l.amp * k;
      l.pivot.rotation.x += (target - l.pivot.rotation.x) * follow;
    }
  }
}

/** 시간에 따라 sin 으로 흔들리는 값 하나 */
export class Oscillator {
  constructor(
    private readonly freq: number,
    private readonly amp: number,
    private readonly phase = 0,
  ) {}

  /** time 은 초. speedUp 이면 그만큼 빨리 흔들린다 */
  at(time: number, speedUp = 1): number {
    return Math.sin(time * this.freq * speedUp + this.phase) * this.amp;
  }
}

/** 관절 자리(x,y,z)에 피벗을 만들고, 그 아래로 길이 h 의 팔다리 상자를 매단다. 반환: 피벗 */
export function hangLimb(parent: THREE.Object3D, color: number, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(x, y, z);
  const m = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color }));
  m.scale.set(w, h, d);
  m.position.set(0, -h / 2, 0); // 위쪽 끝이 관절
  pivot.add(m);
  parent.add(pivot);
  return pivot;
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
