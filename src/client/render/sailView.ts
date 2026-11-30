/**
 * 돛 엔티티: 선박의 돛 뭉치(SailGroup)마다 천 한 장 + 활대 + 줄을 그린다.
 * 천은 칸 단위로 그려서(구멍이 뚫리면 천에도 구멍이 보인다), 뭉치의 회전축(돛대 자리)을 중심으로 각도(trim)에 따라 돌고,
 * 펴기(set)에 따라 위 활대에 말려 올라간다. 줄은 두 가닥: 할야드(올리고 내리기)와 시트(각도)가 활대에서 갑판으로 내려온다.
 * 바람을 받으면 풍하 쪽으로 배가 불룩해진다.
 * 풍향계 블록도 여기서 그린다: 막대 끝의 깃발이 겉보기 바람이 흘러가는 쪽으로 늘어진다.
 */
import * as THREE from 'three';
import { ROPE_GRAB_LENGTH, clothHeight, panelCenter, ropeEnds, type RopeKind, type SailGroup } from '../../shared/ships/sailRig';
import type { Ship } from '../../shared/ships/ship';

const SUB = 2; // 칸 하나를 가로·세로 SUB 등분 (불룩함 표현용)
/** 돛천 짜임: 1 칸마다 16x16 도트가 한 번 반복된다 (곱해지는 회색 무늬) */
let weave: THREE.DataTexture | null = null;
function weaveTexture(): THREE.DataTexture {
  if (weave) return weave;
  const d = new Uint8Array(16 * 16 * 4);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4;
      const v = (x + y) % 2 === 0 ? 250 : 232;
      const seam = x % 8 === 7 || y % 8 === 7 ? 0.9 : 1; // 천 폭 이음
      d[i] = d[i + 1] = d[i + 2] = Math.round(v * seam);
      d[i + 3] = 255;
    }
  weave = new THREE.DataTexture(d, 16, 16, THREE.RGBAFormat);
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.magFilter = weave.minFilter = THREE.NearestFilter;
  weave.generateMipmaps = false;
  weave.colorSpace = THREE.SRGBColorSpace;
  weave.needsUpdate = true;
  return weave;
}
const CLOTH_DEFAULT = 0xece4cf;
const CLOTH_MATS = new Map<number, THREE.MeshBasicMaterial>();
/** 돛 색(0 = 기본 천 색)마다 재질을 하나씩 나눠 쓴다 */
const clothMaterial = (tint: number): THREE.MeshBasicMaterial => {
  const color = tint || CLOTH_DEFAULT;
  let m = CLOTH_MATS.get(color);
  if (!m) CLOTH_MATS.set(color, (m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, vertexColors: true, map: weaveTexture() })));
  return m;
};
const YARD = new THREE.MeshBasicMaterial({ color: 0x5a3d22 });
const HALYARD = new THREE.LineBasicMaterial({ color: 0xcdbb94 });
const SHEET = new THREE.LineBasicMaterial({ color: 0xb08a5a });
const ROPE_HELD = new THREE.LineBasicMaterial({ color: 0xffd23f });
const yardGeo = new THREE.BoxGeometry(1, 0.12, 0.12);
const KNOT_GEO = new THREE.SphereGeometry(0.09, 6, 5);
const CLEAT_GEO = new THREE.BoxGeometry(0.14, 0.14, 0.14);
const CLEAT_MAT = new THREE.MeshBasicMaterial({ color: 0x3b2a18 });
const KNOT_MAT = new THREE.MeshBasicMaterial({ color: 0x8a6a3a });
const KNOT_HELD = new THREE.MeshBasicMaterial({ color: 0xffd23f });

const POLE = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.6, 0.1), new THREE.MeshBasicMaterial({ color: 0x4a3a28 })).geometry;
const POLE_MAT = new THREE.MeshBasicMaterial({ color: 0x4a3a28 });
const FLAG_GEO = new THREE.PlaneGeometry(1.1, 0.55).translate(0.55, 0, 0);
const FLAG_MAT = new THREE.MeshBasicMaterial({ color: 0xd9534f, side: THREE.DoubleSide });

interface Vane {
  root: THREE.Group;
  flag: THREE.Mesh;
  angle: number;
}

interface Rope {
  line: THREE.Line;
  knot: THREE.Mesh;
  cleat: THREE.Mesh;
}

interface Item {
  group: SailGroup;
  /** 천을 만들 때의 칸 구성 (바뀌면 다시 만든다) */
  sig: string;
  pivot: THREE.Group;
  cloth: THREE.Mesh;
  /** 천 정점의 쉼 자세 좌표: (회전축 기준 가로 u, 위 끝 기준 세로 -v, 위쪽 활대를 0 으로 한 높이 비율) */
  base: Float32Array;
  yard: THREE.Mesh;
  halyard: Rope;
  sheet: Rope;
  /** 지금 그려진 불룩함 (부드럽게 따라간다) */
  bulge: number;
}

export class SailViews {
  private readonly items = new Map<number, Item>();
  private readonly vanes = new Map<string, Vane>();
  private readonly root = new THREE.Group();
  private t = 0;

  constructor(parent: THREE.Object3D) {
    parent.add(this.root);
  }

  /** wx, wz: 참바람 속도(m/s, 불어 가는 방향). holding: 플레이어가 잡은 줄 (없으면 undefined) */
  update(ship: Ship, wx: number, wz: number, holding?: { group: number; kind: RopeKind }): void {
    const live = new Set<number>();
    for (const g of ship.sailGroups) {
      live.add(g.id);
      let it = this.items.get(g.id);
      const sig = `${ship.sailTint}:${g.cells.join(',')}`;
      if (!it || it.sig !== sig) {
        if (it) this.remove(g.id, it);
        it = this.create(g, sig, ship.sailTint);
        this.items.set(g.id, it);
      }
      it.group = g;
      this.pose(it, ship, wx, wz, holding && holding.group === g.id ? holding.kind : null);
    }
    for (const [id, it] of this.items) {
      if (live.has(id)) continue;
      this.remove(id, it);
    }
    this.updateVanes(ship, wx, wz);
  }

  /** 칸마다 SUB×SUB 로 나눈 사각형을 모아 천 한 장을 만든다. 칸이 없는 자리는 비어 있다 */
  private create(g: SailGroup, sig: string, tint: number): Item {
    const n = g.cells.length / 3;
    const verts = n * (SUB + 1) * (SUB + 1);
    const base = new Float32Array(verts * 2);
    const pos = new Float32Array(verts * 3);
    const idx: number[] = [];
    const center = g.axis === 0 ? g.cx : g.cz;
    const H = g.y1 - g.y0;
    let v = 0;
    for (let i = 0; i < g.cells.length; i += 3) {
      const a = g.axis === 0 ? g.cells[i] : g.cells[i + 2];
      const y = g.cells[i + 1];
      const first = v;
      for (let r = 0; r <= SUB; r++)
        for (let c = 0; c <= SUB; c++) {
          const u = a + c / SUB - center;
          const yr = y + 1 - r / SUB - g.y1; // 위 끝을 0 으로 한 쉼 자세 높이 (≤ 0)
          base[v * 2] = u;
          base[v * 2 + 1] = yr / H; // 높이 비율 (−1~0): 접으면 이만큼 줄어든다
          pos[v * 3] = u;
          pos[v * 3 + 1] = yr;
          v++;
        }
      for (let r = 0; r < SUB; r++)
        for (let c = 0; c < SUB; c++) {
          const a0 = first + r * (SUB + 1) + c, b0 = a0 + 1, c0 = a0 + SUB + 1, d0 = c0 + 1;
          idx.push(a0, c0, b0, b0, c0, d0);
        }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(verts * 3).fill(1), 3));
    const uv = new Float32Array(verts * 2);
    for (let i = 0; i < verts; i++) {
      uv[i * 2] = pos[i * 3];
      uv[i * 2 + 1] = pos[i * 3 + 1];
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const cloth = new THREE.Mesh(geo, clothMaterial(tint));
    cloth.frustumCulled = false;
    const yard = new THREE.Mesh(yardGeo, YARD);
    yard.scale.x = g.len + 0.3;
    const mk = (mat: THREE.LineBasicMaterial): Rope => {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]), mat);
      line.frustumCulled = false;
      const knot = new THREE.Mesh(KNOT_GEO, KNOT_MAT);
      const cleat = new THREE.Mesh(CLEAT_GEO, CLEAT_MAT);
      this.root.add(cleat);
      return { line, knot, cleat };
    };
    const halyard = mk(HALYARD), sheet = mk(SHEET);
    const pivot = new THREE.Group();
    pivot.add(cloth, yard);
    this.root.add(pivot, halyard.line, halyard.knot, sheet.line, sheet.knot);
    return { group: g, sig, pivot, cloth, base, yard, halyard, sheet, bulge: 0 };
  }

  private remove(id: number, it: Item): void {
    this.root.remove(it.pivot, it.halyard.line, it.halyard.knot, it.halyard.cleat, it.sheet.line, it.sheet.knot, it.sheet.cleat);
    it.cloth.geometry.dispose();
    it.halyard.line.geometry.dispose();
    it.sheet.line.geometry.dispose();
    this.items.delete(id);
  }

  private pose(it: Item, ship: Ship, wx: number, wz: number, held: RopeKind | null): void {
    const g = it.group;
    const h = clothHeight(g);
    const H = g.y1 - g.y0;
    // 천 판의 로컬 x = 붐 방향 (sin θ, cos θ), 법선 = (cos θ, -sin θ). 회전축은 발자국 중심
    it.pivot.position.set(g.px, 0, g.pz);
    it.pivot.rotation.y = g.trim - Math.PI / 2;
    it.yard.position.set(g.du, g.y1 - 0.06, -g.dn); // 천은 돛대 축에서 du·dn 만큼 떨어진 채로 돈다

    // 풍하 쪽 불룩함: 겉보기 바람(배 속도를 뺀)이 천의 어느 쪽에서 오는지에 따라 방향이 정해진다
    const fx = wx - ship.vx, fz = wz - ship.vz;
    const nx = Math.cos(g.trim), nz = -Math.sin(g.trim);
    const lf = ship.dirToLocal(fx, 0, fz, { x: 0, y: 0, z: 0 });
    const along = lf.x * nx + lf.z * nz;
    const speed = Math.min(1, Math.hypot(fx, fz) / 8);
    const target = Math.sign(along) * Math.min(1, Math.abs(along) / 6) * speed * g.set * Math.min(0.9, 0.11 * g.len);
    it.bulge += (target - it.bulge) * 0.12;

    // 정점: 접으면 위 활대 쪽으로 높이가 줄고(h/H), 가로로 사인 곡선만큼 불룩하다 (천의 로컬 +z 는 법선의 반대쪽)
    const pos = it.cloth.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = it.cloth.geometry.getAttribute('color') as THREE.BufferAttribute;
    const half = g.len / 2;
    const scale = h / H;
    for (let i = 0; i < pos.count; i++) {
      const u = it.base[i * 2], yr = it.base[i * 2 + 1]; // yr: −1(아래)…0(위)
      const hang = Math.sin(Math.min(1, (yr + 1) * 1.15 + 0.05) * Math.PI);
      const bz = it.bulge * Math.sin(((u + half) / g.len) * Math.PI) * hang;
      pos.setXYZ(i, u + g.du, g.y1 + yr * H * scale, -g.dn - bz);
      const shade = 1 - Math.min(0.28, Math.abs(bz) * 0.35) - 0.06 * Math.sin(u * 2.3);
      col.setXYZ(i, shade, shade, shade * 0.97);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;

    // 할야드는 활대 중앙에서 위의 도르래로 올라갔다가 내려온다 (활대가 올라가면 도르래와 가까워진다)
    const hy = ropeEnds(g, 'halyard');
    const yc = panelCenter(g);
    this.poseRope(it.halyard, hy, held === 'halyard', HALYARD, [yc.x, g.y1 - 0.06, yc.z]);
    this.poseRope(it.sheet, ropeEnds(g, 'sheet'), held === 'sheet', SHEET, null);
  }

  /** 줄: 위 끝(활대)에서 갑판의 매듭까지. 잡을 수 있는 아래 부분에 매듭을 달아 보여 준다 */
  private poseRope(r: Rope, e: ReturnType<typeof ropeEnds>, held: boolean, mat: THREE.LineBasicMaterial, via: [number, number, number] | null): void {
    const p = r.line.geometry.getAttribute('position') as THREE.BufferAttribute;
    // via(활대 위 매단 자리) → 위 끝(도르래) → 줄걸이. via 가 없으면 위 끝에서 바로 줄걸이로
    if (via) p.setXYZ(0, via[0], via[1], via[2]);
    else p.setXYZ(0, e.tx, e.ty, e.tz);
    p.setXYZ(1, e.tx, e.ty, e.tz);
    p.setXYZ(2, e.bx, e.by, e.bz);
    r.cleat.position.set(e.bx, e.by, e.bz);
    p.needsUpdate = true;
    r.line.material = held ? ROPE_HELD : mat;
    // 매듭: 갑판 쪽에서 위로 ROPE_GRAB_LENGTH 만큼 올라간 자리 (잡는 곳)
    const len = Math.hypot(e.tx - e.bx, e.ty - e.by, e.tz - e.bz) || 1;
    const f = Math.min(1, ROPE_GRAB_LENGTH / len) * 0.6;
    r.knot.position.set(e.bx + (e.tx - e.bx) * f, e.by + (e.ty - e.by) * f, e.bz + (e.tz - e.bz) * f);
    r.knot.material = held ? KNOT_HELD : KNOT_MAT;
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

  dispose(): void {
    for (const v of this.vanes.values()) this.root.remove(v.root);
    this.vanes.clear();
    for (const [id, it] of [...this.items]) this.remove(id, it);
    this.root.removeFromParent();
  }
}
