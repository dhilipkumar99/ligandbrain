import { describe, it, expect } from 'vitest';
import { aggregate, weights, combineMaps, regionMeans, median, formatAffinity } from '../src/core/pharmacology.js';
import { decode, dequantize } from '../src/core/brainData.js';
import { buildLUT, COLORMAPS } from '../src/core/colormaps.js';

const targetMap = {
  T_D2: { receptors: ['D2'] },
  T_D2D3: { receptors: ['D2'] },
  T_5HT2A: { receptors: ['5HT2A'] },
  T_M1: { receptors: ['M1'] },
  T_GABA: { receptors: ['GABAA'] },
  T_D2LIKE: { receptors: ['D2'], family: true },
};

describe('aggregate', () => {
  it('prefers binding Ki/Kd over IC50 and functional data, taking the median', () => {
    const rec = {
      mechanisms: [{ target: 'T_D2', action: 'ANTAGONIST' }],
      activities: [
        { target: 'T_D2', assay: 'B', type: 'Ki', p: 8 },
        { target: 'T_D2D3', assay: 'B', type: 'Ki', p: 9 },
        { target: 'T_D2', assay: 'B', type: 'Ki', p: 7 },
        { target: 'T_D2', assay: 'B', type: 'IC50', p: 5 },
        { target: 'T_D2', assay: 'F', type: 'EC50', p: 4 },
        { target: 'T_5HT2A', assay: 'F', type: 'EC50', p: 6.5 },
      ],
    };
    const a = aggregate(rec, targetMap);
    expect(a.D2).toMatchObject({ p: 8, n: 3, evidence: 'Ki/Kd', primary: true, actions: ['ANTAGONIST'] });
    expect(a['5HT2A']).toMatchObject({ p: 6.5, evidence: 'functional', primary: false });
  });

  it('drops flagged measurements and ignores unmapped targets', () => {
    const a = aggregate({
      mechanisms: [{ target: 'T_H1', action: 'ANTAGONIST' }],
      activities: [
        { target: 'T_M1', assay: 'B', type: 'Ki', p: 12, flag: 'Outside typical range' },
        { target: 'T_M1', assay: 'B', type: 'Ki', p: 7 },
        { target: 'T_H1', assay: 'B', type: 'Ki', p: 9 },
      ],
    }, targetMap);
    expect(Object.keys(a)).toEqual(['M1']);
    expect(a.M1.p).toBe(7);
  });

  it('uses protein-family targets for mechanisms but not for affinities', () => {
    const a = aggregate({
      mechanisms: [{ target: 'T_D2LIKE', action: 'INVERSE AGONIST' }],
      activities: [{ target: 'T_D2LIKE', assay: 'B', type: 'Ki', p: 10 }, { target: 'T_D2', assay: 'B', type: 'Ki', p: 8.8 }],
    }, targetMap);
    expect(a.D2).toMatchObject({ p: 8.8, n: 1, primary: true, actions: ['INVERSE AGONIST'] });
  });

  it('records mechanism-only targets with no affinity', () => {
    const a = aggregate({ mechanisms: [{ target: 'T_GABA', action: 'POSITIVE ALLOSTERIC MODULATOR' }], activities: [] }, targetMap);
    expect(a.GABAA).toMatchObject({ p: null, evidence: 'mechanism only', primary: true });
  });
});

describe('weights', () => {
  it('weights by affinity relative to the best target and drops >100x weaker', () => {
    const w = weights({
      D2: { p: 9, primary: true },
      '5HT2A': { p: 8, primary: false, evidence: 'Ki/Kd', n: 4 },
      M1: { p: 6.5, primary: false, evidence: 'Ki/Kd', n: 4 },
    });
    expect(w.D2).toBe(1);
    expect(w['5HT2A']).toBeCloseTo(0.1);
    expect(w.M1).toBeUndefined();
  });

  it('always keeps mechanism targets, with a floor', () => {
    const w = weights({ D2: { p: 9, primary: false, evidence: 'Ki/Kd', n: 2 }, M1: { p: 5, primary: true }, GABAA: { p: null, primary: true } });
    expect(w.M1).toBe(0.1);
    expect(w.GABAA).toBe(1);
  });

  it('does not let a weak off-target anchor the scale when the MoA target lacks a Ki', () => {
    // zolpidem-like: GABA-A mechanism with no affinity, single micromolar M1 value
    const w = weights({ GABAA: { p: null, primary: true }, M1: { p: 5.2, primary: false, evidence: 'Ki/Kd', n: 3 } });
    expect(w).toEqual({ GABAA: 1 });
  });

  it('ignores off-targets backed by a single non-Ki measurement', () => {
    const w = weights({ CB1: { p: 9.2, n: 1, evidence: 'functional', primary: false }, X: { p: 7, n: 1, evidence: 'Ki/Kd', primary: false } });
    expect(w).toEqual({ X: 1 });
  });

  it('returns nothing for a drug with no mapped data', () => {
    expect(weights({})).toEqual({});
  });
});

describe('combineMaps', () => {
  it('computes a normalised weighted mean and propagates no-data', () => {
    const maps = { A: new Uint8Array([254, 0, 127, 255]), B: new Uint8Array([0, 254, 127, 10]) };
    const out = combineMaps(maps, { A: 3, B: 1 }, new Float32Array(4));
    expect(out[0]).toBeCloseTo(0.75);
    expect(out[1]).toBeCloseTo(0.25);
    expect(out[2]).toBeCloseTo(0.5, 2);
    expect(Number.isNaN(out[3])).toBe(true);
  });

  it('fills NaN when no weights apply', () => {
    const out = combineMaps({ A: new Uint8Array([1]) }, {}, new Float32Array(1));
    expect(Number.isNaN(out[0])).toBe(true);
  });
});

describe('helpers', () => {
  it('median / regionMeans / formatAffinity', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    const rows = regionMeans(new Float32Array([1, 0, 0.5, NaN]), new Uint16Array([1, 0, 1, 1]), 2);
    expect(rows[0]).toEqual({ region: 1, mean: 0.75, count: 2 });
    expect(formatAffinity(9)).toBe('1.0 nM');
    expect(formatAffinity(6)).toBe('1000 nM');
    expect(formatAffinity(null)).toBe('—');
  });
});

describe('brain asset decoding', () => {
  it('decodes quantised positions, indices and maps from one buffer', () => {
    const pos = new Int16Array([200, -400, 0, 2, 4, 6, 0, 0, 0]);
    const idx = new Uint32Array([0, 1, 2]);
    const reg = new Uint16Array([0, 1, 1]);
    const map = new Uint8Array([0, 127, 254]);
    const buf = new ArrayBuffer(18 + 2 + 12 + 6 + 3);
    new Int16Array(buf, 0, 9).set(pos);
    new Uint32Array(buf, 20, 3).set(idx);
    new Uint16Array(buf, 32, 3).set(reg);
    new Uint8Array(buf, 38, 3).set(map);
    const brain = decode({
      positionScale: 0.005,
      receptors: [{ id: 'D2' }],
      meshes: [{
        name: 'x', kind: 'subcortex', hemi: 'L', vertexCount: 3,
        position: { offset: 0, length: 9, dtype: 'int16' }, index: { offset: 20, length: 3, dtype: 'uint32' },
        region: { offset: 32, length: 3, dtype: 'uint16' }, maps: [{ offset: 38, length: 3, dtype: 'uint8' }],
      }],
    }, buf);
    const m = brain.meshes[0];
    expect(Array.from(m.position.slice(0, 2))).toEqual([1, -2]);
    expect(Array.from(m.index)).toEqual([0, 1, 2]);
    expect(Array.from(m.maps.D2)).toEqual([0, 127, 254]);
    expect(dequantize(new Int16Array([200]), 0.005)[0]).toBeCloseTo(1);
  });
});

describe('colormaps', () => {
  it('builds 256-entry LUTs that hit the end stops', () => {
    const lut = buildLUT(['#000000', '#ffffff']);
    expect(lut.length).toBe(768);
    expect(lut[0]).toBe(0);
    expect(lut[765]).toBe(1);
    expect(Object.keys(COLORMAPS)).toEqual(['magma', 'viridis', 'cividis']);
  });
});
