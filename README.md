# Voxelyage (복셀리지)

청크 기반 복셀 월드 위에서 **블록으로 만든 배를 타고 항해**하는 웹 게임. Vite + TypeScript + Three.js.
엔진 구조는 「대구멍 강하」(청크 스트리밍, 18³ 패딩 메서, 구조물 플래너, nipplejs 터치 조작)를 따르고, 멀티플레이를 전제로 `shared/`를 순수 시뮬레이션으로 분리했다.

## 실행

```bash
npm install
npm run dev     # http://localhost:5173
npm test        # 시뮬레이션 테스트 (물, 선박 물리, 선박 위 걷기, 조립, 저장)
npm run build   # 타입체크 + 프로덕션 빌드
```

PC: `WASD` 이동 · `Space` 점프/수영 · `Shift` 달리기 · `C` 아래로 · 좌클릭 캐기 · 우클릭 놓기/조타륜/돛 줄 · `1~8`/휠 블록 · `E` 내리기 · `F` 비행
모바일: 왼쪽 화면 이동 스틱 · 오른쪽 화면 시점 스틱 · `캐기`(끌면 시점) · `놓기` · `점프`(조타륜에선 `내리기`)

## 게임

- **물은 블록이다.** 바다는 물 블록으로 채워져 있고 반투명하게 그려진다. 수면 아래를 파면 물이 차오르고(수면 높이까지), 헤엄칠 수 있으며, 벽에 붙어 전진하면 기어오른다.
- **배는 하나의 강체다.** 월드와 같은 복셀 구조(`World`)를 가진 독립 몸체이며 회전·이동한다. 배 위에서도 블록을 놓고 캘 수 있다.
- **배 만들기.** 판자·통나무·돛·등불·조타륜·방향타·용골·풍향계·닻·노는 '배 블록'. 땅이나 물 위에 이어 붙여 짓고 조타륜을 우클릭하면 이어진 배 블록 전체가 한 척으로 조립된다.
- **항해.** 배는 손으로 몬다.
  - **돛**: 서로 붙은 돛 블록은 한 뭉치(한 장의 돛)다. 뭉치마다 폄과 각도가 따로 있다. 조작은 천이 아니라 **줄**을 우클릭해서 한다(`E` 로 놓기): **할야드**를 잡고 W/S 로 돛을 올리고 내리고, **시트**를 잡고 A/D 로 각도(붐)를 돌린다. 줄은 활대에서 갑판의 매듭까지 늘어지고 아래 1.8 m 를 조준하면 잡힌다. 천은 칸 단위로 그려 구멍이 뚫리면 천에도 구멍이 보이고, 각도에 따라 실제로 돌고, 접으면 위 활대에 말려 올라가며, 바람을 받으면 불룩해진다. 각도는 플레이어 몫이라 바람과 나란하면 펄럭여서 힘이 없다 (`sail.ts`, 뭉치·줄은 `ships/sailRig.ts`).
  - **조타륜**은 방향타 각도를 돌리고(A/D, 놓아도 남는다), 배 뒤의 **방향타 블록**이 물을 옆으로 밀어 배를 돌린다. 방향타가 없으면 조타륜은 소용없다.
  - **노**: 뱃전의 노 블록을 우클릭해 잡고(`E` 로 놓기) W 로 젓고 S 로 거꾸로 젓는다. 날이 물에 잠긴 만큼 선수 방향으로 밀고, 날이 질량중심에서 옆으로 떨어져 있어서 한쪽만 저으면 그쪽으로 돈다. 젓는 동안 노가 노걸이를 축으로 휘두른다 (`client/render/oarView.ts`). 기본 배에는 네 개가 달려 있다.
  - **용골** 블록은 물에 잠긴 칸이 옆으로 밀리는 것을 크게 막고, 무거워서 평형추 역할도 한다. **풍향계** 블록은 깃발이 바람이 흘러가는 쪽을 가리킨다.
  - 돛 힘은 실제 높이에 걸려 배가 기울고, 돛을 너무 펴거나 폭풍에 키를 급히 꺾으면 뒤집힐 수 있다 (줄이면 덜 기운다). 설정 → ‘배 만들기’ 에서 무게중심·부력중심과 기울기를 볼 수 있다.
- 배 위를 걷는 동안 배가 움직이고 기울어도 갑판에 서 있다.

## 구조

```
src/shared/   DOM/Three.js 의존 금지 → 서버(Node)에서도 그대로 실행
  core/         config(조절 값) · constants · math3d · noise
  world/        blocks · blockmodels(방향·사용 종류) · materials(캐기) · world(Chunk/World, 월드·배 공용) ·
                worldgen(해저·섬) · structures(+island) · structure(지탱 규칙) · water · mesher · raycast
  gameplay/     items(인벤토리) · itemRegistry · recipes · interactions · drops, content/(아이템·레시피·사용 데이터)
  ships/        ship(구조물: 질량·부력·항력·돛·방향타·용골 힘) · shipBuilder(시작 배·조립) · sail(돛 힘 모델) · sailRig(돛 뭉치·천 조준) · anchors
  physics/      물리 엔진(Rapier) 연결 — 아래 표
  systems/      mining · building · collapse · dropSystem · impacts · anchoring (Sim 이 위임하는 규칙들)
  sim.ts        Sim: 월드+선박+플레이어+바람, 틱 진행, 조준(pick), 스냅샷
  player.ts · diagnostics.ts · saveFormat.ts
src/client/   Three.js 렌더링, 입력, HUD, 저장
  game.ts       Game: 상태(메뉴·로딩·플레이·일시정지)와 루프. 아래 모듈들을 엮기만 한다
  swing.ts      휘두르기 상태 머신
  util.ts       fmtTime · seedFromText
  settings/     settings.ts (SETTING_DEFS 한 줄 = 설정 한 항목, 저장, onChange)
  render/       renderer · chunkManager · shipView · sailView(돛 천·줄·풍향계) · oarView · anchorView · effects · physicsDebug · balanceView(무게중심·부력중심)
  ui/           hud · hudPresenter(무엇을 보일지) · inventoryUi · screens(화면 전환) · settingsScreen
  input/        input (키보드·마우스·터치)
  storage/      save (IndexedDB)
tests/        헤드리스 시뮬레이션 테스트
```

### 설정 (`client/settings/settings.ts`)

`SETTING_DEFS` 에 정의 한 줄(`toggle`/`range`/`choice`)을 더하면 설정 화면(메인 메뉴·일시정지 메뉴의 ‘설정’)에 자동으로 나타나고 기기에 기억된다.
값이 바뀌면 `Game.applySetting` 이 그 값을 쓰는 곳에 반영한다.

### 콘텐츠 정의 틀 (`shared/gameplay/`)

콘텐츠는 데이터 한 줄로 더한다. 정의 파일은 `gameplay/content/index.ts` 가 한꺼번에 불러온다.

| 무엇 | 레지스트리 | 데이터 | 한 줄 예 |
|---|---|---|---|
| 아이템 | `itemRegistry.ts` (`defineItem`) | `content/items.ts`, id 는 `content/itemIds.ts` | `defineItem({ id, name, mass, kind, hex, block?, tool?, capacity? … })` |
| 제작 레시피 | `recipes.ts` (`defineRecipe`, `canCraft`, `craft`) | `content/recipes.ts` | `defineRecipe({ id, name, station, inputs, output })` |
| 사용(우클릭) | `interactions.ts` (`defineInteraction`) | `content/interactions.ts` | `defineInteraction({ id, priority, match, run, hint? })` |

- 제작은 전부 아니면 전무다 (재료 부족·가방 가득이면 아무것도 바꾸지 않는다). `station` 은 hand/workbench/forge/loom 이고, 맨손 제작만 가방 화면에 연결돼 있다.
- 상호작용은 우선순위 순으로 보고 처음 맞는 것을 실행한다. 맞는 게 없으면 기본 동작인 블록 놓기. 결과의 `type` 으로 클라이언트가 효과를 정한다.
- 아이템 id 는 저장에 들어가므로 한 번 쓴 번호는 바꾸지 않는다.

### 저장 형식 (`saveFormat.ts`)

스냅샷에 버전(`v`)이 들어간다. 불러올 때 오래된 저장은 `MIGRATIONS` 를 순서대로 거쳐 올라가고, 더 새 버전은 오류로 알린다.
저장 형식을 바꾸면 `SAVE_VERSION` 을 올리고 `MIGRATIONS[이전 버전]` 변환을 더한다. 청크·피해 저장소는 `client/storage/save.ts` 의 DB 버전이 따로 관리한다.

### 진단 도구

- 일시정지 메뉴 → **진단 기록 복사**: 마지막 12초의 틱마다 플레이어(위치·속도·접지·입력)·발밑 면 법선·가까운 구조물 상태를 JSON 으로 낸다.
  순간이동·접지 깜빡임·급경사 질주는 자동으로 표시하고 알림을 띄운다 (`shared/diagnostics.ts`).
- 일시정지 메뉴 → **물리 보기**: 엔진의 콜라이더를 선으로 겹쳐 그린다 (`client/physicsDebug.ts`).

### 물리 엔진 (Rapier)

모든 물리(구조물·플레이어·바닥 아이템·월드 청크 지형)는 한 Rapier 세계에서 돈다. 클래스마다 파일이 따로다.

| 파일 (`src/shared/physics/`) | 역할 |
|---|---|
| `engine.ts` `Physics` | 조율: 한 틱의 순서(준비 → 플레이어·아이템 계획 → 잠들기/깨우기 → 서브스텝 → 마무리) |
| `terrain.ts` `TerrainColliders` | 월드 청크 → 고정 콜라이더 (움직이는 물체 근처만 생성·갱신·정리) |
| `shipBodies.ts` `ShipBodies` | 구조물 → 직육면체 병합 복합 콜라이더 동적 강체, 상태 동기화 |
| `players.ts` `PlayerController` | 플레이어 → 캡슐 강체 + 발바닥 마찰 컨트롤러(서기·걷기·점프·계단·수영·날기·조타) |
| `dropBodies.ts` `DropBodies` | 바닥 아이템 → 작은 공 강체 (물에 뜸, 플레이어와는 안 부딪힘) |
| `impacts.ts` `ImpactCollector` | 접촉력 이벤트 → "어느 칸이 얼마의 에너지로 부딪혔나" |
| `sleep.ts` `SleepManager` | 구조물 잠들기 결정 |
| `registry.ts` / `groups.ts` / `boxes.ts` / `core.ts` / `init.ts` | 콜라이더→주인 대응표 / 충돌 그룹 / 탐욕 병합 / 공용 인터페이스 / WASM 초기화 |

핵심 규칙:
- 단위는 게임 단위 그대로 (길이 m, 질량 "물 1 m³ = 1", 중력 `CONFIG.ship.gravity`). 엔진은 단위를 따지지 않는다.
- 부력·항력·돛·방향타는 `Ship.computeForces` 가 힘/토크로 계산해 넣는다. 중력·접촉·마찰·충돌·무게·밀기·반작용은 엔진이 한다.
- `Ship` 의 x/y/z/q/v/w 가 상태의 원본이다. 틱 시작에 바뀐 것이 있으면 엔진에 밀어 넣고, 적분 결과를 다시 가져온다.
- 반발 계수 0, 구조물·지형 마찰 0.6. 플레이어·아이템은 지형·구조물에만 부딪힌다 (서로는 지나침).
- 플레이어 몸은 접촉 마찰 0 의 캡슐이고, 발바닥 마찰은 컨트롤러가 μ·N(μ=1.2, 약 50°) 한도로 직접 계산한다. 가파른 면에서는 엔진이 알아서 미끄러진다.
  가파른 면으로 밀고 들어가는 이동 성분은 뺀다 (안 그러면 램프처럼 타고 오른다).
- 구조물이 잠드는 시점: 가만히 있고, 플레이어·깨어 있는 아이템이 올라서 있지 않고, 닿은 이웃이 모두 쉴 때. 닿은 잠든 구조물은 플레이어·아이템이 깨운다
  (깨어 있는 몸과 수동으로 재운 몸의 접촉은 엔진이 놓친다).
- `Ship.pinned = true` 는 구조물을 엔진의 고정 몸체로 둔다 (테스트나 연출에서 포즈를 직접 정할 때).
- 충돌 에너지는 `Impact` 로 돌려주고, 칸 피해(재질·취성)는 `Sim` 이 적용한다.
- 엔진은 f32 라서 월드 좌표가 수 km 로 커지면 정밀도가 떨어진다. 사용 전에 `await initPhysics()` 필요 (테스트는 `tests/setup.ts`).
- 성능 메모: 칸을 직육면체로 합쳐 콜라이더 수를 줄이고, 충격 이벤트는 몸체 무게의 1.5배 넘는 접촉만 받고, 칸 수면 높이는 틱마다 한 번만 조회한다.
  지형 콜라이더는 구조물·플레이어·아이템 근처만 만든다. 40척 + 아이템 100 + 플레이어 한 틱 약 1.5 ms (개발 컨테이너).
- **닻.** 배 위의 **닻 블록**을 우클릭하면 닻을 내린다. 다시 우클릭하면 닻줄을 감아 올리고(배 쪽으로 닻이 끌려온다) 가까워지면 거둔다. 감는 중에 한 번 더 우클릭하면 멈춘다. 닻 모델과 닻줄(느슨하면 처짐)은 `client/render/anchorView.ts`. 코드로는 `sim.dropAnchor(ship, lx, ly, lz, length)` / `sim.raiseAnchor(shipId)`. 닻은 공 강체이고 구조물과는 Rapier 로프 관절(`JointData.rope`, 최대 길이)로 이어진다. 바닥에 닿으면 중력 배율(`anchor.bite`)로 파고들어 마찰로 버틴다. 저장 형식 v3 에 `anchors` 가 들어간다.
- 기울기: `ship.sail.lever`(돛 힘이 걸리는 높이 배율, 0.12)가 크면 더 기운다. 0.25만 돼도 옆바람 풀세일에서 70° 넘게 기운다. `sail.k`·`cd`·`rudder.k` 도 `config.ts` 에서 조절.
- 너무 높고 폭이 좁게 지으면 메타센터 높이가 음수가 되어 뒤집힌다. 의도된 동작이다.

### 구조 지탱 규칙 메모 (`structure.ts`)
- 땅(풀·흙·모래·돌)이 앵커다. 통나무는 바로 **아래** 칸이 땅일 때만 땅에 고정된다 (비탈 옆면·위에 닿아도 아니다).
- **잎은 땅에 직접 붙어 있지 못한다.** 통나무를 거쳐서만 지탱된다 (마인크래프트 잎 썩기와 같은 발상: 지탱되는 통나무에서 잎 4칸 안).
  언덕에 닿은 수관이 쓰러진 나무의 잎을 허공에 붙잡아 두지 않는다. 이웃 나무 통나무 가까이 있는 잎은 그 나무 것으로 남는다.
- 지탱을 잃은 덩어리는 구조물(잔해)이 되어 쓰러지고, 잎뿐인 덩어리는 시든다.

## 알려진 한계

- 큰 배는 선체 안쪽 계산과 부력 비용이 커진다 (상한: 조립 4000블록).
- 파도는 없다 (수면은 평평, 마인크래프트와 같다).
- 아주 빠르게 움직이는 얇은 물체는 뚫을 수 있다 (연속 충돌 검사는 아직 켜지 않았다).
- 제작 시스템이 없다. 도구는 시작 키트뿐이고, 내구도·체력(낙하·깔림 피해)·스태미나도 아직 없다.
- 바닥 아이템 더미는 최대 600개까지이고 15분이 지나면 사라진다. 구조물 위에 얹힌 더미는 저장하지 않는다.
- 흙·돌 같은 땅 블록은 공중에 놓아도 떨어지지 않는다 (구조 블록만 지탱 규칙을 받는다).
- 모바일의 '계속 작업' 토글이 없다 (피해가 저장되므로 끊어서 해도 된다).
- 데스크톱 헤드리스(SwiftShader)로 검증했다. 실제 모바일 기기 성능은 아직 측정하지 못했다.
