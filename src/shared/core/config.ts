/**
 * 게임 설정. 숫자는 모두 여기서 고친다 (대구멍 강하의 config.js 와 같은 방식).
 */
export const CONFIG = {
  /* ---------- 월드 생성 ---------- */
  /* ---------- 시간 ---------- */
  time: {
    dayRealSeconds: 1200, // 게임 하루 = 현실 20분
    startHour: 8, // 새 게임은 아침 8시에 시작
  },

  /* ---------- 체력·기력 ---------- */
  vitals: {
    maxHealth: 100,
    maxStamina: 100,
    healthRegen: 0.9, // 초당 (배부를 때, 기력이 남았을 때)
    staminaRegen: { rest: 16, walk: 9 }, // 초당
    sprintDrain: 11, // 초당
    swimDrain: 3.2, // 초당 (헤엄치는 동안)
    jumpCost: 8,
    swingCost: 3.5, // 한 번 휘두를 때 (캐기·공격)
    exhaustedBelow: 1, // 이 아래로 떨어지면 지친 상태가 되어 달리기·점프 불가
    recoverAt: 25, // 지친 상태는 기력이 이만큼 찰 때까지 이어진다
    fallSafeSpeed: 14, // 이 속도(m/s)까지 떨어져도 다치지 않는다 (플레이어 중력 28 에서 약 3.5m 높이)
    fallDamagePerSpeed: 7, // 넘은 속도 1 m/s 당 피해
    starveDamage: 0.7, // 굶었을 때 초당
    breathSeconds: 22, // 숨 참는 시간
    drownDamage: 9, // 숨이 다했을 때 초당
  },

  /* ---------- 생존 ---------- */
  survival: {
    hungerDays: 4, // 배부른 상태에서 굶주림까지 걸리는 게임 일수 (앞 60%, 뒤 40% 막대)
    lowBelow: 0.4, // 뒤 막대 구간: 이 아래면 허기·갈증 디버프
    debuffLow: 0.1, // 뒤 막대 구간의 이동 속도·기력 회복 감소 (허기와 갈증은 합산)
    debuffZero: 0.2, // 0%일 때의 감소
    starveDayDamage: 100, // 0%일 때 게임 하루 동안 줄어드는 체력 (허기와 갈증 각각)
    thirstMaxMl: 2500, // 수분 최대 (하늘색 1500 + 파란색 1000)
    thirstDayMl: 1000, // 하루 줄어드는 수분
    drinkMlPerSec: 100, // 마시는 속도
    saltStepMl: 250, // 바닷물 이만큼 마실 때마다 상태이상 1단계
    saltMaxStage: 5,
    saltStageSec: 60, // 단계 x 이 값(초)이 지속시간
    saltDrainPerStage: 0.2, // 단계마다 수분 감소 증가 비율
  },

  world: {
    maxGenY: 100, // 이 높이 위 청크는 항상 빈 공간
    seabedDepth: 16, // 얕은 바다의 해저 깊이 (SEA_LEVEL 기준)
    deepDepth: 33, // 망망대해(깊은 바다)의 해저 깊이
    deepChance: 0.45, // 깊은 바다가 차지하는 비율 (0~1)
    seabedWobble: 8,
    shoalChance: 0.1, // 얕은 여울(좌초 위험)이 생기는 정도 (0~1, 클수록 많음)
    island: {
      spacing: 1000, // 섬 후보 지역 한 변
      margin: 170, // 지역 가장자리 여백 (이웃 섬과의 최소 간격)
      chance: 0.7,
      radius: [90, 210] as [number, number],
      height: [16, 34] as [number, number],
      origin: { radius: 70, height: 24 }, // 시작 섬 (월드 중심 고정)
      treeSpacing: 6,
      treeChance: 0.5,
    },
    // 월드 생성 v2: 대륙 (최소 500 x 500 블록). 서로 멀리 떨어져 있어서 대륙 사이는 항해해야 한다
    continent: {
      spacing: 2400, // 대륙 후보 지역 한 변
      margin: 700, // 지역 가장자리 여백 (이웃 대륙과의 중심 간격은 2 x 이 값 이상이라 해안이 겹치지 않는다)
      chance: 0.85,
      radius: [300, 450] as [number, number],
      height: [26, 46] as [number, number],
      origin: { radius: 320, height: 34 }, // 시작 대륙 (월드 중심 고정)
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
    windSpeed: 8, // 참바람 속도 (m/s)
    // 닻: 구조물에 로프(최대 길이 관절)로 매인 무거운 공 강체. 바닥에 닿으면 파고들어(중력 배율 bite) 마찰로 버틴다. 버티는 힘 = friction·mass·g·bite
    anchor: { length: 24, hoistSpeed: 2.2, catchDist: 2.5, radius: 0.3, mass: 0.5, drag: 5, friction: 1.5, bite: 120 },
    // 돛: 한 칸을 평평한 판으로 보고 겉보기 바람에서 힘을 구한다 (sail.ts)
    sail: {
      k: 0.4, // 힘 계수 (뒷바람 비스듬한 항로에서 약 6 m/s 가 되도록 맞춤)
      area: 1, // 돛 한 칸의 면적 (m²)
      cd: 0.05, // 바람 방향의 기생 항력 비율
      lever: 0.12, // 돛 힘이 걸리는 높이 배율. 풀세일 옆바람이면 30° 넘게 기울고, 더 세게 받거나 키를 급히 꺾으면 뒤집힌다. 돛을 줄이면 덜 기운다
      setRate: 0.35, // 초당 펴고 접는 양 (줄을 당기는 속도)
      trimRate: 0.5, // 초당 돛 각도 변화 (rad)
      trimMax: Math.PI / 2, // 돛 각도 한계 (rad, 90° = 선체와 직각)
    },
    // 방향타: 방향타 블록 한 칸이 물에 잠겨 앞으로 갈 때 옆으로 미는 힘 = k·A·v²·각도. 조타륜은 방향타 각도(−1~1)를 돌린다
    // 용골: 물에 잠긴 칸이 옆으로 밀리는 것을 크게 막는다 (칸마다 옆 저항 lat, 앞뒤 저항 fwd)
    keel: { lat: 30, fwd: 0.04 },
    // 노: 노 블록 한 개가 젓는 동안 선수 방향으로 미는 힘(날 부분이 물에 잠겨야 한다). 날은 칸에서 뱃전 바깥 reach m, 아래 depth m
    oar: { force: 60, reach: 2.2, depth: 1.7 },
    rudder: { k: 3.4, maxAngle: 0.55, wheelRate: 1.2 },
    friction: 0.6, // 지형·구조물 접촉 마찰 계수 (엔진에 전달)
    massUnitKg: 1000, // 선박 질량 단위(물 = 1) 하나가 몇 kg 인가. 충격 에너지(J) 계산용
    sleepAfter: 2.5, // 이 시간(초) 동안 가만히 있으면 freeze
    sleepSpeed: 0.08, // 이보다 느리면 가만히 있는 것 (m/s, rad/s×0.6)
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
    sneakMul: 0.4, // 웅크리면 걷기 속도의 40%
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
    viewRadius: { desktop: 8, touch: 5 }, // 정밀 청크가 그려지는 수평 청크 반경 (그 너머는 먼 지형 LOD: client/render/lodTerrain.ts)
    viewHeight: { desktop: 2, touch: 2 }, // 수직 청크 반경
    pixelRatio: { desktop: 1.5, touch: 1.25 },
    antialias: { desktop: true, touch: false },
    fov: 72,
    near: 0.08,
    far: 600, // 카메라 먼 평면의 최소값 (보이는 거리에 맞춰 더 늘어난다)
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

  /* ---------- 충돌 피해 / 소지 (블록 피해 규칙은 world/damage.ts, 재료 능력치는 world/materials.ts) ---------- */
  /** 풀 다시 자라기 (systems/regrowth.ts) */
  regrow: {
    samplesPerSec: 6, // 플레이어마다 초당 살펴보는 칸 수
    radius: 48, // 플레이어 둘레 반경(m)
    chance: 0.25, // 살펴본 칸에 풀이 돋을 확률
    rainMul: 2.5, // 비 올 때 배율
    crowd: 7, // 5x5 안에 풀이 이만큼 있으면 더 안 심는다
    scanUp: 8,
    scanDown: 16,
  },
  /** 수레: 짐 무게(kg)별로 끌 수 있는 정도. 기준 무게(inventory.base)의 배수로 정한다 */
  cart: {
    hard: 25, // 짐이 기준 무게의 이 배수(300kg)를 넘으면 사람 힘으로는 못 끈다. 그 아래는 무게만큼 물리로 덜 가속될 뿐 따로 힘을 깎지 않는다
    kgPerUnit: 33, // 구조물 질량 단위 하나가 몇 kg 인가 (짐이 가속을 얼마나 늦추는지 계산용)
    steer: 4, // 바퀴가 구르는 방향과 끄는 방향이 어긋나면 수레를 돌려 맞추는 세기 (회전 가속, 1/s²)
    leashFloor: 0.3, // 줄이 끝까지 당겨져도 플레이어 속도는 이 배율 밑으로 안 내려간다
    maxAccel: 11, // 바퀴가 있을 때 손잡이가 낼 수 있는 가속 (m/s²). 45° 경사를 오를 만큼(중력 14 x sin45)
    dragAccel: 4, // 바퀴가 없을 때 (땅에 끌려서 이 가속으로는 거의 못 움직인다) // 편하게 끌 때 손잡이가 낼 수 있는 가속 (m/s²)
    follow: 40, // 손잡이가 플레이어를 따라가는 용수철 세기 (1/s²)
    damping: 14,
    brakeAccel: 30, // 플레이어 속도에 맞추려는 감쇠가 낼 수 있는 가속 한도 (멈추면 같이 서게) // 따라갈 때의 감쇠 (1/s)
    hold: 1.4, // 손잡이와 플레이어가 이 거리(m) 안이면 힘이 없다 (어느 쪽에 서 있어도 된다)
    leash: 0.8, // 줄이 hold 보다 이만큼(m) 더 당겨지면 플레이어가 느려지기 시작하고
    leashMax: 2.0, // 이만큼이면 멈춘다
    reach: 5.5, // 이보다 멀어지면 손잡이를 놓는다
    emptySpeed: 0.9, // 빈 수레를 끌 때 걷는 속도 (기본 이동 속도 대비)
    stepMul: 5, // 짐이 기준 무게의 이 배수(60kg)마다
    speedPerStep: 0.1, // 걷는 속도가 이만큼(10%p) 느려진다
    minSpeed: 0.1, // 아무리 무거워도 이 아래로는 안 내려간다
    lateralDamp: 10, // 바퀴가 땅에 닿아 있을 때 옆 미끄러짐을 막는 세기 (1/s)
    rollDamp: 0.4, // 구르는 저항 (1/s)
    yawDamp: 1.2, // 바퀴로 구르는 몸체의 회전 감쇠 (1/s)
    bodyFriction: 0.05, // 바퀴 달린 구조물의 나머지 블록 마찰 (바퀴가 없으면 CONFIG.ship.friction)
    wheelGrip: 1.0, // 바퀴 마찰 (땅과 Max 규칙: 땅을 붙잡고 구른다)
    wheelSpinDamp: 3, // 바퀴가 도는 것을 늦추는 감쇠 (구르는 저항: 이 값 x 0.25 /s 로 수레 속도가 줄어든다)
    wheelFriction: 0.03, // 바퀴 칸의 마찰 (다른 블록은 CONFIG.ship.friction)
  },
  /** 제작: timed 가 true 면 시간이 걸린다(움직이면 끊김). 지금은 끈다 (폰에서 기다리는 동안 할 일이 없다) */
  crafting: { timed: false },
  /** 맞았을 때 밀려나는 정도: 기본 속도(m/s)와 줄어드는 시간 상수(초), 몸무게 기준(kg)이 가벼울수록 많이 밀린다 */
  knockback: { speed: 4.5, tau: 0.18, refMass: 80 },
  /** 충돌이 생명체에 주는 피해: 에너지(J)를 체력으로 바꾸는 비율과, 생명체 기본 경도(이 이하의 약한 충격은 피해 0) */
  bodyImpact: {
    hpPerJoule: 0.02,
    hardness: 15,
    structureShare: 0.5, // 에너지 중 구조물 칸이 받는 비율
  },
  work: {
    impactEfficiency: 0.3, // 충격 에너지 중 칸을 부수는 데 쓰이는 비율
    impactMinSpeed: 1.8, // 이보다 느린 접촉은 피해를 주지 않는다 (m/s)
  },
  /** 도구가 닳는 정도: 때릴 때 도구에 들어가는 피해(강도·경도로 줄인 뒤)에 곱한다. 0 이면 안 닳는다 */
  tools: { wearScale: 1 },
  inventory: {
    base: 12, // 맨몸으로 편하게 들 수 있는 무게 (kg). 배낭을 메면 늘어난다
    tier1: 1, // 이 배수를 넘으면 이동 속도 -20%
    tier2: 2.5, // -50%, 달리기와 점프 불가
    tier3: 4, // -75%, 체력이 초당 2% 깎인다
    hardCap: 5, // 이 배수가 최대 (더는 못 든다)
    speed: [1, 0.8, 0.5, 0.25], // 단계별 이동 속도 배율
    drainPerSec: 0.02, // 3단계에서 초당 깎이는 최대 체력 비율
    equipFactor: 0.5, // 손과 등에 장착한 도구와 배낭의 무게 배율
    comfort: 25, // (옛 값, 시험용) 사용하지 않는다
    maxWeight: 90,
    pockets: 12,
  },

  save: { autosaveSec: 30 },
};
