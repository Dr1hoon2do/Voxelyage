/**
 * 타격 연출: 1인칭 도구 모델(휘두르기 애니메이션)과 타격 파편.
 * 모델은 색 입힌 상자 몇 개로 만든 단순한 것이다. 블록과 같은 복셀 느낌을 유지한다.
 */
import * as THREE from 'three';
import { ITEMS } from '../../shared/gameplay/items';

/** 휘두르기 애니메이션에서 타격(충돌)이 일어나는 지점 (0~1). 이 순간에 피해가 들어간다 */
export const IMPACT = 0.5;

const shade = (ny: number, nx: number): number => (ny > 0.5 ? 1 : ny < -0.5 ? 0.55 : Math.abs(nx) > 0.5 ? 0.74 : 0.88);

/** 면 방향에 따라 어둡기가 다른 상자 (조명 없이 입체감을 낸다) */
function shadedBox(w: number, h: number, d: number, hex: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const g = new THREE.BoxGeometry(w, h, d);
  const n = g.attributes.normal;
  const col = new Float32Array(n.count * 3);
  const base = new THREE.Color(hex);
  for (let i = 0; i < n.count; i++) {
    const k = shade(n.getY(i), n.getX(i));
    col[i * 3] = base.r * k;
    col[i * 3 + 1] = base.g * k;
    col[i * 3 + 2] = base.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // 투명 패스(renderOrder 최상위)로 그려 물보다 나중에, 항상 화면 앞에 보이게 한다
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthTest: false, transparent: true }));
  m.position.set(x, y, z);
  m.renderOrder = 1000;
  return m;
}

type Kind = 'hand' | 'shovel' | 'axe' | 'pick' | 'rod' | 'blade' | 'gun' | 'block';
const WOOD = 0x8a5a2e;
const STEEL = 0xaab4bc;
const DARK = 0x5c6670;
const SKIN = 0xd9a77f;

function buildTool(kind: Kind, hex: number): THREE.Group {
  const g = new THREE.Group();
  switch (kind) {
    case 'shovel':
      g.add(shadedBox(0.05, 0.6, 0.05, WOOD, 0, 0.3, 0));
      g.add(shadedBox(0.2, 0.26, 0.035, STEEL, 0, 0.66, 0));
      g.add(shadedBox(0.2, 0.05, 0.05, DARK, 0, 0.55, 0));
      break;
    case 'axe':
      g.add(shadedBox(0.05, 0.62, 0.05, WOOD, 0, 0.31, 0));
      g.add(shadedBox(0.22, 0.15, 0.05, STEEL, 0.1, 0.56, 0));
      g.add(shadedBox(0.04, 0.2, 0.05, DARK, 0.22, 0.56, 0));
      break;
    case 'pick':
      g.add(shadedBox(0.05, 0.62, 0.05, WOOD, 0, 0.31, 0));
      g.add(shadedBox(0.46, 0.06, 0.06, STEEL, 0, 0.6, 0));
      g.add(shadedBox(0.06, 0.12, 0.06, DARK, -0.23, 0.57, 0));
      g.add(shadedBox(0.06, 0.12, 0.06, DARK, 0.23, 0.57, 0));
      break;
    case 'blade': {
      g.add(shadedBox(0.045, 0.62, 0.012, 0xc9d1d9, 0, 0.55, 0)); // 칼날
      g.add(shadedBox(0.045, 0.1, 0.012, 0xe6edf3, 0, 0.88, 0)); // 날끝
      g.add(shadedBox(0.2, 0.035, 0.05, 0xc9a24a, 0, 0.22, 0)); // 날밑
      g.add(shadedBox(0.05, 0.2, 0.05, 0x573719, 0, 0.1, 0)); // 손잡이
      break;
    }
    case 'gun': {
      g.add(shadedBox(0.045, 0.045, 0.34, 0x2e3138, 0, 0.32, -0.12)); // 총신
      g.add(shadedBox(0.055, 0.1, 0.1, 0x8a5a2e, 0, 0.27, 0.12)); // 개머리
      g.add(shadedBox(0.05, 0.13, 0.05, 0x8a5a2e, 0, 0.2, 0.06)); // 손잡이
      g.add(shadedBox(0.04, 0.04, 0.04, 0xc9a24a, 0, 0.36, 0.0)); // 부싯돌
      break;
    }
    case 'rod': {
      g.add(shadedBox(0.035, 0.5, 0.035, WOOD, 0, 0.25, 0)); // 손잡이 쪽
      g.add(shadedBox(0.025, 0.5, 0.025, WOOD, 0, 0.74, 0)); // 가는 끝
      g.add(shadedBox(0.05, 0.08, 0.05, DARK, 0, 0.12, 0.02)); // 릴
      const tip = new THREE.Object3D();
      tip.name = 'tip';
      tip.position.set(0, 1.0, 0);
      g.add(tip);
      break;
    }
    case 'block':
      g.add(shadedBox(0.24, 0.24, 0.24, hex, 0, 0.16, 0));
      break;
    default: // 맨손: 팔과 주먹
      g.add(shadedBox(0.09, 0.4, 0.09, SKIN, 0, 0.2, 0));
      g.add(shadedBox(0.13, 0.13, 0.13, SKIN, 0, 0.45, 0));
  }
  return g;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeIn = (t: number) => t * t;
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));

export class ViewModel {
  readonly root = new THREE.Group();
  private readonly holder = new THREE.Group();
  private key = '';
  private current: THREE.Group | null = null;
  /** 낚싯대를 던질 때 앞으로 휙 젖히는 동작의 남은 시간 (초) */
  private flickT = 0;

  constructor(camera: THREE.Camera) {
    camera.add(this.root);
    this.root.position.set(0.4, -0.38, -0.66);
    this.root.add(this.holder);
    this.root.visible = false;
  }

  /** 손에 든 아이템(0 = 맨손)에 맞는 모델로 바꾼다 */
  setHeld(item: number): void {
    const d = item ? ITEMS[item] : undefined;
    let kind: Kind = 'hand';
    let hex = 0xffffff;
    if (d?.kind === 'tool') kind = d.tool === 'pick' ? 'pick' : (d.tool as Kind);
    else if (d?.kind === 'material') {
      kind = 'block';
      hex = d.hex;
    }
    const key = `${kind}:${hex}`;
    if (key === this.key) return;
    this.key = key;
    if (this.current) {
      this.holder.remove(this.current);
      this.current.traverse((o) => {
        if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
      });
    }
    this.current = buildTool(kind, hex);
    this.holder.add(this.current);
  }

  /**
   * swing: 0~1 (휘두르는 중의 진행) 또는 음수(휘두르지 않음). 준비 자세 → 뒤로 젖힘 → 빠르게 내려침 → 복귀.
   * moving: 걷는 정도(0~1)로 살짝 흔들린다.
   */
  update(swing: number, moving: number, time: number): void {
    let rx = -0.35, dz = 0, dy = 0;
    if (swing >= 0) {
      if (swing < 0.3) {
        const e = easeOut(swing / 0.3);
        rx = lerp(-0.35, 0.75, e);
        dz = lerp(0, 0.06, e);
        dy = lerp(0, 0.05, e);
      } else if (swing < IMPACT) {
        const e = easeIn((swing - 0.3) / (IMPACT - 0.3));
        rx = lerp(0.75, -1.45, e);
        dz = lerp(0.06, -0.14, e);
        dy = lerp(0.05, -0.09, e);
      } else {
        const e = easeInOut((swing - IMPACT) / (1 - IMPACT));
        rx = lerp(-1.45, -0.35, e);
        dz = lerp(-0.14, 0, e);
        dy = lerp(-0.09, 0, e);
      }
    }
    // 낚싯대 던지기: 뒤로 젖혔다가 앞으로 휙
    if (this.flickT > 0) {
      const k = 1 - this.flickT / 0.5;
      rx = k < 0.35 ? lerp(-0.35, 0.9, easeOut(k / 0.35)) : lerp(0.9, -0.55, easeInOut((k - 0.35) / 0.65));
      this.flickT = Math.max(0, this.flickT - 1 / 60);
    }
    const bob = swing < 0 ? Math.sin(time * 8) * 0.012 * moving : 0;
    this.holder.rotation.set(rx, 0.25, -0.2);
    this.holder.position.set(0, dy + bob, dz);
  }

  /** 낚싯대를 휙 던지는 동작을 시작한다 */
  flick(): void {
    this.flickT = 0.5;
  }

  /** 낚싯대 끝의 월드 좌표 (줄이 시작되는 곳). 낚싯대가 아니면 손 위치 */
  tipWorld(out: THREE.Vector3): THREE.Vector3 {
    const tip = this.current?.getObjectByName('tip') ?? this.holder;
    tip.updateWorldMatrix(true, false);
    return out.setFromMatrixPosition(tip.matrixWorld);
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
}

/** 타격 파편: 부딪힌 블록 색의 작은 조각이 튄다 */
export class Particles {
  private readonly pool: Particle[] = [];
  private readonly geo = new THREE.BoxGeometry(0.09, 0.09, 0.09);

  constructor(private readonly scene: THREE.Scene) {
    for (let i = 0; i < 48; i++) {
      const mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0, max: 1 });
    }
  }

  /** (x,y,z) 에서 법선 (nx,ny,nz) 쪽으로 파편 n개 */
  burst(x: number, y: number, z: number, hex: number, nx: number, ny: number, nz: number, n = 7): void {
    let made = 0;
    for (const p of this.pool) {
      if (made >= n) break;
      if (p.life > 0) continue;
      p.life = p.max = 0.45 + Math.random() * 0.3;
      p.mesh.visible = true;
      p.mesh.position.set(x, y, z);
      (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(hex).multiplyScalar(0.7 + Math.random() * 0.5);
      p.vx = nx * 2 + (Math.random() - 0.5) * 3;
      p.vy = ny * 2 + 1.5 + Math.random() * 1.5;
      p.vz = nz * 2 + (Math.random() - 0.5) * 3;
      made++;
    }
  }

  update(dt: number): void {
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      p.vy -= 14 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.mesh.scale.setScalar(Math.min(1, (p.life / p.max) * 1.6));
    }
  }

  dispose(): void {
    for (const p of this.pool) {
      this.scene.remove(p.mesh);
      (p.mesh.material as THREE.Material).dispose();
    }
    this.geo.dispose();
    this.pool.length = 0;
  }
}

/** 바닥에 떨어진 아이템 더미: 색 입힌 작은 상자가 돌면서 떠 있다 (한 번에 그린다) */
export class DropsView {
  private readonly mesh: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion(); // 회전 없음 (단위 사원수)
  private readonly pos = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  private readonly col = new THREE.Color();

  constructor(scene: THREE.Scene, private readonly capacity = 640) {
    const g = new THREE.BoxGeometry(0.26, 0.26, 0.26);
    const n = g.attributes.normal;
    const c = new Float32Array(n.count * 3);
    for (let i = 0; i < n.count; i++) {
      const k = shade(n.getY(i), n.getX(i));
      c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ vertexColors: true }), capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
  }

  update(drops: readonly { id: number; item: number; n: number; x: number; y: number; z: number }[], time: number): void {
    const n = Math.min(drops.length, this.capacity);
    for (let i = 0; i < n; i++) {
      const d = drops[i];
      const def = ITEMS[d.item];
      // 더미가 클수록 조금 커진다. 돌지 않고 반듯하게 놓여 있고, 위아래로만 아주 살짝 흔들린다
      const s = 1 + Math.min(0.9, Math.log2(d.n + 1) * 0.28);
      this.pos.set(d.x, d.y + 0.05 + Math.sin(time * 2.4 + d.id) * 0.03, d.z);
      this.sc.setScalar(s);
      this.m.compose(this.pos, this.q, this.sc);
      this.mesh.setMatrixAt(i, this.m);
      this.mesh.setColorAt(i, this.col.setHex(def ? def.hex : 0xffffff));
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
