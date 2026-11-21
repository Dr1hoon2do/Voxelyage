import * as THREE from 'three';
import { BLOCK_INFO, Block, PLACEABLE } from '../shared/blocks';
import { CHUNK_SIZE, SEA_LEVEL, TICK_DT } from '../shared/constants';
import {
  EYE_HEIGHT,
  createPlayer,
  playerOverlapsBlock,
  stepPlayer,
  type PlayerState,
} from '../shared/player';
import { raycastVoxels } from '../shared/raycast';
import { findSpawn } from '../shared/terrain';
import { World } from '../shared/world';
import { ChunkRenderer } from './chunkRenderer';
import { Input } from './input';
import { loadSavedChunks, saveChunks } from './storage';

const SKY = 0x9fd0ff;
const REACH = 6;
const LS_PLAYER = 'voxelyage.player';
const LS_SEED = 'voxelyage.seed';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function main() {
  // ---- 월드 ----
  const seed = Number(localStorage.getItem(LS_SEED) ?? 1337);
  localStorage.setItem(LS_SEED, String(seed));
  const world = new World(seed);
  world.loadSaved(await loadSavedChunks());

  // ---- 플레이어 ----
  const player: PlayerState = createPlayer();
  let restored = false;
  try {
    const raw = localStorage.getItem(LS_PLAYER);
    if (raw) {
      const s = JSON.parse(raw) as Partial<PlayerState>;
      if ([s.x, s.y, s.z].every((v) => typeof v === 'number' && Number.isFinite(v))) {
        Object.assign(player, { x: s.x, y: s.y, z: s.z, yaw: s.yaw ?? 0, pitch: s.pitch ?? 0, flying: !!s.flying });
        restored = true;
      }
    }
  } catch {
    /* 무시 */
  }
  if (!restored) {
    const sp = findSpawn(world.terrain);
    player.x = sp.x;
    player.y = sp.y;
    player.z = sp.z;
  }

  // ---- 렌더러 ----
  const canvas = $<HTMLCanvasElement>('c');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  const chunkRenderer = new ChunkRenderer(scene, world, 7);
  const viewDist = chunkRenderer.radius * CHUNK_SIZE;
  scene.fog = new THREE.Fog(SKY, viewDist * 0.55, viewDist * 0.95);
  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 2000);
  camera.rotation.order = 'YXZ';

  // 바다: M2에서 셰이더(파도)로 교체 예정. 지금은 투명 평면.
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x2a6fb3, transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
  );
  scene.add(water);

  // 블록 하이라이트
  const highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002)),
    new THREE.LineBasicMaterial({ color: 0x000000 }),
  );
  highlight.visible = false;
  scene.add(highlight);

  const resize = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  // ---- HUD ----
  const hotbar = $('hotbar');
  const slotEls = PLACEABLE.map((id, i) => {
    const el = document.createElement('div');
    el.className = 'slot';
    el.style.background = '#' + BLOCK_INFO[id].hex.toString(16).padStart(6, '0');
    el.title = BLOCK_INFO[id].name;
    el.innerHTML = `<span>${i + 1}</span>`;
    hotbar.appendChild(el);
    return el;
  });
  const showSelection = (i: number) => slotEls.forEach((el, k) => el.classList.toggle('sel', k === i));
  showSelection(0);

  const overlay = $('overlay');
  const input = new Input(
    canvas,
    PLACEABLE.length,
    (locked) => overlay.classList.toggle('hidden', locked),
    showSelection,
  );
  overlay.addEventListener('click', () => input.requestLock());

  // ---- 블록 편집 ----
  const dir = new THREE.Vector3();
  const cast = () => {
    camera.getWorldDirection(dir);
    return raycastVoxels(
      (x, y, z) => world.isSolid(x, y, z),
      camera.position.x,
      camera.position.y,
      camera.position.z,
      dir.x,
      dir.y,
      dir.z,
      REACH,
    );
  };
  addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('mousedown', (e) => {
    if (!input.locked) return;
    const hit = cast();
    if (!hit) return;
    if (e.button === 0) {
      world.setBlock(hit.x, hit.y, hit.z, Block.Air);
    } else if (e.button === 2) {
      const bx = hit.x + hit.nx;
      const by = hit.y + hit.ny;
      const bz = hit.z + hit.nz;
      if (!playerOverlapsBlock(player, bx, by, bz)) world.setBlock(bx, by, bz, PLACEABLE[input.selected]);
    }
  });

  // ---- 저장 ----
  const flush = () => {
    const chunks = world.takeModified();
    void saveChunks(chunks.map((c) => [World.key(c.cx, c.cy, c.cz), c.blocks.slice()]));
    const { x, y, z, yaw, pitch, flying } = player;
    try {
      localStorage.setItem(LS_PLAYER, JSON.stringify({ x, y, z, yaw, pitch, flying }));
    } catch {
      /* 무시 */
    }
  };
  setInterval(flush, 3000);
  addEventListener('beforeunload', flush);

  // ---- 메인 루프 (고정 틱 + 보간) ----
  const info = $('info');
  let acc = 0;
  let last = performance.now();
  let frames = 0;
  let fpsT = last;
  let fps = 0;
  let px = player.x;
  let py = player.y;
  let pz = player.z;

  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    while (acc >= TICK_DT) {
      px = player.x;
      py = player.y;
      pz = player.z;
      stepPlayer(world, player, input.sample(), TICK_DT);
      acc -= TICK_DT;
    }
    const a = acc / TICK_DT;
    camera.position.set(px + (player.x - px) * a, py + (player.y - py) * a + EYE_HEIGHT, pz + (player.z - pz) * a);
    camera.rotation.set(input.pitch, input.yaw, 0);
    camera.updateMatrixWorld();

    chunkRenderer.update(player.x, player.z, 6);

    water.position.set(camera.position.x, SEA_LEVEL - 0.1, camera.position.z);

    const hit = input.locked ? cast() : null;
    highlight.visible = !!hit;
    if (hit) highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);

    renderer.render(scene, camera);

    frames++;
    if (now - fpsT >= 500) {
      fps = Math.round((frames * 1000) / (now - fpsT));
      frames = 0;
      fpsT = now;
      info.textContent =
        `${fps} fps${player.flying ? '  [비행]' : ''}\n` +
        `xyz ${player.x.toFixed(1)} ${player.y.toFixed(1)} ${player.z.toFixed(1)}\n` +
        `chunks ${chunkRenderer.meshCount} meshed, ${chunkRenderer.pending} pending`;
    }
  });

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__vox = { world, player, camera, input, chunkRenderer };
  }
}

void main();
