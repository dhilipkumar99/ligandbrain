/**
 * Loader/decoder for the assets written by pipeline/build_assets.py.
 * brain.json describes typed-array views into brain.bin.
 */

const CTORS = { int16: Int16Array, uint16: Uint16Array, uint32: Uint32Array, uint8: Uint8Array, float32: Float32Array };

export function view(buffer, v) {
  const C = CTORS[v.dtype];
  if (!C) throw new Error(`Unsupported dtype ${v.dtype}`);
  return new C(buffer, v.offset, v.length);
}

export function dequantize(int16, scale) {
  const out = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i += 1) out[i] = int16[i] * scale;
  return out;
}

/** Decode a manifest + ArrayBuffer into ready-to-render meshes. */
export function decode(manifest, buffer) {
  const s = manifest.positionScale;
  const meshes = manifest.meshes.map((m) => {
    const out = {
      name: m.name, kind: m.kind, hemi: m.hemi, vertexCount: m.vertexCount,
      position: dequantize(view(buffer, m.position), s),
      index: view(buffer, m.index),
      region: view(buffer, m.region),
      maps: {},
    };
    if (m.inflated) out.inflated = dequantize(view(buffer, m.inflated), s);
    if (m.mni) out.mni = dequantize(view(buffer, m.mni), s);
    if (m.sulc) out.sulc = view(buffer, m.sulc);
    (m.maps || []).forEach((v, i) => { out.maps[manifest.receptors[i].id] = view(buffer, v); });
    return out;
  });
  return { ...manifest, meshes };
}

export async function loadBrain(base, lod, onProgress = () => {}) {
  const root = `${base}data/${lod}/`;
  const manifest = await (await fetch(`${root}brain.json`)).json();
  const res = await fetch(`${root}brain.bin`);
  if (!res.ok) throw new Error(`Could not load ${lod} brain (${res.status}). Run "npm run data:brain".`);
  // content-length is the COMPRESSED size when the server gzips (GitHub Pages does), so it
  // cannot size the buffer: collect chunks and use it only to report progress.
  const total = Number(res.headers.get('content-length')) || 0;
  let buffer;
  if (res.body) {
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (total) onProgress(Math.min(1, got / total));
    }
    const bytes = new Uint8Array(got);
    let at = 0;
    for (const c of chunks) { bytes.set(c, at); at += c.length; }
    buffer = bytes.buffer;
  } else {
    buffer = await res.arrayBuffer();
  }
  onProgress(1);
  return decode(manifest, buffer);
}
