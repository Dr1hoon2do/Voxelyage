/**
 * 타격 연출: 1인칭 도구 모델(휘두르기 애니메이션)과 타격 파편.
 * 들고 있는 아이템은 아이템 아이콘을 복셀로 세운 것(블록은 작은 블록)이고, 맨손은 도트 질감의 팔이다.
 */
import * as THREE from 'three';
import { ITEMS } from '../../shared/gameplay/items';
import { baseOf } from '../../shared/gameplay/batch';
import type { IconOpts } from '../../shared/gameplay/content/icons';
import { shadeColor } from '../../shared/gameplay/pixelArt';
import { blockItemMaterial, itemMesh, itemShape, spriteItemMaterial } from './itemMesh';
import { pixelGeometry, pixelMaterial } from './entities/pixelBox';

/** 휘두르기 애니메이션에서 타격(충돌)이 일어나는 지점 (0~1). 이 순간에 피해가 들어간다 */
export const IMPACT = 0.5;

const SKIN = 0xd9a77f;

/** 맨손: 도트 질감의 팔과 주먹 */
function buildHand(): THREE.Group {
  const g = new THREE.Group();
  const mat = (c: number) => {
    const m = pixelMaterial(c);
    m.fog = false;
    m.depthTest = false;
    m.transparent = true;
    return m;
  };
  const arm = new THREE.Mesh(pixelGeometry(0.1, 0.4, 0.1, 1), mat(SKIN));
  arm.position.set(0, 0.2, 0);
  arm.renderOrder = 1000;
  const fist = new THREE.Mesh(pixelGeometry(0.14, 0.14, 0.14, 1), mat(shadeColor(SKIN, 1.06)));
  fist.position.set(0, 0.45, 0);
  fist.renderOrder = 1000;
  g.add(arm, fist);
  return g;
}

/** 손에 든 아이템. 항상 화면 앞에 보이게 깊이 검사를 끈 재질을 쓴다 */
function buildHeld(id: number, tool: string, opts?: IconOpts): THREE.Group {
  const g = new THREE.Group();
  const shape = itemShape(id, tool ? 0.66 : 0.3, opts, 3);
  const base = shape.block ? blockItemMaterial() : spriteItemMaterial();
  const mat = base.clone();
  mat.fog = false;
  mat.depthTest = false;
  mat.transparent = true;
  const mesh = new THREE.Mesh(shape.geo, mat);
  mesh.renderOrder = 1000;
  mesh.position.set(tool ? 0.04 : 0, tool ? 0.3 : 0.18, 0);
  if (tool) mesh.rotation.z = -0.1;
  g.add(mesh);
  if (tool === 'rod') {
    const tip = new THREE.Object3D(); // 낚싯줄이 시작하는 끝
    tip.name = 'tip';
    tip.position.set(0.22, 0.56, 0);
    g.add(tip);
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

  /** 손에 든 아이템(0 = 맨손)에 맞는 모델로 바꾼다: 블록은 작은 블록, 그 밖의 아이템은 16x16 아이콘을 두께를 줘서 세운 복셀 */
  setHeld(item: number, opts?: IconOpts): void {
    const id = item ? baseOf(item) : 0;
    const d = id ? ITEMS[id] : undefined;
    const key = d ? `${id}:${opts ? `${opts.head}:${opts.handle}:${opts.lash}` : ''}` : 'hand';
    if (key === this.key) return;
    this.key = key;
    if (this.current) this.holder.remove(this.current);
    this.current = d ? buildHeld(id, d.kind === 'tool' ? d.tool ?? '' : '', opts) : buildHand();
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

/**
 * 바닥에 떨어진 아이템 더미: 블록 아이템은 작은 블록 그대로, 그 밖의 아이템은 16x16 아이콘을 두께를 줘서 세운 복셀로 그린다.
 * 돌지 않고, 도트 모양이 보이도록 카메라 쪽을 보며(세로축만) 위아래로 아주 살짝 흔들린다. 더미가 클수록 조금 커진다.
 */
export class DropsView {
  private readonly meshes = new Map<number, THREE.Mesh>();
  private readonly root = new THREE.Group();

  constructor(
    scene: THREE.Scene,
    private readonly camera: THREE.Camera,
    private readonly capacity = 320,
  ) {
    scene.add(this.root);
  }

  update(drops: readonly { id: number; item: number; n: number; x: number; y: number; z: number }[], time: number): void {
    const seen = new Set<number>();
    const n = Math.min(drops.length, this.capacity);
    const yaw = this.camera.rotation.y;
    for (let i = 0; i < n; i++) {
      const d = drops[i];
      seen.add(d.id);
      let m = this.meshes.get(d.id);
      if (!m) {
        m = itemMesh(d.item, 0.34, undefined, 2);
        this.meshes.set(d.id, m);
        this.root.add(m);
      }
      // 더미가 클수록 조금 커진다
      m.scale.setScalar(1 + Math.min(0.9, Math.log2(d.n + 1) * 0.28));
      m.position.set(d.x, d.y + 0.2 + Math.sin(time * 2.4 + d.id) * 0.03, d.z);
      m.rotation.y = m.userData.block ? 0 : yaw;
    }
    for (const [id, m] of this.meshes) {
      if (seen.has(id)) continue;
      this.root.remove(m);
      this.meshes.delete(id);
    }
  }
}
