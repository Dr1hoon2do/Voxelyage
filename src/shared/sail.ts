/**
 * 돛의 바람 힘 모델 (순수 함수, 물리 엔진·렌더링과 무관).
 *
 * 돛 한 칸을 평평한 판(면적 A)으로 본다. 판에 부는 "겉보기 바람" = 참바람 - 돛 점의 속도.
 * 돛은 바람의 반대(풍하) 쪽으로 붐을 내밀고, 세팅(throttle)만큼 펴서 자동으로 알맞은 각도로 맞춘다:
 *   겉보기 바람이 뱃머리에서 φ 만큼 벌어져 있으면 돛은 선체 중심선에서 θ = clamp(φ - αopt, 0, 90°) 를 내민다.
 *   → 받음각 α = φ - θ. 뱃머리에 너무 가까운 바람(φ < αopt)에서는 θ=0 이라 판이 바람과 거의 나란해서 힘이 거의 없다 (맞바람 금지 영역).
 * 판이 받는 힘은 판에 수직인 방향으로 N = K·A·|V|²·sinα, 바람 방향의 기생 항력 K·cd·A·|V|².
 * 수직 성분은 배의 키(옆 저항)가 받아 내고 앞 성분이 배를 민다. 바람이 뒤에서 오면 돛을 가로로 펴서 최대 추진력(α=90°).
 * 배가 달리면 그 속도만큼 겉보기 바람이 앞으로 기운다 (그래서 옆바람에서 달릴수록 바람각이 좁아진다).
 *
 * 좌표: 월드 수평(x,z). 선수 방향 f=(fx,fz), 우현 r=(rx,rz) 단위벡터.
 */

export interface SailParams {
  /** 힘 계수 (질량단위·m/s² 를 면적 1 · 바람 1 m/s 당) */
  k: number;
  /** 받음각 목표 (rad) */
  alphaOpt: number;
  /** 바람 방향의 기생 항력 비율 */
  cd: number;
  /** 돛을 뒤로 거는(후진) 힘 비율 */
  back: number;
}

/**
 * 돛 한 칸(면적 area)이 받는 수평 힘을 out[0..1] = (Fx, Fz) 로 쓴다.
 * wind: 참바람 속도(불어 가는 방향, m/s), v: 돛 점의 속도, set: 돛 세팅 (0 = 접음, 1 = 완전히 폄, 음수 = 뒤로 걸기)
 */
export function sailForce(
  p: SailParams, area: number, set: number,
  windX: number, windZ: number, vx: number, vz: number,
  fx: number, fz: number, rx: number, rz: number,
  out: Float64Array | number[],
): void {
  out[0] = 0;
  out[1] = 0;
  if (set === 0) return;
  // 겉보기 바람(흐르는 방향)을 선체 좌표(x = 우현, y = 선수)로
  const ax = windX - vx, az = windZ - vz;
  const speed2 = ax * ax + az * az;
  if (speed2 < 0.0025) return;
  const speed = Math.sqrt(speed2);
  const sx = ax * rx + az * rz; // 우현 쪽 성분
  const sy = ax * fx + az * fz; // 선수 쪽 성분
  if (set < 0) {
    // 돛을 뒤로 건다: 선수 방향을 거스르는 힘 (set 이 음수)
    const b = set * p.back * p.k * area * speed2;
    out[0] = b * fx;
    out[1] = b * fz;
    return;
  }
  // 바람이 어느 쪽에서 오는가: 불어 오는 방향 = -흐름. φ = 뱃머리에서 잰 각 (+ 우현)
  const phi = Math.atan2(-sx, -sy);
  const side = phi >= 0 ? 1 : -1;
  const absPhi = Math.abs(phi);
  const theta = Math.min(Math.PI / 2, Math.max(0, absPhi - p.alphaOpt)); // 중심선에서 풍하 쪽으로 내민 각
  // 판(붐)의 방향: 뒤쪽·풍하 쪽
  const cx = -side * Math.sin(theta), cy = -Math.cos(theta);
  // 흐름 방향(선체 좌표 단위벡터)
  const ux = sx / speed, uy = sy / speed;
  const sinA = Math.abs(ux * cy - uy * cx);
  // 판에 수직인 방향 중 흐름 쪽을 향하는 것
  let nx = cy, ny = -cx;
  if (nx * ux + ny * uy < 0) {
    nx = -nx;
    ny = -ny;
  }
  const q = p.k * area * set * speed2;
  const Fx = q * (sinA * nx + p.cd * ux);
  const Fy = q * (sinA * ny + p.cd * uy);
  out[0] = Fx * rx + Fy * fx;
  out[1] = Fx * rz + Fy * fz;
}
