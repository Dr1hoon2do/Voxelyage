// GLB/VRM 경량화: 미사용 데이터 제거(모프 타겟, 여분 UV, 안 쓰는 애니메이션) + 메시 단순화.
// 사용법: node tools/optimize.mjs in.glb out.glb ratio keepAnimsCsv
// 노드/스킨/재질/텍스처 인덱스는 건드리지 않으므로 VRM 확장(VRMC_*)이 그대로 유효하다.
import fs from 'fs';
import { MeshoptSimplifier } from 'meshoptimizer';
const [, , inp, outp, ratioArg, keepArg] = process.argv;
const ratio = parseFloat(ratioArg || '1'), keep = keepArg ? keepArg.toLowerCase().split(',') : null;
await MeshoptSimplifier.ready;
const buf = fs.readFileSync(inp);
const jl = buf.readUInt32LE(12), j = JSON.parse(buf.slice(20, 20 + jl).toString());
const bin = new Uint8Array(buf.buffer, buf.byteOffset + 20 + jl + 8, buf.length - (20 + jl + 8));
const CLS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const rows = (ai) => { // 접근자를 행 단위 바이트로 복사
  const a = j.accessors[ai], v = j.bufferViews[a.bufferView], eb = NC[a.type] * CLS[a.componentType].BYTES_PER_ELEMENT, st = v.byteStride || eb, off = (v.byteOffset || 0) + (a.byteOffset || 0);
  const out = new Uint8Array(a.count * eb); for (let i = 0; i < a.count; i++) out.set(bin.subarray(off + i * st, off + i * st + eb), i * eb);
  return { out, eb, a };
};
const newViews = []; // {data(Uint8Array), target}
const newAccs = [];  // 새 접근자 정의 + data
const addAcc = (data, proto, count, extra = {}) => { newViews.push({ data }); newAccs.push({ ...proto, ...extra, count, bufferView: -(newViews.length) }); return newAccs.length - 1 + 1e6; };

// 1) 애니메이션 정리
if (keep && j.animations) j.animations = j.animations.filter((a) => keep.includes((a.name || '').toLowerCase()));
// 2) 메시 처리
let trisBefore = 0, trisAfter = 0;
for (const m of j.meshes) {
  delete m.weights; if (m.extras) delete m.extras.targetNames;
  for (const p of m.primitives) {
    delete p.targets;
    for (const k of Object.keys(p.attributes)) if (/^TEXCOORD_[1-9]/.test(k)) delete p.attributes[k];
    const ia = rows(p.indices), idx = new Uint32Array(j.accessors[p.indices].count);
    const src = j.accessors[p.indices].componentType === 5125 ? new Uint32Array(ia.out.buffer) : Array.from(new (CLS[j.accessors[p.indices].componentType])(ia.out.buffer));
    idx.set(src); trisBefore += idx.length / 3;
    const pos = new Float32Array(rows(p.attributes.POSITION).out.buffer);
    let ni = idx;
    if (ratio < 1 && idx.length / 3 > 1200) {
      const target = Math.max(300, Math.floor(idx.length * ratio / 3) * 3);
      const [res] = MeshoptSimplifier.simplify(idx, pos, 3, target, 0.08, ['LockBorder']); ni = res;
    }
    trisAfter += ni.length / 3;
    // 사용 정점만 남기고 재배열
    const remap = new Map(), order = []; const nidx = new Uint32Array(ni.length);
    for (let i = 0; i < ni.length; i++) { let r = remap.get(ni[i]); if (r === undefined) { r = order.length; remap.set(ni[i], r); order.push(ni[i]); } nidx[i] = r; }
    for (const [k, ai] of Object.entries(p.attributes)) {
      const { out, eb, a } = rows(ai), nd = new Uint8Array(order.length * eb);
      order.forEach((o, i) => nd.set(out.subarray(o * eb, o * eb + eb), i * eb));
      const proto = { componentType: a.componentType, type: a.type }; if (a.normalized) proto.normalized = true;
      if (k === 'POSITION') { const f = new Float32Array(nd.buffer), mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < f.length; i += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], f[i + c]); mx[c] = Math.max(mx[c], f[i + c]); } proto.min = mn; proto.max = mx; }
      p.attributes[k] = addAcc(nd, proto, order.length);
    }
    const use32 = order.length > 65535, id = use32 ? nidx : Uint16Array.from(nidx);
    p.indices = addAcc(new Uint8Array(id.buffer.slice(0)), { componentType: use32 ? 5125 : 5123, type: 'SCALAR' }, nidx.length);
  }
}
// 3) 살아있는 접근자/뷰 수집 후 재구성
const live = new Set(); const mark = (ai) => { if (ai !== undefined) live.add(ai); };
for (const m of j.meshes) for (const p of m.primitives) { Object.values(p.attributes).forEach(mark); mark(p.indices); }
for (const s of j.skins || []) mark(s.inverseBindMatrices);
for (const a of j.animations || []) for (const s of a.samplers) { mark(s.input); mark(s.output); }
const accMap = new Map(), outAccs = [], outViews = [], chunks = []; let pos = 0;
const pushView = (data) => { const pad = (-pos) % 4 + (pos % 4 ? 0 : 0); const p4 = (4 - (pos % 4)) % 4; if (p4) { chunks.push(new Uint8Array(p4)); pos += p4; } outViews.push({ buffer: 0, byteOffset: pos, byteLength: data.length }); chunks.push(data); pos += data.length; return outViews.length - 1; };
const viewMap = new Map();
for (const ai of [...live].sort((a, b) => a - b)) {
  let acc, bvIdx;
  if (ai >= 1e6) { const na = { ...newAccs[ai - 1e6] }; const vi = -na.bufferView - 1; bvIdx = pushView(newViews[vi].data); na.bufferView = bvIdx; acc = na; }
  else {
    const a = { ...j.accessors[ai] }; delete a.sparse; const v = j.bufferViews[a.bufferView];
    if (!viewMap.has(a.bufferView)) { const d = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); const ni = pushView(d.slice()); if (v.byteStride) outViews[ni].byteStride = v.byteStride; viewMap.set(a.bufferView, ni); }
    a.bufferView = viewMap.get(a.bufferView); acc = a;
  }
  accMap.set(ai, outAccs.length); outAccs.push(acc);
}
// 이미지 뷰
for (const im of j.images || []) { const v = j.bufferViews[im.bufferView]; im.bufferView = pushView(bin.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)); }
const re = (x) => (x === undefined ? x : accMap.get(x));
for (const m of j.meshes) for (const p of m.primitives) { for (const k of Object.keys(p.attributes)) p.attributes[k] = re(p.attributes[k]); p.indices = re(p.indices); }
for (const s of j.skins || []) s.inverseBindMatrices = re(s.inverseBindMatrices);
for (const a of j.animations || []) for (const s of a.samplers) { s.input = re(s.input); s.output = re(s.output); }
j.accessors = outAccs; j.bufferViews = outViews;
const binOut = new Uint8Array(pos + ((4 - (pos % 4)) % 4)); let o = 0; for (const c of chunks) { binOut.set(c, o); o += c.length; }
j.buffers = [{ byteLength: binOut.length }];
const js = Buffer.from(JSON.stringify(j)); const jsP = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
const total = 12 + 8 + jsP.length + 8 + binOut.length, head = Buffer.alloc(12); head.writeUInt32LE(0x46546c67, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(jsP.length, 0); jh.writeUInt32LE(0x4e4f534a, 4); const bh = Buffer.alloc(8); bh.writeUInt32LE(binOut.length, 0); bh.writeUInt32LE(0x004e4942, 4);
fs.writeFileSync(outp, Buffer.concat([head, jh, jsP, bh, Buffer.from(binOut)]));
console.log(inp, '→', outp, `tris ${trisBefore}→${trisAfter}`, `${(buf.length / 1024) | 0}KB→${(total / 1024) | 0}KB`);
