/**
 * 폭발 연출: 번쩍이는 불씨, 부풀며 식는 불덩이(주황 → 검붉음), 위로 피어오르는 연기, 퍼지는 충격 고리.
 * 블록 세계에 맞게 상자 조각으로 만든다. 크기는 폭발 반경에 비례한다.
 * 가까운 폭발은 화면이 흔들리도록 흔들림 세기도 돌려준다.
 */
import * as THREE from 'three';

interface Piece {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  /** 처음 크기와 끝 크기 배율 */
  s0: number;
  s1: number;
  /** 색: 처음 → 끝 */
  c0: THREE.Color;
  c1: THREE.Color;
  /** 불투명도 시작값 */
  a0: number;
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const RING = new THREE.BoxGeometry(1, 0.08, 1);
const FIRE0 = [new THREE.Color(0xfff2b0), new THREE.Color(0xffc040), new THREE.Color(0xff8a2a)];
const FIRE1 = new THREE.Color(0x4a1a10);
const SMOKE0 = new THREE.Color(0x6a6a6a);
const SMOKE1 = new THREE.Color(0x2a2a2a);

export class ExplosionEffects {
  private readonly pieces: Piece[] = [];
  private readonly root = new THREE.Group();

  constructor(private readonly scene: THREE.Scene) {
    scene.add(this.root);
  }

  private add(geo: THREE.BufferGeometry, x: number, y: number, z: number, size: number, o: Omit<Piece, 'mesh' | 'life' | 'max' | 's0' | 's1' | 'a0'> & { life: number; s1: number; a0?: number }): void {
    const mat = new THREE.MeshBasicMaterial({ color: o.c0, transparent: true, opacity: o.a0 ?? 1, depthWrite: false, fog: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    mesh.scale.setScalar(size);
    mesh.renderOrder = 900;
    this.root.add(mesh);
    this.pieces.push({ mesh, vx: o.vx, vy: o.vy, vz: o.vz, life: o.life, max: o.life, s0: size, s1: o.s1, c0: o.c0, c1: o.c1, a0: o.a0 ?? 1 });
  }

  /** (x,y,z) 에서 반경 radius 의 폭발을 일으킨다. 카메라(cx,cy,cz)에서 느끼는 흔들림 세기(0~1)를 돌려준다 */
  explode(x: number, y: number, z: number, radius: number, cx: number, cy: number, cz: number): number {
    const r = Math.max(1.5, radius);
    const rnd = () => Math.random() - 0.5;
    // 번쩍: 아주 짧게 하얗다
    this.add(BOX, x, y, z, r * 1.1, { vx: 0, vy: 0, vz: 0, life: 0.14, s1: 1.5, c0: new THREE.Color(0xffffff), c1: new THREE.Color(0xffe08a), a0: 0.95 });
    // 불덩이 조각들
    for (let i = 0; i < 9; i++) {
      const c0 = FIRE0[i % FIRE0.length];
      this.add(BOX, x + rnd() * r * 0.7, y + rnd() * r * 0.5, z + rnd() * r * 0.7, r * (0.5 + Math.random() * 0.4), { vx: rnd() * 2.5, vy: 1 + Math.random() * 2, vz: rnd() * 2.5, life: 0.6 + Math.random() * 0.3, s1: 1.7, c0, c1: FIRE1, a0: 1 });
    }
    // 연기
    for (let i = 0; i < 7; i++) {
      this.add(BOX, x + rnd() * r * 0.8, y + rnd() * r * 0.4, z + rnd() * r * 0.8, r * (0.22 + Math.random() * 0.2), { vx: rnd() * 1.4, vy: 1.6 + Math.random() * 1.6, vz: rnd() * 1.4, life: 1.1 + Math.random() * 0.6, s1: 2.6, c0: SMOKE0, c1: SMOKE1, a0: 0.45 });
    }
    // 충격 고리: 납작한 판이 퍼진다
    this.add(RING, x, y, z, r * 0.6, { vx: 0, vy: 0, vz: 0, life: 0.4, s1: 4.2, c0: new THREE.Color(0xffd9a0), c1: new THREE.Color(0xffffff), a0: 0.6 });
    // 카메라 흔들림: 가까울수록, 클수록 세다
    const d = Math.hypot(x - cx, y - cy, z - cz);
    return Math.max(0, Math.min(1, (r * 3) / (d + 2) - 0.1));
  }

  update(dt: number): void {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.root.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.pieces.splice(i, 1);
        continue;
      }
      const t = 1 - p.life / p.max; // 0 → 1
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.scale.setScalar(p.s0 * (1 + (p.s1 - 1) * Math.sqrt(t)));
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.color.copy(p.c0).lerp(p.c1, t);
      mat.opacity = p.a0 * (1 - t * t);
    }
  }

  dispose(): void {
    for (const p of this.pieces) (p.mesh.material as THREE.Material).dispose();
    this.pieces.length = 0;
    this.scene.remove(this.root);
  }
}
