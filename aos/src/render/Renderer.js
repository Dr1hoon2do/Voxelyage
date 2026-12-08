import * as THREE from 'three';
import { $ } from '../util/dom.js';
import { clamp } from '../util/math.js';

/* ------------------------------ 렌더러/씬 ------------------------------ */
/* 화면 비율이 달라도 같은 범위가 보이도록: 3D 화면은 가로 시야폭(VIEW_W) 고정 + 화면 비율을 [ASP_MIN, ASP_MAX] 안으로 제한한다.
   범위를 벗어나는 화면(아주 길쭉/정사각형에 가까움)은 남는 부분을 검은 여백으로 두고 HUD만 전체 화면에 올린다. */
const VIEW_W = 26, ASP_MIN = 1.85, ASP_MAX = 2.15, CAM_D = Math.hypot(15.2, 11.8);
const fitFov = (aspect) => 2 * Math.atan((VIEW_W / 2 / aspect) / CAM_D) * 180 / Math.PI;

/** three.js 렌더러 + 씬 + 카메라 + 조명 + 화질/리사이즈. 게임당 하나(`gfx`). */
export class Renderer {
  constructor() {
    this.canvas = $('gl');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    const SKY = 0x9cc4e4;
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 48, 120);
    this.camera = new THREE.PerspectiveCamera(36, 2, 0.5, 220);
    this.hemi = new THREE.HemisphereLight(0xdcecff, 0x4b6a3c, 1.05);
    this.scene.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xfff0d0, 2.1);
    sun.position.set(-14, 30, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 22, bottom: -22, near: 1, far: 80 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.04;
    this.scene.add(sun, sun.target);
    this.Q = { dpr: Math.min(window.devicePixelRatio || 1, 1.6), level: 1 };
    this.UI = { dpr: 1, w: 1, h: 1, vx: 0, vy: 0, vw: 1, vh: 1, ctx: $('ui').getContext('2d') };
    window.addEventListener('resize', () => this.resize());
  }
  applyQuality() {
    const { renderer, sun, scene } = this;
    const lv = this.Q.level; // 0 낮음 1 보통 2 높음
    const base = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(lv === 0 ? Math.min(base, 1) : lv === 1 ? Math.min(base, 1.5) : base);
    renderer.shadowMap.enabled = lv > 0; sun.castShadow = lv > 0;
    scene.traverse((o) => { if (o.isSkinnedMesh) o.castShadow = lv >= 2 || !!o.userData.hero; if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { m.needsUpdate = true; }); } });
    this.resize();
  }
  resize() {
    const { canvas, renderer, camera, UI } = this;
    const w = window.innerWidth, h = window.innerHeight, a = clamp(w / h, ASP_MIN, ASP_MAX);
    let vw = w, vh = h; if (w / h > a) vw = Math.round(h * a); else vh = Math.round(w / a);
    const vx = Math.round((w - vw) / 2), vy = Math.round((h - vh) / 2);
    canvas.style.inset = 'auto'; canvas.style.left = vx + 'px'; canvas.style.top = vy + 'px'; canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
    renderer.setSize(vw, vh, false);
    camera.aspect = vw / vh; camera.fov = fitFov(vw / vh); camera.updateProjectionMatrix();
    const ui = $('ui'), d = Math.min(window.devicePixelRatio || 1, 2);
    ui.width = w * d; ui.height = h * d; UI.dpr = d; UI.w = w; UI.h = h; UI.vx = vx; UI.vy = vy; UI.vw = vw; UI.vh = vh;
  }
  render() { this.renderer.render(this.scene, this.camera); }
}

export const gfx = new Renderer();
export const { canvas, renderer, scene, camera, hemi, sun, Q, UI } = gfx;
export const applyQuality = () => gfx.applyQuality();
export const resize = () => gfx.resize();
