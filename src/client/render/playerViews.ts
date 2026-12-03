/**
 * PlayerViews — 다른 플레이어(접속한 친구, 방장)를 사람 모양으로 그린다. 머리 위에 닉네임이 뜬다.
 * 위치는 호스트가 보낸 값 사이를 부드럽게 따라가고, 걸음 속도는 수평 속도에서 정한다.
 * 닉네임에서 정한 색으로 옷을 입혀 서로 구별한다.
 */
import * as THREE from 'three';
import type { Entity } from '../../shared/entity/entity';
import type { CrewLook } from '../../shared/entity/crewMember';
import type { PlayerState } from '../../shared/player';
import type { Sim } from '../../shared/sim';
import { HumanoidModel } from './entities/humanoidModel';

const SHIRTS = [0xc84a4a, 0x4a7ac8, 0x4ac86e, 0xc8a84a, 0x9a4ac8, 0x4ac8c0];
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** 닉네임 글자 하나로 색을 고른다 */
const lookFor = (id: number): CrewLook => ({ skin: 0xd9a37a, shirt: SHIRTS[id % SHIRTS.length], pants: 0x3a3f58, hair: 0x2a1d14 });

function nameTag(name: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 48;
  const g = c.getContext('2d')!;
  g.font = 'bold 28px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(0,0,0,0.8)';
  g.strokeText(name, 128, 26);
  g.fillStyle = '#fff';
  g.fillText(name, 128, 26);
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(1.6, 0.3, 1);
  sp.renderOrder = 10;
  return sp;
}

interface View {
  model: HumanoidModel;
  tag: THREE.Sprite;
  name: string;
  yaw: number;
  seeded: boolean;
}

export class PlayerViews {
  private readonly root = new THREE.Group();
  private readonly views = new Map<number, View>();
  private last = 0;

  constructor(scene: THREE.Scene) {
    scene.add(this.root);
  }

  /** me 는 그리지 않는다 (1인칭). names 에 있는 접속 중인 사람만 그린다 */
  update(players: readonly PlayerState[], names: ReadonlyMap<number, string>, meId: number, sim: Sim, time: number): void {
    const dt = Math.min(0.1, Math.max(0, time - this.last));
    this.last = time;
    const seen = new Set<number>();
    for (const p of players) {
      const name = names.get(p.id);
      if (p.id === meId || name === undefined || p.dead) continue;
      seen.add(p.id);
      let v = this.views.get(p.id);
      if (!v || v.name !== name) {
        if (v) this.remove(p.id, v);
        const fake = { id: p.id, speed: 0, action: 'none', headYaw: 0 } as unknown as Entity;
        const model = new HumanoidModel(fake, lookFor(p.id));
        const tag = nameTag(name);
        tag.position.set(0, 2.15, 0);
        model.root.add(tag);
        this.root.add(model.root);
        v = { model, tag, name, yaw: p.yaw, seeded: false };
        this.views.set(p.id, v);
      }
      const r = v.model.root;
      if (!v.seeded) r.position.set(p.x, p.y, p.z);
      else r.position.lerp(new THREE.Vector3(p.x, p.y, p.z), Math.min(1, dt * 15));
      v.yaw = v.seeded ? v.yaw + wrap(p.yaw - v.yaw) * Math.min(1, dt * 12) : p.yaw;
      v.seeded = true;
      r.rotation.y = v.yaw + Math.PI; // 모델의 앞면은 +z
      const fake = { id: p.id, speed: Math.hypot(p.vx, p.vz), action: 'none', headYaw: 0 } as unknown as Entity;
      v.model.update(fake, dt, time, sim);
    }
    for (const [id, v] of this.views) if (!seen.has(id)) this.remove(id, v);
  }

  private remove(id: number, v: View): void {
    this.root.remove(v.model.root);
    v.model.dispose();
    (v.tag.material as THREE.SpriteMaterial).map?.dispose();
    v.tag.material.dispose();
    this.views.delete(id);
  }

  dispose(): void {
    for (const [id, v] of [...this.views]) this.remove(id, v);
    this.root.parent?.remove(this.root);
  }
}
