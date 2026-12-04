/**
 * Pure pharmacology logic: ChEMBL records -> per-receptor affinities -> map weights.
 * No I/O, so it is shared by the build script, the browser and the tests.
 */

/** Evidence tiers, best first. pChEMBL = -log10(molar Ki / Kd / IC50 / EC50). */
const TIERS = [
  { id: 'Ki/Kd', test: (a) => a.assay === 'B' && (a.type === 'Ki' || a.type === 'Kd') },
  { id: 'binding', test: (a) => a.assay === 'B' },
  { id: 'functional', test: (a) => a.assay === 'F' },
];
const BAD_FLAGS = new Set(['Outside typical range', 'Non standard unit for type', 'Potential missing data',
  'Potential transcription error', 'Potential author error']);

export function median(xs) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Aggregate a drug's raw ChEMBL record into one entry per mapped receptor.
 * @param record  output of fetchDrugRecord (mechanisms + activities)
 * @param targetMap  { CHEMBLid: { receptors: [receptorId] } }
 * @returns { [receptorId]: { p, n, evidence, primary, actions:[...] } }
 */
export function aggregate(record, targetMap) {
  const byReceptor = {};
  const touch = (rid) => (byReceptor[rid] ||= { values: [], primary: false, actions: new Set() });

  for (const a of record.activities || []) {
    if (!Number.isFinite(a.p) || (a.flag && BAD_FLAGS.has(a.flag)) || targetMap[a.target]?.family) continue;
    for (const rid of targetMap[a.target]?.receptors || []) touch(rid).values.push(a);
  }
  for (const m of record.mechanisms || []) {
    for (const rid of targetMap[m.target]?.receptors || []) {
      const e = touch(rid);
      e.primary = true;
      if (m.action) e.actions.add(m.action);
    }
  }

  const out = {};
  for (const [rid, e] of Object.entries(byReceptor)) {
    const tier = TIERS.find((t) => e.values.some(t.test));
    const vals = tier ? e.values.filter(tier.test).map((a) => a.p) : [];
    out[rid] = {
      p: vals.length ? Math.round(median(vals) * 100) / 100 : null,
      n: vals.length,
      evidence: tier ? tier.id : 'mechanism only',
      primary: e.primary,
      actions: [...e.actions],
    };
  }
  return out;
}

/**
 * Turn affinities into map weights.
 *
 * weight = Ki_best / Ki_target = 10^(p - p_best), i.e. affinity relative to the drug's
 * strongest mapped target. Targets more than `window` log units weaker are dropped,
 * except curated mechanism-of-action targets, which are always kept (floor `primaryFloor`).
 * Off-targets (non-MoA) must also clear 1 µM (pChEMBL >= 6) and be backed by a Ki/Kd or by
 * at least two measurements: single functional/IC50 values are where ChEMBL outliers live
 * (e.g. one 0.6 nM "CB1" value for caffeine).
 * A primary target with no affinity data is treated as equal to the best one.
 *
 * This is a relative-affinity view, NOT receptor occupancy: occupancy also needs the
 * free brain concentration at the clinical dose.
 */
export function weights(affinities, { window = 2, primaryFloor = 0.1, offTargetMinP = 6 } = {}) {
  const credible = (a) => a.primary || (a.p != null && a.p >= offTargetMinP && (a.evidence === 'Ki/Kd' || a.n >= 2));
  const entries = Object.entries(affinities).filter(([, a]) => credible(a));
  const measured = entries.map(([, a]) => a.p).filter((p) => p != null);
  const pBest = measured.length ? Math.max(...measured) : null;
  const out = {};
  for (const [rid, a] of entries) {
    let w;
    if (a.p == null) w = 1;
    else w = 10 ** (a.p - pBest);
    if (a.primary) w = Math.max(w, primaryFloor);
    else if (w < 10 ** -window) w = 0;
    if (w > 0) out[rid] = Math.round(w * 1000) / 1000;
  }
  return out;
}

/**
 * Weighted mean of normalised density maps, written into `out`.
 * maps: { rid: Uint8Array } with noData sentinel; weights: { rid: w }.
 */
export function combineMaps(maps, w, out, { noData = 255, scale = 254 } = {}) {
  const ids = Object.keys(w).filter((rid) => maps[rid]);
  const total = ids.reduce((s, rid) => s + w[rid], 0);
  if (!ids.length || total === 0) {
    out.fill(NaN);
    return out;
  }
  const arrs = ids.map((rid) => maps[rid]);
  const ws = ids.map((rid) => w[rid] / total / scale);
  for (let v = 0; v < out.length; v += 1) {
    let s = 0;
    let missing = false;
    for (let k = 0; k < arrs.length; k += 1) {
      const x = arrs[k][v];
      if (x === noData) { missing = true; break; }
      s += x * ws[k];
    }
    out[v] = missing ? NaN : s;
  }
  return out;
}

/** Mean of `values` per region id (NaN ignored); returns [{region, mean, count}] sorted desc. */
export function regionMeans(values, regionIds, nRegions) {
  const sum = new Float64Array(nRegions);
  const cnt = new Uint32Array(nRegions);
  for (let i = 0; i < values.length; i += 1) {
    const x = values[i];
    if (Number.isNaN(x)) continue;
    sum[regionIds[i]] += x;
    cnt[regionIds[i]] += 1;
  }
  const rows = [];
  for (let r = 0; r < nRegions; r += 1) if (cnt[r]) rows.push({ region: r, mean: sum[r] / cnt[r], count: cnt[r] });
  return rows.sort((a, b) => b.mean - a.mean);
}

export const pToNanomolar = (p) => 10 ** (9 - p);

export function formatAffinity(p) {
  if (p == null) return '—';
  const nm = pToNanomolar(p);
  const s = nm < 1 ? nm.toFixed(2) : nm < 10 ? nm.toFixed(1) : nm < 10000 ? Math.round(nm).toString() : `${(nm / 1000).toFixed(0)}k`;
  return `${s} nM`;
}
