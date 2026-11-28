/**
 * HumanoidModel — 사람 모양 엔티티(NPC)의 모델: 복셀 상자로 만든 몸통·머리·팔·다리가 관절로 이어져 움직인다.
 * 걸을 때 다리와 팔이 엇갈려 흔들리고 몸이 오르내리며, 서 있을 때는 숨 쉬듯 흔들린다. 머리는 엔티티의 headYaw 를 따라간다.
 * 색은 NPC 종류 정의(look)에서 온다.
 */
import * as THREE from 'three';
import type { Entity } from '../../../shared/entity/entity';
import { NPC_KINDS } from '../../../shared/npc/kinds';
import { Npc } from '../../../shared/npc/npc';
import { CrewMember } from '../../../shared/entity/crewMember';
import type { EntityModel } from './entityModel';
import { GaitAnimator, Limb } from './gait';
import { LivingEntity } from '../../../shared/entity/livingEntity';
import type { Sim } from '../../../shared/sim';

const BOX = new THREE.BoxGeometry(1, 1, 1);

function box(parent: THREE.Object3D, color: number, sx: number, sy: number, sz: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(BOX, new THREE.MeshBasicMaterial({ color }));
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

/** 관절: 위쪽 끝을 축으로 돌도록, 안쪽 상자를 아래로 늘어뜨린 그룹 */
function limb(parent: THREE.Object3D, color: number, w: number, h: number, d: number, x: number, y: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, 0);
  box(g, color, w, h, d, 0, -h / 2, 0);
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

  constructor(e: Entity) {
    const look = (e instanceof Npc ? NPC_KINDS[e.kind]?.look : e instanceof CrewMember ? e.look : undefined) ?? { skin: 0xd9a37a, shirt: 0x888888, pants: 0x444444 };
    this.seed = e.id;
    const body = this.body;
    this.root.add(body);
    this.legL = limb(body, look.pants, 0.22, 0.75, 0.26, -0.13, 0.75);
    this.legR = limb(body, look.pants, 0.22, 0.75, 0.26, 0.13, 0.75);
    box(body, look.shirt, 0.5, 0.6, 0.28, 0, 1.05, 0);
    this.armL = limb(body, look.shirt, 0.16, 0.58, 0.18, -0.33, 1.34);
    this.armR = limb(body, look.shirt, 0.16, 0.58, 0.18, 0.33, 1.34);
    box(this.armL, look.skin, 0.15, 0.12, 0.17, 0, -0.62, 0); // 손
    box(this.armR, look.skin, 0.15, 0.12, 0.17, 0, -0.62, 0);
    const head = this.head;
    head.position.set(0, 1.35, 0); // 목
    box(head, look.skin, 0.32, 0.32, 0.32, 0, 0.17, 0);
    box(head, 0x2a1d14, 0.34, 0.1, 0.34, 0, 0.3, -0.01); // 머리카락
    box(head, 0x1a1a1a, 0.05, 0.05, 0.02, -0.07, 0.19, 0.165); // 눈
    box(head, 0x1a1a1a, 0.05, 0.05, 0.02, 0.07, 0.19, 0.165);
    if (look.hat !== undefined) {
      box(head, look.hat, 0.5, 0.05, 0.5, 0, 0.36, 0);
      box(head, look.hat, 0.32, 0.14, 0.32, 0, 0.44, 0);
    }
    body.add(head);
    // 걸음은 gait.ts 의 애니메이터가 맡는다: 다리는 엇갈리게, 팔은 다리와 반대로
    const gait = { stride: 1.0, maxSwing: 0.75, fullSpeed: 1.1 };
    this.legGait = new GaitAnimator([new Limb(this.legL, 0), new Limb(this.legR, Math.PI)], gait);
    this.armGait = new GaitAnimator([new Limb(this.armL, Math.PI, 0.8), new Limb(this.armR, 0, 0.8)], gait);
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
    // 몸: 걸음마다 오르내리고, 서 있을 때는 숨 쉰다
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
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      (m.material as THREE.Material | undefined)?.dispose();
    });
  }
}
