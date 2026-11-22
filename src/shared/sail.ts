/**
 * 돛의 바람 힘 모델 (순수 함수, 물리 엔진·렌더링과 무관).
 *
 * 돛 한 칸을 평평한 판(면적 A)으로 본다. 판에 부는 "겉보기 바람" = 참바람 - 돛 점의 속도.
 * 돛의 각도(trim)는 플레이어가 줄로 직접 정한다: 붐이 선체 중심선에서 우현 쪽으로 trim(rad) 만큼 벌어진다 (음수 = 좌현).
 * 폄(set) 은 펼친 정도 0~1 (접으면 면적이 줄어든다).
 * 판이 받는 힘은 판에 수직인 방향으로 N = K·A·|V|²·sinα (α = 겉보기 바람과 판이 이루는 각), 바람 방향의 기생 항력 K·cd·A·|V|².
 * 돛을 바람에 너무 가깝게 맞추면(α≈0) 펄럭여서 힘이 없고, 너무 벌리면 바람이 받는 쪽이 뒤집힌다 — 알맞은 각은 플레이어가 찾는다.
 * 배가 달리면 그 속도만큼 겉보기 바람이 앞으로 기운다.
 *
 * 좌표: 월드 수평(x,z). 선수 방향 f=(fx,fz), 우현 r=(rx,rz) 단위벡터.
 */

export interface SailParams {
  /** 힘 계수 (질량단위·m/s² 를 면적 1 · 바람 1 m/s 당) */
  k: number;
  /** 바람 방향의 기생 항력 비율 */
  cd: number;
}

/**
 * 돛 한 칸(면적 area)이 받는 수평 힘을 out[0..1] = (Fx, Fz) 로 쓴다.
 * wind: 참바람 속도(불어 가는 방향, m/s), v: 돛 점의 속도, set: 폄 0~1, trim: 붐 각도 (rad, + = 우현)
 */
export function sailForce(
  p: SailParams, area: number, set: number, trim: number,
  windX: number, windZ: number, vx: number, vz: number,
  fx: number, fz: number, rx: number, rz: number,
  out: Float64Array | number[],
): void {
  out[0] = 0;
  out[1] = 0;
  if (set <= 0) return;
  // 겉보기 바람(흐르는 방향)을 선체 좌표(x = 우현, y = 선수)로
  const ax = windX - vx, az = windZ - vz;
  const speed2 = ax * ax + az * az;
  if (speed2 < 0.0025) return;
  const speed = Math.sqrt(speed2);
  const sx = ax * rx + az * rz;
  const sy = ax * fx + az * fz;
  // 판(붐)의 방향: 뒤쪽으로 뻗고 trim 만큼 우현 쪽으로 벌어진다
  const cx = Math.sin(trim), cy = -Math.cos(trim);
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
