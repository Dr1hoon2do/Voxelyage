/**
 * Atmosphere — 낮밤·날씨의 화면 효과를 한데 묶어 매 프레임 갱신한다:
 * 하늘(해·달·별·구름)과 하늘·안개 색, 장면 밝기(SceneLight), 비. 시뮬레이션(월드 시계·날씨)을 읽기만 한다.
 */
import * as THREE from 'three';
import type { Sim } from '../../shared/sim';
import type { GameRenderer } from './renderer';
import { RainView } from './rain';
import { SceneLight } from './lighting';
import { Sky } from './sky';
import { BiomeAmbience } from './biomeAmbience';

export class Atmosphere {
  private readonly sky: Sky;
  private readonly rain: RainView;
  private readonly light = new SceneLight();
  private readonly biome = new BiomeAmbience();
  private readonly cam = new THREE.Vector3();

  constructor(private readonly gl: GameRenderer) {
    this.sky = new Sky(gl.scene);
    this.rain = new RainView(gl.scene);
  }

  update(sim: Sim, time: number, underwater: boolean): void {
    const w = sim.weather.at();
    const clock = sim.clock;
    const d = clock.daylight;
    const wind = sim.wind();
    this.gl.camera.getWorldPosition(this.cam);
    this.sky.update(clock.hour, d, w.clouds, w.storm, w.flash, wind.x, wind.z, time, this.cam);
    this.light.update(d, w.clouds, w.storm, w.flash);
    // 바이옴마다 하늘·빛의 색과 안개 거리가 달라진다 (경계를 지나면 서서히 바뀐다)
    this.biome.update(sim.seed, this.cam.x, this.cam.z, time);
    this.sky.color.multiply(this.biome.tint);
    this.light.tint(this.biome.tint);
    // 비·폭풍에는 시야가 짧아진다
    this.gl.setAtmosphere(this.sky.color, this.light.ambient, (1 - 0.45 * w.rain - 0.2 * w.storm) * this.biome.fog);
    this.rain.update(w.rain, time, this.cam, wind.x, wind.z, underwater);
  }

  dispose(): void {
    this.sky.dispose();
    this.rain.dispose();
  }
}
