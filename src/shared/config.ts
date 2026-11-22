/**
 * 게임 설정. 숫자는 모두 여기서 고친다 (대구멍 강하의 config.js 와 같은 방식).
 */
export const CONFIG = {
  /* ---------- 월드 생성 ---------- */
  world: {
    maxGenY: 100, // 이 높이 위 청크는 항상 빈 공간
    seabedDepth: 16, // 해저 평균 깊이 (SEA_LEVEL 기준)
    seabedWobble: 10,
    shoalChance: 0.34, // 얕은 여울(좌초 위험)이 생기는 정도 (0~1, 클수록 많음)
    island: {
      spacing: 360, // 섬 후보 지역 한 변
      margin: 95, // 지역 가장자리 여백 (이웃 섬과의 최소 간격)
      chance: 0.85,
      radius: [30, 62] as [number, number],
      height: [10, 26] as [number, number],
      origin: { radius: 54, height: 24 }, // 시작 섬 (월드 중심 고정)
      treeSpacing: 6,
      treeChance: 0.5,
    },
    waterFillPerTick: 64, // 물이 번지는 속도 (틱당 칸 수)
  },

  /* ---------- 선박 물리 ---------- */
  ship: {
    gravity: 14,
    substeps: 2,
    waterDensity: 1,
    // 선체 로컬 좌표계: x = 가로, y = 세로, z = 앞뒤 (선수 = -z)
    dragLat: 2.6, // 옆으로 밀리는 것을 강하게 막는다 (용골)
    dragVert: 2.2,
    dragFwd: 0.22,
    sailThrust: 4.5, // 돛 블록 하나당 최대 추진력 (시작 선박 기준 순항 약 6 m/s)
    sailLever: 0.12, // 돛 힘이 선수를 숙이는 정도. 크면 추진력이 선수를 물에 박아 속도가 오히려 떨어진다
    throttleMin: -0.25,
    throttleRate: 0.5, // 초당 돛 조절량
    rudder: 1.15, // 최대 방향타 각가속도 (rad/s²)
    rudderSpeedRef: 3, // 이 속도 이상이면 방향타가 최대로 듣는다
    contactK: 4200, // 지형 접촉 스프링
    contactD: 34, // 접촉 감쇠 (다가올 때)
    contactDSep: 130, // 접촉 감쇠 (멀어질 때). 다가올 때보다 크게 잡아 떨어져도 덜 튕긴다 (임계 감쇠 2√K≈130)
    friction: 0.6, // 지형과 닿아 미끄러질 때의 마찰 계수
    frictionDamp: 40, // 저속에서 마찰이 떨리지 않게 하는 점성 상한 (1/s)
    massUnitKg: 1000, // 선박 질량 단위(물 = 1) 하나가 몇 kg 인가. 충격 에너지(J) 계산용
    sleepAfter: 2.5, // 이 시간(초) 동안 가만히 있으면 freeze
    sleepSpeed: 0.08, // 이보다 느리면 가만히 있는 것 (m/s, rad/s×0.6)
    maxSpeed: 26,
    maxAngular: 3,
    assembleMax: 4000, // 조립 가능한 최대 블록 수
    wind: { turnA: 0.55, turnB: 0.3 },
  },

  /* ---------- 플레이어 ---------- */
  player: {
    width: 0.6,
    height: 1.8,
    eye: 1.62,
    pickupReach: 3.2, // 상호작용 버튼으로 아이템을 주울 수 있는 거리(m)
    bodyMass: 75, // 맨몸 무게(kg). 짐 무게가 더해져 올라선 구조물을 누른다
    walk: 5,
    sprint: 7.5,
    fly: 13,
    flySprint: 26,
    groundAccel: 14,
    airAccel: 4,
    gravity: 28,
    jump: 9,
    maxFall: 48,
    reach: 6,
    pitchLimit: 1.55,
    swim: { speedMul: 0.62, accel: 8, up: 3.6, down: 3.6, sink: 1.1, hop: 8, climb: 5.6, floatUp: 1.4 },
    mouseSensitivity: 0.0022,
  },

  /* ---------- 렌더링 ---------- */
  render: {
    viewRadius: { desktop: 6, touch: 4 }, // 수평 청크 반경
    viewHeight: { desktop: 2, touch: 2 }, // 수직 청크 반경
    pixelRatio: { desktop: 1.5, touch: 1.25 },
    antialias: { desktop: true, touch: false },
    fov: 72,
    near: 0.08,
    far: 600,
    sky: [0.55, 0.74, 0.92] as [number, number, number],
    underwater: [0.05, 0.24, 0.4] as [number, number, number],
    fogNear: 0.5,
    fogFar: 0.96,
    waterColor: [0.1, 0.4, 0.74] as [number, number, number], // 선형 RGB
    waterOpacity: 0.62,
    streamBudgetMs: { loading: 30, play: 7, menu: 12 },
  },

  /* ---------- 터치 조작 (대구멍 강하와 동일) ---------- */
  touch: {
    joystickSize: 108,
    joystickColor: '#f0bd62',
    sprintAt: 0.94, // 이동 스틱을 이 비율 이상 밀면 달리기
    dragSensitivity: 0.0055, // 드래그 1px 당 회전(rad) 기본값. 사용자 감도 배율이 곱해진다
    tapMaxMove: 12, // 이보다 적게 움직이고 떼면 탭 (놓기 버튼)
    sensRange: [0.4, 2.5] as [number, number], // 시점 감도 배율 범위
  },

  /* ---------- 작업(채굴) / 소지 ---------- */
  work: {
    humanPower: 75, // 사람이 오래 낼 수 있는 일률 (W)
    timeScale: 40, // 현실 시간 ÷ 이 값 = 게임 시간. 흙 한 칸: 현실 약 1.5시간 → 게임 약 2분15초
    impactEfficiency: 0.3, // 충격 에너지 중 칸을 부수는 데 쓰이는 비율
    impactMinSpeed: 1.8, // 이보다 느린 접촉은 피해를 주지 않는다 (m/s)
  },
  inventory: {
    pockets: 12, // 주머니·손에 담을 수 있는 질량 (kg)
    comfort: 25, // 이 무게(몸이 느끼는)까지는 보통 속도
    maxWeight: 90, // 이 무게에서 가장 느려진다
  },

  save: { autosaveSec: 30 },
};
