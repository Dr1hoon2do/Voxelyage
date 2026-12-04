/**
 * SceneLight — 장면 전체의 밝기(낮밤·날씨·번개)와 등불 빛.
 * 모든 MeshBasicMaterial 의 마지막 색에 '주변광'을 곱한다 (three 의 셰이더를 한 번 고쳐서 모든 재질에 적용).
 * 고체 지형 재질은 정점마다 구워 둔 등불 빛(glow 속성)도 더해, 밤에 등불 가까운 면이 따뜻하게 밝아진다.
 * 하늘·구름·별처럼 조명을 받지 않는 것은 markUnlit 으로 뺀다.
 */
import * as THREE from 'three';

const LIGHT = { value: new THREE.Vector3(1, 1, 1) };
const NIGHT = { value: 0 };
const LAMP = { value: new THREE.Vector3(1.0, 0.78, 0.45) };

let installed = false;

/** 셰이더 수정을 한 번만 설치한다 */
export function installSceneLight(): void {
  if (installed) return;
  installed = true;
  THREE.MeshBasicMaterial.prototype.onBeforeCompile = function (this: THREE.MeshBasicMaterial, shader: THREE.WebGLProgramParametersWithUniforms) {
    if (this.userData.unlit) return;
    const glow = !!this.userData.glow;
    shader.uniforms.uLight = LIGHT;
    shader.uniforms.uNight = NIGHT;
    shader.uniforms.uLampColor = LAMP;
    let vs = shader.vertexShader;
    let fs = shader.fragmentShader;
    if (glow) {
      vs = 'attribute float glow;\nvarying float vGlow;\n' + vs.replace('#include <color_vertex>', '#include <color_vertex>\n\tvGlow = glow;');
    }
    fs =
      'uniform vec3 uLight;\nuniform float uNight;\nuniform vec3 uLampColor;\n' +
      (glow ? 'varying float vGlow;\n' : '') +
      fs.replace(
        '#include <opaque_fragment>',
        glow
          ? 'outgoingLight = outgoingLight * uLight + diffuseColor.rgb * uLampColor * (vGlow * uNight * 1.35);\n\t#include <opaque_fragment>'
          : 'outgoingLight = outgoingLight * uLight;\n\t#include <opaque_fragment>',
      );
    shader.vertexShader = vs;
    shader.fragmentShader = fs;
  };
  // 같은 셰이더 함수라서 조명 있는/없는 재질의 프로그램 캐시가 섞이지 않게 키를 가른다
  THREE.MeshBasicMaterial.prototype.customProgramCacheKey = function (this: THREE.MeshBasicMaterial) {
    return this.userData.unlit ? 'unlit' : this.userData.glow ? 'lit-glow' : 'lit';
  };
}

/** 조명을 받지 않는 재질로 표시한다 (하늘, 해·달, 구름, 별, 입자 등) */
export function markUnlit<T extends THREE.Material>(m: T): T {
  m.userData.unlit = true;
  return m;
}

/** 등불 빛을 받는 지형 재질로 표시한다 (정점에 glow 속성이 있어야 한다) */
export function markGlow<T extends THREE.Material>(m: T): T {
  m.userData.glow = true;
  return m;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class SceneLight {
  /** 주변광 색 (곱해진다). 낮 (1,1,1) → 한밤 어둡고 푸른빛 */
  readonly ambient = new THREE.Color(1, 1, 1);

  /**
   * daylight: 0(한밤)~1(한낮). clouds/storm: 날씨. flash: 번개 0~1.
   * 새벽·해질녘에는 따뜻한 주황빛이 돈다.
   */
  update(daylight: number, clouds: number, storm: number, flash: number): void {
    const d = daylight;
    const dusk = Math.sin(Math.PI * d) * (d > 0 && d < 1 ? 1 : 0); // 해돋이·해넘이 사이에서만
    let r = lerp(0.1, 1, d), g = lerp(0.13, 1, d), b = lerp(0.26, 1, d);
    r += 0.12 * dusk * (1 - d);
    g -= 0.04 * dusk;
    b -= 0.1 * dusk * d;
    const gray = 1 - 0.22 * clouds - 0.2 * storm;
    r *= gray; g *= gray; b *= gray;
    const f = flash * 0.9;
    this.ambient.setRGB(Math.min(1.3, r + f), Math.min(1.3, g + f), Math.min(1.3, b + f));
    LIGHT.value.set(this.ambient.r, this.ambient.g, this.ambient.b);
    NIGHT.value = Math.max(0, 1 - d * 1.15);
  }

  /** 장면 전체 빛에 색을 곱한다 (update 다음에 부른다) */
  tint(c: THREE.Color): void {
    this.ambient.multiply(c);
    LIGHT.value.set(this.ambient.r, this.ambient.g, this.ambient.b);
  }
}
