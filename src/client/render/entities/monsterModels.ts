/**
 * 몬스터 모델: 몸 모양(blob, quad, biped, spider, giant)마다 하나씩 만들고, 크기와 색은 정의(monsterDefs)에서 읽는다.
 * 앞이 -z 로 만든 몸을 한 번에 돌려 담는다 (EntityViews 약속은 앞이 +z).
 */
import * as THREE from 'three';
import type { Entity } from '../../../shared/entity/entity';
import { Monster } from '../../../shared/entity/monster';
import { MONSTERS, type MonsterDef } from '../../../shared/entity/monsterDefs';
import type { EntityModel } from './entityModel';
import { GaitAnimator, Limb, Oscillator, hangLimb } from './gait';
import { disposePixels, pbox } from './pixelBox';

const EYE = 0xffe070;

function pivotAt(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

interface Pose { armL: number; armR: number; lean: number; crouch: number; lunge: number; squash: number; shrink: number; jit: number }
const NEUTRAL: Pose = { armL: 0, armR: 0, lean: 0, crouch: 0, lunge: 0, squash: 0, shrink: 1, jit: 0 };
const POSE_KEYS = Object.keys(NEUTRAL) as (keyof Pose)[];

export class MonsterModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly gait: GaitAnimator | null;
  private readonly body: THREE.Group;
  private readonly bob = new Oscillator(1.6, 0.05);
  private readonly blob: boolean;
  private readonly def: MonsterDef;
  /** 공격 몸짓에 쓰는 부위: 머리, 두 팔 (없으면 null) */
  private head: THREE.Group | null = null;
  private armL: THREE.Group | null = null;
  private armR: THREE.Group | null = null;
  private headZ = 0;
  private last = '';
  private cur: Pose = { ...NEUTRAL };
  private w = 0;
  private t0 = 0;

  constructor(e: Entity) {
    const d: MonsterDef = e instanceof Monster ? e.def : MONSTERS.slime;
    this.def = d;
    this.blob = d.shape === 'blob';
    const rig = new THREE.Group();
    rig.rotation.y = Math.PI;
    this.root.add(rig);
    this.body = new THREE.Group();
    rig.add(this.body);
    const limbs: Limb[] = [];
    const { width: w, height: h, color: c, accent: a } = d;
    const eyes = (parent: THREE.Object3D, x: number, y: number, z: number, s: number) => {
      pbox(parent, EYE, s, s, s * 0.5, x, y, z);
      pbox(parent, EYE, s, s, s * 0.5, -x, y, z);
    };
    switch (d.shape) {
      case 'blob':
        pbox(this.body, c, w, h * 0.85, w, 0, h * 0.42, 0);
        pbox(this.body, a, w * 0.5, h * 0.2, w * 0.1, 0, h * 0.7, -w * 0.5 - 0.01); // 반짝이는 윗부분
        eyes(this.body, w * 0.22, h * 0.55, -w * 0.5 - 0.02, w * 0.14);
        break;
      case 'quad': {
        pbox(this.body, c, w * 0.7, h * 0.45, h * 1.1, 0, h * 0.6, 0);
        pbox(this.body, a, w * 0.74, h * 0.15, h * 0.5, 0, h * 0.78, 0.1); // 등 줄무늬
        const head = pivotAt(this.body, 0, h * 0.7, -h * 0.55);
        this.head = head;
        this.headZ = head.position.z;
        pbox(head, c, w * 0.6, h * 0.4, h * 0.4, 0, 0, -h * 0.15);
        pbox(head, a, w * 0.3, h * 0.2, h * 0.2, 0, -h * 0.08, -h * 0.4);
        eyes(head, w * 0.2, h * 0.08, -h * 0.3, w * 0.08);
        const legs = (x: number, z: number, ph: number) => limbs.push(new Limb(hangLimb(this.body, a, w * 0.16, h * 0.4, w * 0.16, x, h * 0.4, z), ph));
        legs(w * 0.25, -h * 0.4, 0); legs(-w * 0.25, -h * 0.4, Math.PI); legs(w * 0.25, h * 0.4, Math.PI); legs(-w * 0.25, h * 0.4, 0);
        pbox(pivotAt(this.body, 0, h * 0.7, h * 0.55), c, w * 0.12, w * 0.12, h * 0.5, 0, -0.1, h * 0.2); // 꼬리
        break;
      }
      case 'spider': {
        pbox(this.body, c, w * 0.6, h * 0.6, w * 0.7, 0, h * 0.7, w * 0.2); // 배
        pbox(this.body, c, w * 0.4, h * 0.45, w * 0.35, 0, h * 0.65, -w * 0.25); // 머리가슴
        eyes(this.body, w * 0.1, h * 0.8, -w * 0.45, w * 0.07);
        pbox(this.body, a, w * 0.3, h * 0.2, w * 0.3, 0, h * 0.98, w * 0.25); // 등 무늬
        for (let i = 0; i < 4; i++)
          for (const s of [-1, 1]) {
            const leg = hangLimb(this.body, 0x1c1424, w * 0.08, h * 1.0, w * 0.08, s * w * 0.3, h * 0.8, -w * 0.3 + i * w * 0.2);
            leg.rotation.z = s * 0.7;
            limbs.push(new Limb(leg, (i % 2 ? Math.PI : 0) + (s > 0 ? 0 : Math.PI), 0.4));
          }
        break;
      }
      case 'giant': {
        pbox(this.body, c, w * 0.9, h * 0.38, w * 0.6, 0, h * 0.55, 0);
        pbox(this.body, a, w * 0.5, h * 0.12, w * 0.05, 0, h * 0.58, -w * 0.31); // 가슴의 빛
        const head = pivotAt(this.body, 0, h * 0.8, 0);
        this.head = head;
        pbox(head, c, w * 0.4, h * 0.2, w * 0.4, 0, h * 0.1, 0);
        eyes(head, w * 0.1, h * 0.12, -w * 0.21, w * 0.07);
        this.armL = hangLimb(this.body, c, w * 0.22, h * 0.45, w * 0.22, w * 0.56, h * 0.75, 0);
        this.armR = hangLimb(this.body, c, w * 0.22, h * 0.45, w * 0.22, -w * 0.56, h * 0.75, 0);
        limbs.push(new Limb(this.armL, Math.PI), new Limb(this.armR, 0));
        limbs.push(new Limb(hangLimb(this.body, c, w * 0.28, h * 0.36, w * 0.28, w * 0.22, h * 0.36, 0), 0));
        limbs.push(new Limb(hangLimb(this.body, c, w * 0.28, h * 0.36, w * 0.28, -w * 0.22, h * 0.36, 0), Math.PI));
        break;
      }
      default: {
        // biped
        pbox(this.body, c, w * 0.8, h * 0.36, w * 0.45, 0, h * 0.58, 0);
        pbox(this.body, a, w * 0.84, h * 0.08, w * 0.5, 0, h * 0.44, 0); // 허리띠
        const head = pivotAt(this.body, 0, h * 0.78, 0);
        this.head = head;
        pbox(head, c, w * 0.6, h * 0.2, w * 0.6, 0, h * 0.1, 0);
        pbox(head, a, w * 0.64, h * 0.05, w * 0.64, 0, h * 0.21, 0); // 머리띠 또는 투구 테두리
        eyes(head, w * 0.16, h * 0.12, -w * 0.31, w * 0.1);
        this.armL = hangLimb(this.body, c, w * 0.2, h * 0.36, w * 0.2, w * 0.5, h * 0.74, 0);
        this.armR = hangLimb(this.body, c, w * 0.2, h * 0.36, w * 0.2, -w * 0.5, h * 0.74, 0);
        limbs.push(new Limb(this.armL, Math.PI), new Limb(this.armR, 0));
        limbs.push(new Limb(hangLimb(this.body, a, w * 0.26, h * 0.4, w * 0.26, w * 0.2, h * 0.4, 0), 0));
        limbs.push(new Limb(hangLimb(this.body, a, w * 0.26, h * 0.4, w * 0.26, -w * 0.2, h * 0.4, 0), Math.PI));
      }
    }
    this.gait = limbs.length ? new GaitAnimator(limbs, { stride: Math.max(0.8, h * 0.9), maxSwing: 0.7, fullSpeed: Math.max(2, d.speed) }) : null;
  }

  update(e: Entity, dt: number, time: number): void {
    this.gait?.update(dt, e.speed);
    const t = time + e.id;
    const target = this.pose(e.action, time);
    // 목표 자세로 바로 꺾지 않고 부드럽게 따라간다: 들어갈 때는 빠르게, 풀릴 때는 천천히 원래 걸음으로 돌아온다
    const k = 1 - Math.exp(-dt * (target ? 24 : 7));
    const c = this.cur;
    const goal = target ?? NEUTRAL;
    for (const key of POSE_KEYS) c[key] += (goal[key] - c[key]) * k;
    this.w += ((target ? 1 : 0) - this.w) * k;
    const idle = this.bob.at(t) * (this.blob ? 3 : 0.6) * (1 - this.w);
    const squash = c.squash + idle;
    const sy = Math.max(0.15, 1 + squash - c.crouch);
    const sxz = Math.max(0.05, (1 - squash * 0.6) * c.shrink);
    this.body.scale.set(sxz, sy, sxz);
    this.body.rotation.x = -c.lean;
    this.body.position.x = c.jit * Math.sin(time * 70);
    if (this.head) this.head.position.z = this.headZ - c.lunge * 0.5 * this.def.width;
    // 팔은 걸음 흔들림에서 공격 자세로 섞는다 (+ 는 위로 들어 올림: 1.57 이 앞으로 뻗음, 2.8 이 머리 위)
    if (this.armR) this.armR.rotation.x += (c.armR - this.armR.rotation.x) * this.w;
    if (this.armL) this.armL.rotation.x += (c.armL - this.armL.rotation.x) * this.w;
  }

  /** 공격 몸짓: "종류:단계" 와 그 단계가 시작된 뒤 지난 시간으로 자세를 정한다. 공격 중이 아니면 null */
  private pose(action: string, time: number): Pose | null {
    if (action === 'none') {
      this.last = '';
      return null;
    }
    if (action !== this.last) {
      this.last = action;
      this.t0 = time;
    }
    const [kind, ph] = action.split(':');
    const a = this.def.attacks.find((x) => x.kind === kind);
    if (!a) return null;
    const dur = Math.max(0.05, ph === 'wind' ? a.wind : ph === 'act' ? a.act : a.rec);
    const p = Math.max(0, Math.min(1, (time - this.t0) / dur));
    // up: 힘을 모은 정도(준비에서 1 로 오르고, 실행에서 풀린다), go: 내지른 정도(실행에서 1, 마무리에서 풀린다)
    const e = p * p * (3 - 2 * p);
    const up = ph === 'wind' ? e : ph === 'act' ? Math.max(0, 1 - p * 3) : 0;
    const go = ph === 'wind' ? 0 : ph === 'act' ? Math.min(1, p * 4) : 1 - e;
    const z: Pose = { ...NEUTRAL };
    switch (kind) {
      case 'swing':
        z.armR = 2.7 * up + 0.7 * go; z.armL = 0.4 * up; z.lean = -0.25 * up + 0.35 * go;
        break;
      case 'thrust':
        z.armR = -0.9 * up + 1.57 * go; z.lean = -0.2 * up + 0.3 * go; z.lunge = go;
        break;
      case 'bite':
        z.lunge = go; z.lean = 0.25 * go; z.crouch = 0.1 * up;
        break;
      case 'leap':
        z.crouch = 0.35 * up; z.squash = ph === 'act' ? 0.3 : 0; z.lean = 0.3 * up;
        break;
      case 'charge':
        z.crouch = 0.1 * up; z.lean = 0.45 * Math.max(up, go); z.jit = 0.05 * up;
        break;
      case 'slam':
        z.armR = z.armL = 2.8 * up + 0.5 * go; z.crouch = 0.2 * go; z.lean = -0.2 * up + 0.4 * go;
        break;
      case 'throw': case 'rip':
        z.armR = z.armL = 2.7 * up + 1.2 * go; z.lean = -0.3 * up + 0.3 * go;
        break;
      case 'meteor': case 'summon':
        z.armR = z.armL = 2.8 * (ph === 'rec' ? 1 - p : 1) * (ph === 'wind' ? p : 1); z.lean = -0.15;
        break;
      case 'shoot': case 'fan':
        z.armR = 1.57 * Math.max(up, go); z.armL = 1.3 * Math.max(up, go); z.lean = 0.1 * go;
        break;
      case 'blink':
        z.shrink = ph === 'wind' ? Math.max(0.05, 1 - p * 0.95) : ph === 'act' ? Math.max(0.05, p) : 1;
        break;
    }
    return z;
  }

  dispose(): void {
    disposePixels(this.root);
  }
}
