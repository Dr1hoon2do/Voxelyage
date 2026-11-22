/**
 * 돛 엔티티: 선박의 돛 뭉치(SailGroup)마다 천 한 장 + 활대 + 줄을 그린다.
 * 천은 뭉치의 회전축(돛대 자리)을 중심으로 각도(trim)에 따라 돌고, 펴기(set)에 따라 위 활대에 말려 올라간다.
 * 바람을 받으면 풍하 쪽으로 배가 불룩해진다.
 * 풍향계 블록도 여기서 그린다: 막대 끝의 깃발이 겉보기 바람이 흘러가는 쪽으로 늘어진다.
 */
import * as THREE from 'three';
import { clothHeight, type SailGroup } from '../../shared/ships/sailRig';
import type { Ship } from '../../shared/ships/ship';

const COLS = 10;
const ROWS = 6;
const CLOTH = new THREE.MeshBasicMaterial({ color: 0xece4cf, side: THREE.DoubleSide, vertexColors: true });
const YARD = new THREE.MeshBasicMaterial({ color: 0x5a3d22 });
const ROPE = new THREE.LineBasicMaterial({ color: 0xcdbb94 });
const ROPE_HELD = new THREE.LineBasicMaterial({ color: 0xffd23f });
const yardGeo = new THREE.BoxGeometry(1, 0.12, 0.12);

const POLE = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.6, 0.1), new THREE.MeshBasicMaterial({ color: 0x4a3a28 })).geometry;
const POLE_MAT = new THREE.MeshBasicMaterial({ color: 0x4a3a28 });
const FLAG_GEO = new THREE.PlaneGeometry(1.1, 0.55).translate(0.55, 0, 0);
const FLAG_MAT = new THREE.MeshBasicMaterial({ color: 0xd9534f, side: THREE.DoubleSide });

interface Vane {
  root: THREE.Group;
  flag: THREE.Mesh;
  angle: number;
}

interface Item {
  group: SailGroup;
  pivot: THREE.Group;
  cloth: THREE.Mesh;
  yard: THREE.Mesh;
  rope: THREE.Line;
  /** 지금 그려진 불룩함 (부드럽게 따라간다) */
  bulge: number;
  len: number;
}

export class SailViews {
  private readonly items = new Map<number, Item>();
  private readonly vanes = new Map<string, Vane>();
  private t = 0;
  private readonly root = new THREE.Group();

  constructor(parent: THREE.Object3D) {
    parent.add(this.root);
  }

  /** wx, wz: 참바람 속도(m/s, 불어 가는 방향). holdingGroup: 플레이어가 줄을 잡은 뭉치 id (없으면 0) */
  update(ship: Ship, wx: number, wz: number, holdingGroup: number): void {
    const live = new Set<number>();
    for (const g of ship.sailGroups) {
      live.add(g.id);
      let it = this.items.get(g.id);
      if (!it || it.len !== g.len) {
        if (it) this.remove(g.id, it);
        it = this.create(g);
        this.items.set(g.id, it);
      }
      it.group = g;
      this.pose(it, ship, wx, wz, g.id === holdingGroup);
    }
    for (const [id, it] of this.items) {
      if (live.has(id)) continue;
      this.remove(id, it);
    }
    this.updateVanes(ship, wx, wz);
  }

  /** 풍향계: 깃발이 겉보기 바람(배 속도를 뺀)이 불어 가는 쪽을 가리킨다. 약하면 늘어져 흔들린다 */
  private updateVanes(ship: Ship, wx: number, wz: number): void {
    this.t += 1 / 60;
    const seen = new Set<string>();
    const fl = ship.dirToLocal(wx - ship.vx, 0, wz - ship.vz, { x: 0, y: 0, z: 0 });
    const speed = Math.hypot(fl.x, fl.z);
    const want = Math.atan2(-fl.z, fl.x); // 깃발의 +x 가 흐름 방향이 되게 하는 y 회전
    for (let i = 0; i < ship.vanes.length; i += 3) {
      const k = `${ship.vanes[i]},${ship.vanes[i + 1]},${ship.vanes[i + 2]}`;
      seen.add(k);
      let v = this.vanes.get(k);
      if (!v) {
        const root = new THREE.Group();
        const pole = new THREE.Mesh(POLE, POLE_MAT);
        pole.position.y = 0.8;
        const flag = new THREE.Mesh(FLAG_GEO, FLAG_MAT);
        flag.position.y = 1.3;
        root.add(pole, flag);
        this.root.add(root);
        v = { root, flag, angle: want };
        this.vanes.set(k, v);
      }
      v.root.position.set(ship.vanes[i] + 0.5, ship.vanes[i + 1], ship.vanes[i + 2] + 0.5);
      // 각도 차이를 가장 짧은 쪽으로 부드럽게 따라간다
      let d = want - v.angle;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      v.angle += d * 0.15;
      const calm = Math.max(0, 1 - speed / 4); // 바람이 약하면 늘어진다
      v.flag.rotation.set(0, v.angle + Math.sin(this.t * 9 + i) * 0.08 * (1 - calm), -calm * 1.1);
    }
    for (const [k, v] of this.vanes) {
      if (seen.has(k)) continue;
      this.root.remove(v.root);
      this.vanes.delete(k);
    }
  }

  private create(g: SailGroup): Item {
    const geo = new THREE.PlaneGeometry(g.len, 1, COLS, ROWS);
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array((COLS + 1) * (ROWS + 1) * 3).fill(1), 3));
    const cloth = new THREE.Mesh(geo, CLOTH);
    cloth.frustumCulled = false;
    const yard = new THREE.Mesh(yardGeo, YARD);
    yard.scale.x = g.len + 0.3;
    const rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), ROPE);
    rope.frustumCulled = false;
    const pivot = new THREE.Group();
    pivot.add(cloth, yard, rope);
    this.root.add(pivot);
    return { group: g, pivot, cloth, yard, rope, bulge: 0, len: g.len };
  }

  private remove(id: number, it: Item): void {
    this.root.remove(it.pivot);
    it.cloth.geometry.dispose();
    it.rope.geometry.dispose();
    this.items.delete(id);
  }

  private pose(it: Item, ship: Ship, wx: number, wz: number, held: boolean): void {
    const g = it.group;
    const h = clothHeight(g);
    // 천 판의 로컬 x = 붐 방향 (sin θ, cos θ), 법선 = (cos θ, -sin θ). 회전축은 발자국 중심
    it.pivot.position.set(g.cx, 0, g.cz);
    it.pivot.rotation.y = g.trim - Math.PI / 2;
    it.cloth.position.y = g.y1 - h / 2;
    it.cloth.scale.y = h;
    it.yard.position.y = g.y1 - 0.06;

    // 풍하 쪽 불룩함: 겉보기 바람(배 속도를 뺀)이 천의 어느 쪽에서 오는지에 따라 방향이 정해진다
    const fx = wx - ship.vx, fz = wz - ship.vz;
    const nx = Math.cos(g.trim), nz = -Math.sin(g.trim); // 로컬 법선 (선박 로컬 x,z)
    const lf = ship.dirToLocal(fx, 0, fz, { x: 0, y: 0, z: 0 });
    const along = lf.x * nx + lf.z * nz; // 바람이 법선 방향으로 미는 정도
    const speed = Math.min(1, Math.hypot(fx, fz) / 8);
    const target = Math.sign(along) * Math.min(1, Math.abs(along) / 6) * speed * g.set * Math.min(0.9, 0.11 * g.len);
    it.bulge += (target - it.bulge) * 0.12;
    const pos = it.cloth.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = it.cloth.geometry.getAttribute('color') as THREE.BufferAttribute;
    for (let r = 0; r <= ROWS; r++) {
      const v = r / ROWS; // 0 = 위, 1 = 아래 (PlaneGeometry 는 위에서 시작)
      const hang = Math.sin(Math.min(1, v * 1.15 + 0.05) * Math.PI); // 위·아래 끝은 덜 불룩
      for (let c = 0; c <= COLS; c++) {
        const u = c / COLS;
        const i = r * (COLS + 1) + c;
        const bz = it.bulge * Math.sin(u * Math.PI) * hang;
        pos.setZ(i, -bz); // 천의 로컬 +z 는 법선의 반대쪽이라 부호를 뒤집는다
        const shade = 1 - Math.min(0.28, Math.abs(bz) * 0.35) - 0.06 * Math.sin(u * Math.PI * 5); // 주름 느낌의 명암
        col.setXYZ(i, shade, shade, shade * 0.97);
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;

    // 줄: 붐 뒤쪽 끝에서 갑판 쪽(돛 뭉치 아래)으로 늘어진다
    const rp = it.rope.geometry.getAttribute('position') as THREE.BufferAttribute;
    const end = g.len / 2;
    rp.setXYZ(0, end, g.y1 - 0.06, 0);
    rp.setXYZ(1, end, g.y0 - 0.6, 0);
    rp.needsUpdate = true;
    it.rope.material = held ? ROPE_HELD : ROPE;
  }

  dispose(): void {
    for (const v of this.vanes.values()) this.root.remove(v.root);
    this.vanes.clear();
    for (const [id, it] of [...this.items]) this.remove(id, it);
    this.root.removeFromParent();
  }
}
