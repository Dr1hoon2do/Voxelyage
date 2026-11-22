/**
 * Sky — 하늘 장식: 해·달·별·구름. 카메라를 따라다니는 무대에 놓이고, 낮밤과 날씨에 따라 보이는 정도가 바뀐다.
 * 하늘 색과 안개 색도 여기서 계산해 렌더러에 넘긴다.
 */
import * as THREE from 'three';
import { SEA_LEVEL } from '../../shared/core/constants';
import { markUnlit } from './lighting';

const DIST = 420; // 해·달·별까지의 거리
const CLOUDS = 26;
const CLOUD_AREA = 900; // 구름이 깔리는 한 변 (카메라 둘레에서 감싼다)
const CLOUD_Y = SEA_LEVEL + 120;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (out: THREE.Color, a: THREE.Color, b: THREE.Color, t: number) => out.setRGB(lerp(a.r, b.r, t), lerp(a.g, b.g, t), lerp(a.b, b.b, t));

function glowTexture(inner: string, outer: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Cloud {
  mesh: THREE.Mesh;
  bx: number;
  bz: number;
  /** 이 구름이 나타나기 시작하는 구름 양 문턱 (0~1) */
  threshold: number;
}

export class Sky {
  readonly group = new THREE.Group();
  private readonly sun: THREE.Sprite;
  private readonly moon: THREE.Sprite;
  private readonly stars: THREE.Points;
  private readonly clouds: Cloud[] = [];
  private readonly cloudMat = markUnlit(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, fog: false }));
  /** 마지막으로 계산한 하늘 색 */
  readonly color = new THREE.Color();
  private readonly day = new THREE.Color(0.55, 0.74, 0.92);
  private readonly night = new THREE.Color(0.012, 0.022, 0.07);
  private readonly dusk = new THREE.Color(0.95, 0.5, 0.28);
  private readonly grey = new THREE.Color(0.5, 0.55, 0.6);
  private readonly tmp = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const sunMat = markUnlit(new THREE.SpriteMaterial({ map: glowTexture('rgba(255,245,200,1)', 'rgba(255,220,120,0)'), depthWrite: false, depthTest: false, fog: false, transparent: true }));
    const moonMat = markUnlit(new THREE.SpriteMaterial({ map: glowTexture('rgba(230,236,255,1)', 'rgba(200,210,255,0)'), depthWrite: false, depthTest: false, fog: false, transparent: true }));
    this.sun = new THREE.Sprite(sunMat);
    this.sun.scale.setScalar(90);
    this.moon = new THREE.Sprite(moonMat);
    this.moon.scale.setScalar(55);
    for (const s of [this.sun, this.moon]) s.renderOrder = -10;

    // 별
    const n = 500;
    const pos = new Float32Array(n * 3);
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      pos[i * 3] = Math.cos(a) * r * DIST;
      pos[i * 3 + 1] = Math.abs(u) * DIST * 0.95 + 8;
      pos[i * 3 + 2] = Math.sin(a) * r * DIST;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stars = new THREE.Points(sg, markUnlit(new THREE.PointsMaterial({ color: 0xffffff, size: 2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false })));
    this.stars.renderOrder = -11;
    this.stars.frustumCulled = false;

    // 구름: 납작한 상자
    const geo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < CLOUDS; i++) {
      const m = new THREE.Mesh(geo, this.cloudMat);
      m.scale.set(80 + rnd() * 120, 7 + rnd() * 6, 50 + rnd() * 80);
      m.frustumCulled = false;
      this.group.add(m);
      this.clouds.push({ mesh: m, bx: rnd() * CLOUD_AREA, bz: rnd() * CLOUD_AREA, threshold: (i / CLOUDS) * 0.9 });
    }
    this.group.add(this.sun, this.moon, this.stars);
    scene.add(this.group);
  }

  /**
   * hour: 하루 중 시각, daylight 0~1, 날씨와 바람(불어 가는 방향)·시간. cam: 카메라 위치.
   * 하늘 색을 this.color 에 채운다.
   */
  update(hour: number, daylight: number, clouds: number, storm: number, flash: number, windX: number, windZ: number, time: number, cam: THREE.Vector3): void {
    this.group.position.set(cam.x, 0, cam.z);
    // 해와 달: 6시에 동쪽에서 떠서 12시에 가장 높고 18시에 서쪽으로 진다
    const th = ((hour - 6) / 12) * Math.PI;
    const sx = Math.cos(th), sy = Math.sin(th), sz = 0.3;
    const l = Math.hypot(sx, sy, sz);
    this.sun.position.set((sx / l) * DIST, cam.y + (sy / l) * DIST, (sz / l) * DIST);
    this.moon.position.set((-sx / l) * DIST, cam.y + (-sy / l) * DIST, (-sz / l) * DIST);
    const cover = 1 - Math.min(1, clouds * 1.1);
    this.sun.material.opacity = Math.max(0, Math.min(1, sy * 3)) * cover;
    this.moon.material.opacity = Math.max(0, Math.min(1, -sy * 3)) * cover;
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - daylight * 2.2) * cover;
    this.stars.position.y = cam.y;

    // 하늘 색: 한밤 → (해돋이 주황) → 낮, 날씨에 따라 회색으로
    const t = Math.min(1, daylight);
    mix(this.color, this.night, this.day, t);
    const dusk = Math.sin(Math.PI * t) * (t > 0 && t < 1 ? 1 : 0);
    mix(this.color, this.color, this.dusk, 0.38 * dusk);
    this.grey.setRGB(0.5 * (0.25 + 0.75 * t), 0.55 * (0.25 + 0.75 * t), 0.6 * (0.25 + 0.75 * t));
    mix(this.color, this.color, this.grey, Math.min(0.85, clouds * 0.55 + storm * 0.35));
    if (flash > 0) this.color.setRGB(Math.min(1, this.color.r + flash * 0.7), Math.min(1, this.color.g + flash * 0.7), Math.min(1, this.color.b + flash * 0.75));

    // 구름: 양에 따라 나타나고, 바람 방향으로 흘러가며, 밤·폭풍에는 어둡다
    const drift = time * 3.2;
    const bright = (0.18 + 0.82 * t) * (1 - storm * 0.55);
    this.tmp.setRGB(bright, bright, bright * 1.02);
    this.cloudMat.color.copy(this.tmp);
    for (const c of this.clouds) {
      const show = clouds > c.threshold * 0.8 + 0.05;
      c.mesh.visible = show;
      if (!show) continue;
      const wx = c.bx + windX * drift - cam.x, wz = c.bz + windZ * drift - cam.z;
      const px = ((((wx % CLOUD_AREA) + CLOUD_AREA) % CLOUD_AREA) - CLOUD_AREA / 2);
      const pz = ((((wz % CLOUD_AREA) + CLOUD_AREA) % CLOUD_AREA) - CLOUD_AREA / 2);
      c.mesh.position.set(px, CLOUD_Y - storm * 25, pz);
    }
  }

  dispose(): void {
    this.group.parent?.remove(this.group);
  }
}
