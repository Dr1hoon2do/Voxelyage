/** GameRenderer — Three.js 장면, 카메라, 안개, 조준 상자, 먼바다 */
import * as THREE from 'three';
import { CONFIG } from '../../shared/core/config';
import { SEA_LEVEL } from '../../shared/core/constants';

const lin = (c: [number, number, number]) => new THREE.Color().setRGB(c[0], c[1], c[2]);

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly materials: { solid: THREE.MeshBasicMaterial; water: THREE.MeshBasicMaterial; mask: THREE.MeshBasicMaterial };
  readonly hitBox: THREE.LineSegments;
  private readonly ring: THREE.Mesh;
  private readonly touch: boolean;
  private viewDist = 96;
  private under = false;
  private readonly sky = lin(CONFIG.render.sky);
  private readonly deep = lin(CONFIG.render.underwater);

  constructor(
    canvas: HTMLCanvasElement,
    touch: boolean,
  ) {
    this.touch = touch;
    const r = CONFIG.render;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: touch ? r.antialias.touch : r.antialias.desktop });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, touch ? r.pixelRatio.touch : r.pixelRatio.desktop));

    this.camera = new THREE.PerspectiveCamera(r.fov, 1, r.near, r.far);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera); // 1인칭 도구 모델이 카메라에 붙는다
    this.scene.background = this.sky.clone();
    this.scene.fog = new THREE.Fog(this.sky.getHex(), 40, 90);

    this.materials = {
      solid: new THREE.MeshBasicMaterial({ vertexColors: true }),
      water: new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: r.waterOpacity,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      // 선체 안쪽(건조 영역)의 부피: 색은 그리지 않고 깊이만 써서, 그 뒤쪽의 물이 그려지지 않게 한다
      mask: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true }),
    };

    this.hitBox = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.005, 1.005, 1.005)),
      new THREE.LineBasicMaterial({ color: 0xffffff }),
    );
    this.hitBox.visible = false;
    this.hitBox.matrixAutoUpdate = true;
    this.scene.add(this.hitBox);

    // 청크가 로드된 범위 밖의 먼바다: 안개에 완전히 묻히는 거리에서 수면과 이어진다
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(1, 4000, 48, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: lin(r.waterColor).multiplyScalar(0.9), side: THREE.DoubleSide }),
    );
    this.ring.position.y = SEA_LEVEL - 0.12;
    this.scene.add(this.ring);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** 해상도 배율 (설정). 기기 기본 픽셀 비율 상한에 곱한다 */
  setRenderScale(scale: number): void {
    const r = CONFIG.render;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, (this.touch ? r.pixelRatio.touch : r.pixelRatio.desktop) * scale));
    this.resize();
  }

  /** 청크 시야 반경(블록)에 맞춰 안개와 먼바다를 맞춘다 */
  setViewDistance(blocks: number): void {
    this.viewDist = blocks;
    this.ring.scale.setScalar(1);
    this.ring.geometry.dispose();
    this.ring.geometry = new THREE.RingGeometry(blocks * 0.97, 4000, 48, 1).rotateX(-Math.PI / 2);
    this.applyFog();
  }

  private applyFog(): void {
    const fog = this.scene.fog as THREE.Fog;
    const r = CONFIG.render;
    if (this.under) {
      fog.near = 1;
      fog.far = 34;
      fog.color.copy(this.deep);
    } else {
      fog.near = this.viewDist * r.fogNear;
      fog.far = this.viewDist * r.fogFar;
      fog.color.copy(this.sky);
    }
    (this.scene.background as THREE.Color).copy(fog.color);
  }

  /** 카메라가 물속(선체 안쪽 제외)이면 시야를 푸르게 흐리게 한다 */
  setUnderwater(on: boolean): void {
    if (on === this.under) return;
    this.under = on;
    this.applyFog();
  }

  resize(): void {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** 카메라 위치·방향 (보간된 값을 받는다) */
  placeCamera(x: number, y: number, z: number, yaw: number, pitch: number, sprinting: boolean): void {
    this.camera.position.set(x, y, z);
    this.camera.rotation.set(pitch, yaw, 0);
    const fov = CONFIG.render.fov + (sprinting ? 3 : 0);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.ring.position.x = x;
    this.ring.position.z = z;
  }

  lookDirection(out: THREE.Vector3): THREE.Vector3 {
    return this.camera.getWorldDirection(out);
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
