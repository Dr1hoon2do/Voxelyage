/**
 * HumanoidModel — 사람 모양 엔티티(NPC, 선원)의 모델: 도트 상자(머리 8, 몸통 8x12x4, 팔다리 4x12x4 도트)가 관절로 이어져 움직인다.
 * 걸을 때 다리와 팔이 엇갈려 흔들리고 몸이 오르내리며, 서 있을 때는 숨 쉬듯 흔들린다. 머리는 엔티티의 headYaw 를 따라간다.
 * 색과 복장은 NPC 종류 정의와 선원의 편(look)에서 온다: 눈, 입, 모자, 띠, 단추는 작은 도트 상자를 얹어 그린다.
 * 모델은 도트 단위로 만들고 높이 32 도트가 1.8 m 가 되게 줄여 쓴다. 얹는 상자는 DECAL 만큼 띄워 깜빡임을 막는다.
 */
import * as THREE from 'three';
import type { Entity } from '../../../shared/entity/entity';
import { NPC_KINDS } from '../../../shared/npc/kinds';
import { Npc } from '../../../shared/npc/npc';
import { CrewMember, type CrewLook } from '../../../shared/entity/crewMember';
import type { EntityModel } from './entityModel';
import { GaitAnimator, Limb } from './gait';
import { LivingEntity } from '../../../shared/entity/livingEntity';
import { DECAL, disposePixels, pbox } from './pixelBox';
import type { Sim } from '../../../shared/sim';

/** 도트 하나의 길이: 몸 전체 32 도트가 1.8 m */
const S = 1.8 / 32;
/** 덧입는 상자를 도트 단위로 띄우는 거리 */
const D = DECAL / S;

const sh = (c: number, k: number): number => {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return (f((c >> 16) & 255) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
};

/** 상자 하나 (도트 단위 위치·크기) */
const px = (parent: THREE.Object3D, color: number, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh => pbox(parent, color, w, h, d, x, y, z, true);

/** 관절: 위쪽 끝을 축으로 돌도록, 안쪽 상자를 아래로 늘어뜨린 그룹 */
function limb(parent: THREE.Object3D, color: number, w: number, h: number, d: number, x: number, y: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, 0);
  px(g, color, w, h, d, 0, -h / 2, 0);
  parent.add(g);
  return g;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const RED = new THREE.Color(1, 0.15, 0.1);

export class HumanoidModel implements EntityModel {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly legL: THREE.Group;
  private readonly legR: THREE.Group;
  private readonly armL: THREE.Group;
  private readonly armR: THREE.Group;
  private readonly legGait: GaitAnimator;
  private readonly armGait: GaitAnimator;
  private readonly seed: number;
  /** 일하는 몸짓의 강도 0~1 (부드럽게) */
  private work = 0;
  private workPhase = 0;

  constructor(e: Entity, lookOverride?: CrewLook) {
    const look: CrewLook = lookOverride ?? (e instanceof Npc ? NPC_KINDS[e.kind]?.look : e instanceof CrewMember ? e.look : undefined) ?? { skin: 0xd9a37a, shirt: 0x888888, pants: 0x444444 };
    this.seed = e.id;
    const body = this.body;
    body.scale.setScalar(S);
    this.root.add(body);
    const style = look.style ?? 'plain';
    const bootColor = style === 'navy' ? 0x16161c : sh(look.pants, 0.5);

    // 다리: 엉덩이(y 12)에서 4x12x4, 아래 3 도트는 장화
    this.legL = limb(body, look.pants, 4, 12, 4, -2, 12);
    this.legR = limb(body, look.pants, 4, 12, 4, 2, 12);
    for (const leg of [this.legL, this.legR]) px(leg, bootColor, 4 + D, 3, 4 + D, 0, -10.5, 0);
    // 몸통
    px(body, look.shirt, 8, 12, 4, 0, 18, 0);
    this.dressTorso(body, look, style);
    // 팔: 어깨(y 24)에서 4x12x4, 위 8 도트는 소매, 아래 4 도트는 손
    this.armL = this.arm(body, look, -6);
    this.armR = this.arm(body, look, 6);
    // 머리
    this.head.position.set(0, 24, 0);
    px(this.head, look.skin, 8, 8, 8, 0, 4, 0);
    this.face(this.head, look);
    this.hat(this.head, look, style);
    body.add(this.head);
    // 걸음은 gait.ts 의 애니메이터가 맡는다: 다리는 엇갈리게, 팔은 다리와 반대로
    const gait = { stride: 1.0, maxSwing: 0.75, fullSpeed: 1.1 };
    this.legGait = new GaitAnimator([new Limb(this.legL, 0), new Limb(this.legR, Math.PI)], gait);
    this.armGait = new GaitAnimator([new Limb(this.armL, Math.PI, 0.8), new Limb(this.armR, 0, 0.8)], gait);
  }

  private arm(body: THREE.Object3D, look: CrewLook, x: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, 24, 0);
    px(g, look.shirt, 4, 8, 4, 0, -4, 0); // 소매
    px(g, look.skin, 4, 4, 4, 0, -10, 0); // 손
    px(g, sh(look.shirt, 0.8), 4 + D, 1, 4 + D, 0, -8.5, 0); // 소매 끝단
    body.add(g);
    return g;
  }

  /** 눈, 코, 입, 머리카락: 얼굴은 +z 쪽 */
  private face(head: THREE.Object3D, look: CrewLook): void {
    const hair = look.hair ?? 0x2a1d14;
    px(head, hair, 8 + D, 2, 8 + D, 0, 7.2, 0); // 윗머리
    px(head, hair, 8 + D, 6, 1, 0, 4, -4 - D / 2); // 뒷머리
    px(head, hair, 1, 3, 8 + D, -4 - D / 2, 6.5, 0); // 옆머리
    px(head, hair, 1, 3, 8 + D, 4 + D / 2, 6.5, 0);
    for (const sx of [-2, 2]) {
      px(head, 0xf4f4f0, 2, 1.4, 0.3, sx, 4.6, 4 + D / 2); // 눈
      px(head, 0x1a1a22, 1, 1.4, 0.3, sx + (sx < 0 ? 0.5 : -0.5), 4.6, 4 + D); // 눈동자
    }
    px(head, sh(look.skin, 0.82), 1, 1, 0.8, 0, 3.2, 4 + D); // 코
    px(head, sh(look.skin, 0.62), 3, 0.8, 0.3, 0, 1.6, 4 + D / 2); // 입
  }

  /** 복장: 편에 따라 몸통에 띠, 줄무늬, 단추, 앞치마를 얹는다 */
  private dressTorso(body: THREE.Object3D, look: CrewLook, style: string): void {
    const f = 4 + D, w = 8 + D; // 앞면 z, 몸통 폭
    const belt = (c: number) => {
      px(body, c, w, 1.6, 4 + D, 0, 13.2, 0);
      px(body, 0xd8b440, 1.6, 1.6, 0.4, 0, 13.2, f); // 버클
    };
    switch (style) {
      case 'pirate':
        for (const y of [16.5, 19.5, 22.5]) px(body, sh(look.shirt, 0.62), w, 1.1, 4 + D, 0, y, 0); // 줄무늬
        belt(0x1a1a1e);
        px(body, 0xece8da, 2, 2, 0.3, 0, 20, f + 0.2); // 해골 단추 자리
        break;
      case 'pirate_n':
        px(body, 0x4a3422, 3, 8, 4 + D, -2.6, 19.5, 0); // 조끼 양쪽
        px(body, 0x4a3422, 3, 8, 4 + D, 2.6, 19.5, 0);
        belt(0x2e2218);
        break;
      case 'navy':
        px(body, 0xf2f2f6, 1, 9, 0.3, -1.6, 19, f); // 하얀 가슴띠
        px(body, 0xf2f2f6, 1, 9, 0.3, 1.6, 19, f);
        for (const y of [22, 19, 16]) px(body, 0xd8b440, 1, 1, 0.4, 0, y, f + 0.1); // 금단추
        px(body, 0xf2f2f6, w, 1.2, 4 + D, 0, 12.8, 0); // 흰 허리띠
        break;
      case 'merchant':
        px(body, 0x6a4a2a, 6, 8, 0.4, 0, 17, f); // 앞치마
        belt(0x4a3322);
        break;
      case 'guild':
        px(body, 0xd9b24a, 1.2, 10, 0.3, -2, 18.5, f); // 금빛 어깨띠
        px(body, 0xd9b24a, 1.2, 10, 0.3, 2, 18.5, f);
        belt(0x2a1a14);
        break;
      case 'smith':
        px(body, 0x3a3030, 7, 10, 0.4, 0, 16.5, f); // 가죽 앞치마
        belt(0x1a1a1a);
        break;
      case 'crew':
        belt(0x3a2a1c);
        px(body, sh(look.shirt, 1.25), 8, 1, 0.3, 0, 22.5, f); // 옷깃
        break;
      default:
        belt(sh(look.pants, 0.7));
    }
  }

  /** 모자: 해적 삼각모(해골), 중립 해적 두건, 해군 모자, 상인 밀짚모자, 선원 빨간 모자 */
  private hat(head: THREE.Object3D, look: CrewLook, style: string): void {
    const c = look.hat;
    if (c === undefined) return;
    switch (style) {
      case 'pirate':
        px(head, c, 14, 1, 14, 0, 8.6, 0); // 챙
        px(head, c, 9, 3, 9, 0, 10.6, 0); // 꼭대기
        px(head, 0xece8da, 3, 2, 0.3, 0, 10.6, 4.5 + D); // 해골 무늬
        px(head, c, 1, 1, 0.4, -1, 10.6, 4.7 + D);
        px(head, c, 1, 1, 0.4, 1, 10.6, 4.7 + D);
        break;
      case 'pirate_n':
        px(head, c, 8 + 2 * D, 1.8, 8 + 2 * D, 0, 7, 0); // 두건
        px(head, sh(c, 0.7), 2, 2, 1.4, 3.6, 6, -4.8); // 매듭
        break;
      case 'navy':
        px(head, c, 9, 2.6, 9, 0, 9.4, 0); // 모자 윗부분
        px(head, 0x2f5fb0, 9.4, 1, 9.4, 0, 8.2, 0); // 푸른 띠
        px(head, 0x16161c, 8, 0.6, 3, 0, 8.4, 5.5); // 챙
        px(head, 0xd8b440, 1.6, 1.4, 0.4, 0, 9, 4.7 + D); // 휘장
        break;
      case 'merchant':
        px(head, c, 15, 0.8, 15, 0, 8.4, 0); // 넓은 챙
        px(head, c, 9, 3, 9, 0, 10, 0);
        px(head, sh(c, 0.62), 9.2, 0.8, 9.2, 0, 8.9, 0); // 띠
        break;
      default:
        px(head, c, 9, 2.4, 9, 0, 9, 0); // 모자
        px(head, sh(c, 0.7), 9, 0.6, 3, 0, 8.2, 5.5); // 챙
    }
  }

  update(e: Entity, dt: number, time: number, sim: Sim): void {
    // 걸음: 걷는 속력에 맞춰 다리와 팔이 엇갈려 흔들린다 (일하는 중에는 팔을 건드리지 않는다)
    this.legGait.update(dt, e.speed);
    const walking = this.legGait.level;
    const acting = e.action !== 'none' && walking < 0.3;
    if (!acting && this.work < 0.05) this.armGait.update(dt, e.speed);
    const idle = Math.sin(time * 1.5 + this.seed) * (1 - walking);
    this.armL.rotation.z = -0.04 - idle * 0.015;
    this.armR.rotation.z = 0.04 + idle * 0.015;
    // 일하는 몸짓: 줄 당기기(팔을 위로 번갈아 끌어내림), 노 젓기(두 팔을 함께 앞뒤로), 조타(두 팔을 앞으로 내밀어 쥠)
    this.work += ((acting ? 1 : 0) - this.work) * Math.min(1, dt * 8);
    this.workPhase += dt * (e.action === 'row' ? 3.2 : 5);
    if (this.work > 0.02) {
      const w = this.work;
      let al = this.armL.rotation.x, ar = this.armR.rotation.x;
      if (e.action === 'pull') {
        al = lerp(al, -2.4 + Math.sin(this.workPhase) * 0.5, w);
        ar = lerp(ar, -2.4 - Math.sin(this.workPhase) * 0.5, w);
      } else if (e.action === 'row') {
        const r = -1.1 + Math.sin(this.workPhase) * 0.8;
        al = lerp(al, r, w);
        ar = lerp(ar, r, w);
      } else if (e.action === 'steer') {
        al = lerp(al, -1.2, w);
        ar = lerp(ar, -1.2, w);
      } else if (e.action === 'aim') {
        al = lerp(al, -1.5, w);
        ar = lerp(ar, -1.5, w);
      }
      this.armL.rotation.x = al;
      this.armR.rotation.x = ar;
    }
    // 몸: 걸음마다 오르내리고, 서 있을 때는 숨 쉰다 (몸 그룹의 위치는 부모 단위인 칸)
    this.body.position.y = Math.abs(Math.sin(this.legGait.phase)) * 0.05 * walking + Math.sin(time * 1.8 + this.seed) * 0.01 * (1 - walking);
    this.body.rotation.z = Math.sin(this.legGait.phase) * 0.03 * walking;
    // 맞으면 잠깐 붉게 번쩍인다
    const hurt = e instanceof LivingEntity ? Math.max(0, 1 - (sim.time - e.hurtAt) / 0.3) : 0;
    this.tintHurt(hurt);
    // 머리: 눈에 띈 플레이어를 따라간다
    this.head.rotation.y += (e.headYaw - this.head.rotation.y) * Math.min(1, dt * 10);
  }

  private tinted: { mesh: THREE.Mesh; base: THREE.Color }[] | null = null;
  private lastHurt = 0;

  private tintHurt(f: number): void {
    if (f === 0 && this.lastHurt === 0) return;
    this.lastHurt = f;
    if (!this.tinted) {
      this.tinted = [];
      this.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) this.tinted!.push({ mesh: m, base: (m.material as THREE.MeshBasicMaterial).color.clone() });
      });
    }
    for (const t of this.tinted) (t.mesh.material as THREE.MeshBasicMaterial).color.copy(t.base).lerp(RED, f * 0.75);
  }

  dispose(): void {
    disposePixels(this.root);
  }
}
