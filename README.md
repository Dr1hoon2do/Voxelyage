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

## 배포

`main` 에 올리면 GitHub Actions(`.github/workflows/pages.yml`)가 빌드해서 GitHub Pages 로 배포한다. 저장소 Settings > Pages 의 Source 는 "GitHub Actions" 여야 한다 (브랜치 배포로 두면 소스가 그대로 올라가 게임이 뜨지 않는다).

## 멀티플레이

방장 브라우저가 서버 역할을 하고, 친구는 PeerJS 로 붙는다 (5글자 방 코드만 알려 주면 된다. 중개는 PeerJS 공용 서버). 일시정지 메뉴의 "친구 초대", "게임 플레이"의 세계 화면에 있는 "친구 방 접속". 자세한 구조는 `docs/CRAFTING_SPEC.txt` 의 xix.

PC: `WASD` 이동 · `Space` 점프/수영 · `Shift` 달리기 · `C` 아래로 · 좌클릭 캐기 · 우클릭 놓기/조타륜/돛 줄 · `1~8`/휠 블록 · `E` 내리기 · `F` 비행
모바일: 왼쪽 화면 이동 스틱 · 오른쪽 화면 시점 스틱 · `캐기`(끌면 시점) · `놓기` · `점프`(조타륜에선 `내리기`)

## 게임

- **물은 블록이다.** 바다는 물 블록으로 채워져 있고 반투명하게 그려진다. 수면 아래를 파면 물이 차오르고(수면 높이까지), 헤엄칠 수 있으며, 가만히 있으면 가라앉고 점프를 누르고 있으면 수면까지 떠오른다(앞에 수면 위 1.5칸 이내의 구조물·땅이 있으면 타고 올라설 수 있고, 그보다 높은 벽은 못 오른다).
- **배는 하나의 강체다.** 월드와 같은 복셀 구조(`World`)를 가진 독립 몸체이며 회전·이동한다. 배 위에서도 블록을 놓고 캘 수 있다.
- **배 만들기.** 판자·통나무·돛·등불·조타륜·방향타·용골·풍향계·닻·노는 '배 블록'. 땅이나 물 위에 이어 붙여 짓고 조타륜을 우클릭하면 이어진 배 블록 전체가 한 척으로 조립된다.
- **항해.** 배는 손으로 몬다.
  - **돛**: 서로 붙은 돛 블록은 한 뭉치(한 장의 돛)다. 뭉치마다 폄과 각도가 따로 있다. 조작은 천이 아니라 **줄**을 우클릭해서 한다(`E` 로 놓기): **할야드**를 잡고 W/S 로 돛을 올리고 내리고, **시트**를 잡고 A/D 로 각도(붐)를 돌린다. 천은 **돛대(돛 옆의 통나무 기둥)를 축으로** 돌고, 돛대와는 한 칸 떨어져 있어 통과하지 않는다. 사각돛(블록이 가로로 늘어선 돛)은 기본이 돛대와 직각이고 좌우로 약 ±34° 만 돈다 (그래서 맞바람은 못 간다). 앞뒤로 늘어선 돛은 돛대에서 뒤로 뻗고 중심선에서 좌우 90° 까지 돈다. 줄은 활대에서 갑판의 매듭까지 늘어지고 아래 1.8 m 를 조준하면 잡힌다. 천은 칸 단위로 그려 구멍이 뚫리면 천에도 구멍이 보이고, 각도에 따라 실제로 돌고, 접으면 위 활대에 말려 올라가며, 바람을 받으면 불룩해진다. 각도는 플레이어 몫이라 바람과 나란하면 펄럭여서 힘이 없다 (`sail.ts`, 뭉치·줄은 `ships/sailRig.ts`).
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
  render/       renderer · chunkManager · lodTerrain(먼 섬 LOD) · shipView · sailView(돛 천·줄·풍향계) · oarView · anchorView · effects · physicsDebug · balanceView(무게중심·부력중심)
  ui/           hud · hudPresenter(무엇을 보일지) · inventoryUi · screens(화면 전환) · settingsScreen
  input/        input (키보드·마우스·터치)
  storage/      save (IndexedDB)
tests/        헤드리스 시뮬레이션 테스트
```

### 시야 거리와 먼 지형 (LOD)

- 가까운 곳(데스크톱 8청크, 터치 5청크)은 지금처럼 청크를 정밀하게 만들어 그린다 (`ChunkManager`).
- 그 너머는 `LodTerrain` 이 월드 생성기의 지표 높이(`WorldGen.surfaceAt`)만으로 높이 격자 메시를 만든다. 청크를 만들지 않아서 아주 싸다 (64청크 범위가 약 24ms, 삼각형 3천 개 안팎).
  타일(128 블록)마다 샘플 간격이 거리에 따라 4 → 8 → 16 블록으로 성기어진다. 정밀 청크 구역은 뚫어 두어 겹치지 않는다.
- 물은 그리지 않는다. 먼바다 판(`renderer.ts`)이 덮고, 색은 정밀 구역의 반투명 물과 이어지도록 맞춘다. 물속 지형은 수면 바로 아래에서 평평하게 잘라 그린다 (가까운 물을 통해 물속 비탈이 비치는 것을 막으려고).
- 나무와 플레이어가 바꾼 블록은 먼 지형에 반영하지 않는다.
- 설정 → 화면 → ‘시야 거리’ 로 24 / 32 / 48 / 64 / 96 청크를 고른다 (기본 32청크 ≈ 510 m). 안개와 카메라 먼 평면이 거기에 맞춰진다.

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

### 시간·식량·거래 (`shared/systems/`, `shared/npc/`)
- **월드 시계** (`worldClock.ts`): 하루 = 현실 20분(`CONFIG.time.dayRealSeconds`), 하루 24시간. 유통기한·허기·상인 재입고는 전부 이 시계 기준이다 (`sim.time` = 시계의 초).
- **유통기한** (`gameplay/batch.ts`, `freshness.ts`): 상하는 아이템(`shelfLife` 일)은 인벤토리 키에 '만든 시각(게임 시간)'이 붙는다. 같은 시각에 만든 것끼리만 쌓이고, 나이는 `지금 − 만든 시각`으로 계산하므로 아이템마다 시간을 줄이지 않는다. 바닥에 떨어진 음식도 똑같이 늙는다. `SpoilageSystem` 이 지난 것을 '썩은 음식'으로 바꾼다. 기본 id 로 세고 꺼내면 오래된 더미부터 쓴다.
- **허기·먹기** (`hunger.ts`): 손에 든 음식을 우클릭/‘놓기’/R 로 먹는다. 굶으면 느려진다. **낚시** (`fishing.ts`): 낚싯대를 들고 사용하면 찌가 손에서 포물선으로 날아가 물에 떨어져 뜬다(서버가 비행·착수 계산, 클라이언트가 찌·줄·물보라·물결을 그림) → 입질에 맞춰 다시 사용. **화덕**(`Block.Stove`) 근처에서 굽기·훈제·말리기·소금 절임 (가공할수록 오래 간다).
- **엔티티** (`shared/entity/`): 블록이 아니라 연속 좌표에서 움직이는 개체의 기본 클래스 `Entity`(위치·속도·방향·충돌 상자, 스스로 `update`). 종류는 상속해서 만들고 `defineEntityType` 으로 등록한다(저장 복원). `EntitySystem` 이 목록·틱·조준(`Target.kind === 'entity'`, 블록 윤곽 상자 없음)·저장을 맡고, 걷는 몸은 `EntityBody`(복셀 월드 직접 이동: 중력, 벽 슬라이드, 한 칸 턱, 물 피하기). 지금 종류: `Npc`(상인 등, `npc/`), `FishingBobber`(낚시찌: 비행·착수·입질을 스스로 처리, 저장 안 함). 동물·물고기는 `Entity` 를 상속해 `defineEntityType` 과 클라이언트 모델만 더하면 된다.
- **엔티티 그리기** (`client/render/entities/`): `EntityViews` 가 종류를 모르고 등록된 `EntityModel`(`defineEntityModel`)에 맡긴다. 모델 클래스: `HumanoidModel`(사람 관절 애니메이션), `BobberModel`. 위치·방향 보간은 `EntityViews` 가 한다.
- **NPC** (`npc/`): 종류는 `content/npcKinds.ts` 의 `defineNpcKind`. 섬마다 항구(`IslandType.harborSite`, 해안 가판 구조물)가 있고 `HarborSystem` 이 플레이어가 가까이 오면 그곳에 상인을 한 번만 세운다. `NpcBrain` 이 서 있기·집 둘레 어슬렁거리기·가까운 플레이어 바라보기를 정한다. 장부는 `Merchant`(재고·재입고·가격), 사고팔기는 `TradeSystem`(전부 아니면 전무, 가격 보정은 `priceMul` 한 곳). 화폐는 금화 아이템.
- **낚시** (`systems/fishing.ts`): 낚싯대를 들고 사용하면 `FishingBobber` 엔티티가 손에서 포물선으로 날아가 물에 떠서 입질을 기다린다. 입질에 맞춰 다시 사용해서 건진다. 줄·물보라는 `client/render/fishingView.ts`.

### 생존·전투·항해 보조 시스템 (`shared/systems/` 외)
- **체력·기력** (`vitals.ts`): 달리기·점프·헤엄·휘두르기에 기력, 바닥나면 '지침' 상태에서 달리기·점프 불가. 낙하·익사·굶주림·전투 피해는 `damage()` 한 곳. 죽으면 가까운 항구에서 부활(금화 일부 손실).
- **낮밤·날씨·빛** (`weather.ts`, `client/render/{sky,rain,lighting,atmosphere}.ts`): 날씨는 월드 시계·시드의 순수 함수(맑음·흐림·비·폭풍, 폭풍은 바람 강화·번개). 장면 밝기는 모든 `MeshBasicMaterial` 셰이더에 주변광을 곱해서 낮밤을 표현하고, 등불 블록은 메싱 때 정점마다 빛(`world/lampLight.ts`)을 구워 밤에 따뜻하게 밝힌다.
- **플레이어–엔티티 충돌**: 엔티티마다 키네마틱 콜라이더(`physics/entityColliders.ts`, 플레이어와만 충돌), 엔티티는 플레이어 쪽으로 걸어 들어가지 않는다. 지형·배 콜라이더는 엔티티 콜라이더와 충돌하지 않는 그룹을 쓴다.
- **선원** (`entity/crewMember.ts`, `systems/crew.ts`, `ships/{deckNav,shipStations,autopilot,shipOrders}.ts`): 고용한 선원이 갑판 길(`DeckNav`)을 걸어 자리(조타·돛·노·닻·대포)에 서서 사람 속도로 일한다. 지침 V돛·X닻·C노·G목적지·Z사격·B정지. `ShipAutopilot` 은 목적지로 가는 키·돛 각도·노를 계산(뒷바람이면 돛, 돛으로 못 가는 맞바람은 양쪽 노).
- **전투** (`systems/combat.ts`, `entity/{projectile,bullet,cannonball,crewCombat}.ts`): 선분 충돌 `rayTest`, 근접(커틀러스)·총(권총)·대포 블록, 폭발은 약한 블록을 부수고 주변에 피해. 선원 AI 는 가까우면 베고 멀면 쏘며 배 위에서 떨어지지 않는다.
- **NPC 배** (`systems/seaTraffic.ts`): 상선은 항해·도주, 해적선은 쫓아와 대포 사격·승선, 이기면 전리품. 멀어지면 치운다.
- **동물** (`entity/{fish,seagull}.ts`, `systems/fauna.ts`): 물고기 떼와 갈매기는 플레이어 둘레에서만 생겼다 사라지고, 낚시찌에 다가와 문다.
- **진행 기록** (`systems/{progress,reputation,quests,exploration,treasure}.ts`): 평판(가격·거래 거절), 의뢰(배달·현상금·탐험), 탐험 지도(안개)와 항구 발견, 보물 지도, 항해일지 화면(J/M).
- **보존통·수리**: 통(`Item.Barrel`)에 넣은 음식은 2.5배 오래 가고, 금이 간 배 블록은 판자로 고친다.
- **서버–클라이언트 명령** (`shared/protocol.ts`): 클라이언트가 서버에 보내는 모든 행동(`ClientCommand`)은 JSON 직렬화 가능한 값이고, 서버는 `sim.apply(player, command)` 한 곳에서 검증·실행한다. 멀티플레이어는 틱 입력 + 이 명령만 주고받으면 된다.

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
