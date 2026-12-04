import BrainView from '../view/BrainView.js';
import { loadBrain } from '../core/brainData.js';
import { COLORMAPS, lutCss } from '../core/colormaps.js';
import { aggregate, weights, combineMaps, formatAffinity } from '../core/pharmacology.js';
import { fetchDrugRecord } from '../data/chembl.js';
import { RECEPTOR_NOTES, ACTION_LABELS } from '../data/notes.js';
import { h, toast } from './dom.js';

const SYSTEM_ORDER = ['serotonin', 'dopamine', 'noradrenaline', 'acetylcholine', 'GABA', 'glutamate', 'opioid', 'cannabinoid', 'histamine'];
const VIEW_BUTTONS = [
  ['left-lateral', 'L lat'], ['right-lateral', 'R lat'], ['left-medial', 'L med'], ['right-medial', 'R med'],
  ['dorsal', 'Top'], ['ventral', 'Bottom'], ['anterior', 'Front'], ['posterior', 'Back'], ['oblique', '¾'],
];
const append = (el, ...kids) => el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false && k !== 0));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const pct = (x) => `${Math.round(x * 100)}`;

export default class App {
  constructor({ stage, root, base }) {
    this.stage = stage;
    this.root = root;
    this.base = base;
    this.state = {
      tab: 'receptors', layer: null, cmap: 'magma', threshold: 0.08, auto: true, lod: 'standard', query: '',
      pinned: null, hover: null,
    };
    this.cache = new Map();
  }

  async init() {
    const loading = h('div', { class: 'ls-loading' }, h('div', {}, 'Loading brain…'));
    document.body.append(loading);
    this.view = new BrainView(this.stage);
    const [drugs, targets] = await Promise.all([
      fetch(`${this.base}data/drugs.json`).then((r) => (r.ok ? r.json() : { drugs: [] })).catch(() => ({ drugs: [] })),
      fetch(`${this.base}data/targets.json`).then((r) => (r.ok ? r.json() : { targets: {} })).catch(() => ({ targets: {} })),
    ]);
    this.targetMap = targets.targets;
    this.chemblRelease = drugs.chemblRelease || targets.chemblRelease;
    this.drugs = drugs.drugs.map((d) => this.prepareDrug(d));
    await this.loadLod(this.state.lod, loading.firstChild);
    loading.remove();

    this.buildLeft();
    this.buildRight();
    this.buildDock();
    this.view.on('hover', (hit) => { this.state.hover = hit; this.scheduleProbe(); });
    this.view.on('pick', (hit) => { this.state.pinned = hit; this.scheduleProbe(); });
    window.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('hashchange', () => this.restoreHash());
    if (!this.restoreHash()) this.selectReceptor('D2');
  }

  async loadLod(lod, label) {
    const brain = await loadBrain(this.base, lod, (f) => { if (label) label.textContent = `Loading ${lod} brain… ${pct(f)}%`; });
    this.brain = brain;
    this.receptors = brain.receptors;
    this.receptorById = Object.fromEntries(brain.receptors.map((r) => [r.id, r]));
    this.cache.clear();
    this.view.setBrain(brain);
    this.state.lod = lod;
    if (this.lodSelect) this.lodSelect.value = lod;
    if (this.state.layer) this.applyLayer();
  }

  prepareDrug(d) {
    const affinities = d.affinities || aggregate(d, this.targetMap);
    return { ...d, affinities, weights: weights(affinities) };
  }

  /* ------------------------------------------------------------ layers */

  selectReceptor(id) {
    if (!this.receptorById?.[id]) return;
    this.state.layer = { type: 'receptor', id };
    this.applyLayer();
  }

  selectDrug(drug) {
    this.state.layer = { type: 'drug', drug };
    if (this.state.tab !== 'drugs') this.setTab('drugs');
    this.applyLayer();
  }

  layerValues() {
    const L = this.state.layer;
    const key = L.type === 'receptor' ? `r:${L.id}` : `d:${L.drug.chemblId}:${JSON.stringify(L.drug.weights)}`;
    if (this.cache.has(key)) return this.cache.get(key);
    const { noData, mapScale } = this.brain;
    const values = this.brain.meshes.map((m) => {
      if (!Object.keys(m.maps).length) return null;
      const out = new Float32Array(m.vertexCount);
      if (L.type === 'receptor') {
        const src = m.maps[L.id];
        for (let i = 0; i < out.length; i += 1) out[i] = src[i] === noData ? NaN : src[i] / mapScale;
      } else {
        combineMaps(m.maps, L.drug.weights, out, { noData, scale: mapScale });
      }
      return out;
    });
    let range = [0, 1];
    const sample = [];
    values.forEach((v) => { if (v) for (let i = 0; i < v.length; i += 7) if (!Number.isNaN(v[i])) sample.push(v[i]); });
    if (sample.length) {
      sample.sort((a, b) => a - b);
      range = [sample[Math.floor(sample.length * 0.02)], sample[Math.floor(sample.length * 0.995)]];
    }
    const result = { values, range, regions: this.rankRegions(values) };
    this.cache.set(key, result);
    if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value);
    return result;
  }

  rankRegions(values) {
    const n = this.brain.regions.length;
    const sum = new Float64Array(n);
    const cnt = new Uint32Array(n);
    this.brain.meshes.forEach((m, mi) => {
      const v = values[mi];
      if (!v) return;
      for (let i = 0; i < v.length; i += 1) {
        if (Number.isNaN(v[i]) || m.region[i] === 0) continue;
        sum[m.region[i]] += v[i];
        cnt[m.region[i]] += 1;
      }
    });
    const rows = [];
    for (let r = 1; r < n; r += 1) if (cnt[r] >= 12) rows.push({ region: this.brain.regions[r], mean: sum[r] / cnt[r] });
    return rows.sort((a, b) => b.mean - a.mean);
  }

  applyLayer() {
    const L = this.state.layer;
    if (!L || !this.brain) return;
    const { values, range } = this.layerValues();
    const lut = COLORMAPS[this.state.cmap];
    this.view.setDisplay({ lut, threshold: this.state.threshold, range: this.state.auto ? range : [0, 1] });
    this.view.setValues(values);
    this.renderLists();
    this.renderLayerCard();
    this.scheduleProbe();
    const hash = L.type === 'receptor' ? `r=${L.id}` : `d=${encodeURIComponent(L.drug.name)}`;
    if (location.hash.slice(1) !== hash) history.replaceState(null, '', `#${hash}`);
  }

  restoreHash() {
    const p = new URLSearchParams(location.hash.slice(1));
    if (p.get('r') && this.receptorById[p.get('r')]) { this.selectReceptor(p.get('r')); return true; }
    if (p.get('d')) {
      const d = this.drugs.find((x) => x.name.toLowerCase() === p.get('d').toLowerCase());
      if (d) { this.selectDrug(d); return true; }
      this.lookup(p.get('d'));
      return true;
    }
    return false;
  }

  /* -------------------------------------------------------------- left */

  buildLeft() {
    this.search = h('input', {
      type: 'search', placeholder: 'Filter… or type any drug name', 'aria-label': 'Search',
      onInput: (e) => { this.state.query = e.target.value.trim(); this.renderLists(); },
      onKeydown: (e) => {
        if (e.key !== 'Enter' || this.state.tab !== 'drugs') return;
        const hits = this.filteredDrugs();
        if (hits.length) this.selectDrug(hits[0]); else if (this.state.query) this.lookup(this.state.query);
      },
    });
    this.tabs = {
      receptors: h('button', { class: 'ls-tab', role: 'tab', onClick: () => this.setTab('receptors') }, 'Receptors'),
      drugs: h('button', { class: 'ls-tab', role: 'tab', onClick: () => this.setTab('drugs') }, `Drugs (${this.drugs.length})`),
    };
    this.list = h('div', { class: 'ls-list', role: 'listbox' });
    this.root.append(h('aside', { class: 'ls-panel ls-left' },
      h('header', { class: 'ls-head' },
        h('div', { class: 'ls-brand' }, h('i'), 'Ligandscape'),
        h('div', { class: 'ls-sub' }, 'Receptor & drug atlas of the human brain')),
      h('div', { class: 'ls-tabs', role: 'tablist' }, this.tabs.receptors, this.tabs.drugs),
      h('div', { class: 'ls-search' }, this.search),
      this.list));
    this.setTab('receptors');
  }

  setTab(tab) {
    this.state.tab = tab;
    Object.entries(this.tabs).forEach(([k, el]) => el.setAttribute('aria-selected', String(k === tab)));
    this.search.placeholder = tab === 'drugs' ? 'Filter… or type any drug + Enter' : 'Filter receptors…';
    this.renderLists();
  }

  filteredDrugs() {
    const q = this.state.query.toLowerCase();
    return this.drugs.filter((d) => !q || d.name.toLowerCase().includes(q) || d.cls.toLowerCase().includes(q)
      || Object.keys(d.weights).some((r) => r.toLowerCase() === q));
  }

  renderLists() {
    if (!this.list) return;
    const L = this.state.layer;
    const q = this.state.query.toLowerCase();
    this.list.replaceChildren();
    if (this.state.tab === 'receptors') {
      for (const sys of SYSTEM_ORDER) {
        const rs = this.receptors.filter((r) => r.system === sys
          && (!q || `${r.label} ${r.id} ${r.system} ${r.tracer} ${r.genes.join(' ')}`.toLowerCase().includes(q)));
        if (!rs.length) continue;
        this.list.append(h('div', { class: 'ls-group' }, h('span', { class: 'ls-dot', style: { width: '7px', height: '7px', borderRadius: '50%', background: rs[0].color } }), sys));
        rs.forEach((r) => this.list.append(h('button', {
          class: 'ls-item', role: 'option', 'aria-current': String(L?.type === 'receptor' && L.id === r.id), onClick: () => this.selectReceptor(r.id),
        }, h('span', { class: 'ls-dot', style: { background: r.color } }), h('span', { class: 'ls-name' }, r.label), h('small', {}, r.tracer))));
      }
      return;
    }
    const hits = this.filteredDrugs();
    const groups = new Map();
    hits.forEach((d) => { const g = d.cls.split(' (')[0]; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(d); });
    for (const [g, ds] of groups) {
      this.list.append(h('div', { class: 'ls-group' }, g));
      ds.forEach((d) => {
        const pills = Object.keys(d.weights).sort((a, b) => d.weights[b] - d.weights[a]).slice(0, 5)
          .map((rid) => h('span', { style: { background: this.receptorById[rid]?.color }, title: this.receptorById[rid]?.label }));
        this.list.append(h('button', {
          class: 'ls-item', role: 'option', 'aria-current': String(L?.type === 'drug' && L.drug === d), onClick: () => this.selectDrug(d), title: d.cls,
        }, h('span', { class: 'ls-name' }, cap(d.name)), h('span', { class: 'ls-pills' }, pills.length ? pills : h('small', {}, 'unmapped'))));
      });
    }
    if (q) {
      const exact = this.drugs.some((d) => d.name.toLowerCase() === q);
      if (!exact) {
        this.list.append(h('div', { class: 'ls-lookup' },
          `Not in the library? Look up “${this.state.query}” live in ChEMBL (via PubChem name resolution).`,
          h('div', {}, h('button', { class: 'ls-btn ls-primary', onClick: () => this.lookup(this.state.query) }, 'Look up in ChEMBL ↗'))));
      }
    }
  }

  async lookup(name) {
    if (this.lookingUp) return;
    this.lookingUp = true;
    toast(`Looking up ${name} in ChEMBL…`, 20000);
    try {
      const rec = await fetchDrugRecord({ name }, this.targetMap, { timeout: 60000, retries: 2 });
      const d = this.prepareDrug({ ...rec, cls: 'Live lookup (this session)', affinities: aggregate(rec, this.targetMap) });
      this.drugs = [d, ...this.drugs.filter((x) => x.chemblId !== d.chemblId)];
      this.tabs.drugs.textContent = `Drugs (${this.drugs.length})`;
      toast(`${cap(name)}: ${rec.activities.length} activities, ${rec.mechanisms.length} mechanisms (${rec.chemblId})`);
      this.selectDrug(d);
    } catch (err) {
      toast(`Lookup failed: ${err.message}. ChEMBL may be busy; try again.`, 6000);
    } finally {
      this.lookingUp = false;
    }
  }

  /* ------------------------------------------------------------- right */

  buildRight() {
    this.layerCard = h('section', { class: 'ls-card' });
    this.probeCard = h('section', { class: 'ls-card' });
    this.root.append(h('aside', { class: 'ls-panel ls-right' }, this.probeCard, this.layerCard));
  }

  colorbar(range, unit) {
    const lut = COLORMAPS[this.state.cmap];
    const sub = new Float32Array(lut.length);
    const off = Math.round(0.12 * 255);
    for (let i = 0; i < 256; i += 1) {
      const j = Math.round(off + (i / 255) * (255 - off)) * 3;
      sub.set([lut[j], lut[j + 1], lut[j + 2]], i * 3);
    }
    return [
      h('div', { class: 'ls-colorbar', style: { background: lutCss(sub) } }),
      h('div', { class: 'ls-cbar-labels' }, h('span', {}, `${pct(range[0])}`), h('span', {}, unit), h('span', {}, `${pct(range[1])}`)),
    ];
  }

  regionList(regions, max = 8) {
    const top = regions.slice(0, max);
    const hi = top[0]?.mean || 1;
    return h('div', { class: 'ls-regions' }, h('ol', {}, top.map((r) => h('li', {},
      h('span', { title: r.region.name }, r.region.name),
      h('div', { class: 'ls-wbar', style: { width: '70px' } }, h('i', { style: { width: `${(r.mean / hi) * 100}%`, background: 'var(--accent)' } })),
      h('span', { class: 'num', style: { color: 'var(--dim)', textAlign: 'right' } }, pct(r.mean))))));
  }

  renderLayerCard() {
    const L = this.state.layer;
    const { range, regions } = this.layerValues();
    const shown = this.state.auto ? range : [0, 1];
    const c = this.layerCard;
    c.replaceChildren();
    if (L.type === 'receptor') {
      const r = this.receptorById[L.id];
      const drugs = this.drugs.filter((d) => d.weights[r.id] >= 0.1)
        .sort((a, b) => (b.affinities[r.id]?.p ?? 0) - (a.affinities[r.id]?.p ?? 0));
      append(c,
        h('div', { class: 'ls-kicker', style: { color: r.color } }, `${r.system} system · receptor density`),
        h('h2', {}, r.label),
        h('div', { class: 'ls-meta' }, `${r.tracer} PET · N = ${r.n ?? '?'}${r.age ? ` · age ${r.age}` : ''}`, h('br'),
          `${r.citation} · neuromaps `, h('code', {}, r.annotation)),
        r.note && h('div', { class: 'ls-warn' }, r.note),
        ...this.colorbar(shown, 'relative density (% of brain max)'),
        h('h3', {}, 'Densest regions'),
        this.regionList(regions),
        RECEPTOR_NOTES[r.id] && [h('h3', {}, 'Pharmacology notes'), h('p', { class: 'ls-note' }, RECEPTOR_NOTES[r.id])],
        h('h3', {}, `Library drugs acting here (${drugs.length})`),
        drugs.length ? h('table', { class: 'ls-table' }, drugs.slice(0, 14).map((d) => h('tr', { class: 'ls-clickable', onClick: () => this.selectDrug(d) },
          h('td', {}, cap(d.name), d.affinities[r.id]?.primary && h('span', { class: 'ls-badge moa', title: 'Curated mechanism of action in ChEMBL' }, 'MoA')),
          h('td', { class: 'num' }, formatAffinity(d.affinities[r.id]?.p)),
          h('td', {}, this.actionBadge(d.affinities[r.id]?.actions))))) : h('div', { class: 'ls-empty' }, 'None in the curated library.'),
      );
      return;
    }

    const d = L.drug;
    const mapped = Object.entries(d.affinities).filter(([rid]) => this.receptorById[rid])
      .sort((a, b) => (d.weights[b[0]] || 0) - (d.weights[a[0]] || 0) || (b[1].p ?? 0) - (a[1].p ?? 0));
    const unmapped = d.mechanisms.filter((m) => !this.targetMap[m.target]);
    const struct = d.pubchemCid
      ? h('img', { class: 'ls-structure', alt: `${d.name} structure`, src: `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/cid/${d.pubchemCid}/PNG?image_size=small` })
      : null;
    const anyWeight = Object.keys(d.weights).length > 0;
    append(c,
      struct,
      h('div', { class: 'ls-kicker' }, d.cls),
      h('h2', {}, cap(d.name)),
      h('div', { class: 'ls-meta' },
        h('a', { href: `https://www.ebi.ac.uk/chembl/explore/compound/${d.chemblId}`, target: '_blank', rel: 'noopener' }, d.chemblId),
        d.pubchemCid && [' · ', h('a', { href: `https://pubchem.ncbi.nlm.nih.gov/compound/${d.pubchemCid}`, target: '_blank', rel: 'noopener' }, `PubChem ${d.pubchemCid}`)]),
      h('div', { style: { clear: 'both' } }),
      anyWeight
        ? this.colorbar(shown, 'affinity-weighted target density')
        : h('div', { class: 'ls-warn' }, mapped.length
          ? 'Its mapped-target data are too weak to paint: off-targets need Ki ≤ 1 µM, backed by a Ki/Kd or by ≥ 2 measurements.'
          : 'None of this compound’s ChEMBL targets are among the 19 PET-mapped receptors, so nothing is painted.'),
      h('h3', {}, 'Mapped targets'),
      mapped.length ? h('table', { class: 'ls-table' }, mapped.map(([rid, a]) => {
        const r = this.receptorById[rid];
        const w = d.weights[rid] || 0;
        return h('tr', {
          class: 'ls-clickable', style: { opacity: w ? 1 : 0.5 }, onClick: () => this.selectReceptor(rid),
          title: `${a.n} ${a.evidence} measurement(s)${w ? '' : ' · below evidence threshold, not painted'} · click to show ${r.label} alone`,
        },
          h('td', {}, h('span', { class: 'ls-dot', style: { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', background: r.color, marginRight: '6px' } }), r.label,
            a.primary && h('span', { class: 'ls-badge moa', title: 'Curated mechanism of action in ChEMBL' }, 'MoA'), this.actionBadge(a.actions)),
          h('td', { class: 'num', style: { color: a.p == null ? 'var(--dim)' : null } }, a.p == null ? 'n/a' : formatAffinity(a.p)),
          h('td', {}, h('div', { class: 'ls-wbar', title: `weight ${w.toFixed(3)}` }, h('i', { style: { width: `${w * 100}%`, background: w ? r.color : 'transparent' } }))));
      })) : h('div', { class: 'ls-empty' }, 'No pChEMBL measurements or mechanisms on mapped targets.'),
      unmapped.length && [h('h3', {}, 'Mechanism targets with no PET map'), h('table', { class: 'ls-table' }, unmapped.map((m) => h('tr', {},
        h('td', {}, m.targetName), h('td', {}, this.actionBadge([m.action])))))],
      anyWeight && [h('h3', {}, 'Where its targets are densest'), this.regionList(regions)],
      anyWeight && [h('h3', {}, 'Hypotheses to explore'), ...Object.keys(d.weights).sort((a, b) => d.weights[b] - d.weights[a]).slice(0, 3)
        .filter((rid) => RECEPTOR_NOTES[rid])
        .map((rid) => h('p', { class: 'ls-note' }, h('b', { style: { color: this.receptorById[rid].color } }, `${this.receptorById[rid].label}: `), RECEPTOR_NOTES[rid]))],
      h('p', { class: 'ls-meta', style: { marginTop: '14px' } },
        'Weight = Ki(best mapped target) / Ki(target): median pChEMBL, preferring binding Ki/Kd. Targets >100× weaker are dropped; MoA targets are always kept. '
        + 'This shows relative affinity, not occupancy at a clinical dose. ', this.chemblRelease ? `Data: ${this.chemblRelease}.` : ''),
    );
  }

  actionBadge(actions) {
    const a = (actions || []).filter(Boolean);
    if (!a.length) return null;
    return h('span', { class: 'ls-badge act' }, a.map((x) => ACTION_LABELS[x] || x.toLowerCase()).join(' / '));
  }

  scheduleProbe() {
    if (this.probeRaf) return;
    this.probeRaf = requestAnimationFrame(() => { this.probeRaf = 0; this.renderProbe(); });
  }

  renderProbe() {
    const hit = this.state.hover || this.state.pinned;
    const c = this.probeCard;
    c.replaceChildren();
    if (!hit) {
      c.append(h('h3', {}, 'Probe'), h('div', { class: 'ls-empty' }, 'Hover over the brain to read every receptor at that point. Click to pin the scalpel there.'));
      return;
    }
    const { values } = this.layerValues();
    const v = values[hit.meshIndex]?.[hit.vertex];
    const m = hit.mesh;
    const L = this.state.layer;
    const label = L.type === 'receptor' ? this.receptorById[L.id].label : cap(L.drug.name);
    const fmt = (x) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(0)}`;
    append(c,
      h('h3', {}, this.state.hover ? 'Probe' : 'Probe · pinned'),
      h('div', { class: 'ls-probe-region' }, hit.region?.name || m.name),
      h('div', { class: 'ls-probe-mni' }, `MNI152  x ${fmt(hit.mni[0])}  y ${fmt(hit.mni[1])}  z ${fmt(hit.mni[2])} mm`),
      h('div', { class: 'ls-probe-value' }, Number.isFinite(v) ? pct(v) : '—', h('small', {}, Number.isFinite(v) ? `${label} · % of brain max` : m.kind === 'context' ? 'cerebellum is not mapped (tracer reference region)' : 'no cortex here (medial wall)')),
    );
    if (!Object.keys(m.maps).length) return;
    const { noData, mapScale } = this.brain;
    const w = L.type === 'drug' ? L.drug.weights : { [L.id]: 1 };
    const rows = [];
    for (const sys of SYSTEM_ORDER) {
      for (const r of this.receptors.filter((x) => x.system === sys)) {
        const raw = m.maps[r.id][hit.vertex];
        const x = raw === noData ? NaN : raw / mapScale;
        const on = !!w[r.id];
        rows.push(
          h('span', { class: `lbl${on ? ' on' : ''}`, title: `Show ${r.label}`, onClick: () => this.selectReceptor(r.id) }, r.label),
          h('div', { class: 'bar' }, h('i', { style: { width: `${(Number.isFinite(x) ? x : 0) * 100}%`, background: r.color, opacity: on || L.type === 'receptor' ? 1 : 0.45 } })),
          h('span', { class: 'v' }, Number.isFinite(x) ? pct(x) : '—'),
        );
      }
    }
    c.append(h('h3', {}, 'All 19 maps at this point'), h('div', { class: 'ls-finger' }, rows));
  }

  /* -------------------------------------------------------------- dock */

  buildDock() {
    const v = this.view;
    const viewBtns = VIEW_BUTTONS.map(([k, label]) => h('button', { class: 'ls-mini', onClick: () => { v.setView(k); syncHemis(); }, title: k }, label));
    const hemiBtn = (hm) => h('button', { class: 'ls-mini on', onClick: (e) => { v.setHemisphere(hm, !v.state.hemis[hm]); e.target.classList.toggle('on', v.state.hemis[hm]); } }, hm);
    const hemis = { L: hemiBtn('L'), R: hemiBtn('R') };
    const syncHemis = () => Object.entries(hemis).forEach(([k, b]) => b.classList.toggle('on', v.state.hemis[k]));
    const range = (attrs, fn) => h('input', { type: 'range', ...attrs, onInput: (e) => fn(Number(e.target.value)) });

    const clipAxis = h('select', { class: 'ls-select', 'aria-label': 'Cut plane', onChange: () => updClip() },
      h('option', { value: '' }, 'No cut'), h('option', { value: 'x' }, 'Sagittal'), h('option', { value: 'y' }, 'Coronal'), h('option', { value: 'z' }, 'Axial'));
    const clipPos = range({ min: -90, max: 90, value: 0, step: 1, 'aria-label': 'Cut position' }, () => updClip());
    let flip = false;
    const flipBtn = h('button', { class: 'ls-mini', title: 'Keep the other side', onClick: () => { flip = !flip; flipBtn.classList.toggle('on', flip); updClip(); } }, '⇄');
    const updClip = () => v.setClip(clipAxis.value || null, Number(clipPos.value), flip);

    const cmap = h('select', { class: 'ls-select', 'aria-label': 'Colour map', onChange: (e) => { this.state.cmap = e.target.value; this.applyLayer(); } },
      Object.keys(COLORMAPS).map((k) => h('option', { value: k }, k)));
    this.lodSelect = h('select', { class: 'ls-select', 'aria-label': 'Mesh resolution', onChange: async (e) => {
      const to = e.target.value;
      e.target.disabled = true;
      toast(`Loading ${to} mesh…`, 30000);
      try { await this.loadLod(to); toast(`${to}: ${this.brain.meshes.reduce((s, m) => s + m.vertexCount, 0).toLocaleString()} vertices`); } catch (err) { toast(err.message, 6000); e.target.value = this.state.lod; }
      e.target.disabled = false;
    } }, h('option', { value: 'standard' }, 'Standard · 155k'), h('option', { value: 'ultra' }, 'Ultra · 400k'));
    const lod = this.lodSelect;
    const auto = h('button', { class: 'ls-mini on', title: 'Stretch colours to this layer’s 2nd–99.5th percentile', onClick: () => { this.state.auto = !this.state.auto; auto.classList.toggle('on', this.state.auto); this.applyLayer(); } }, 'Auto contrast');

    this.root.append(h('nav', { class: 'ls-dock' },
      h('div', { class: 'ls-grp' }, viewBtns),
      h('div', { class: 'ls-sep' }),
      h('div', { class: 'ls-grp' }, hemis.L, hemis.R),
      h('label', {}, 'Cortex', range({ min: 0, max: 1, step: 0.01, value: 1, 'aria-label': 'Cortex opacity' }, (x) => v.setCortexOpacity(x))),
      h('label', {}, 'Inflate', range({ min: 0, max: 1, step: 0.01, value: 0, 'aria-label': 'Inflate cortex' }, (x) => v.setInflation(x))),
      h('div', { class: 'ls-sep' }),
      h('div', { class: 'ls-grp' }, clipAxis, clipPos, flipBtn),
      h('div', { class: 'ls-sep' }),
      h('label', {}, 'Threshold', range({ min: 0, max: 0.9, step: 0.01, value: this.state.threshold, 'aria-label': 'Threshold' }, (x) => { this.state.threshold = x; this.view.setDisplay({ threshold: x }); })),
      h('div', { class: 'ls-grp' }, auto, cmap),
      h('div', { class: 'ls-sep' }),
      h('div', { class: 'ls-grp' }, lod,
        h('button', { class: 'ls-mini', title: 'Copy a link to this view', onClick: () => { navigator.clipboard?.writeText(location.href); toast('Link copied'); } }, 'Link'),
        h('button', { class: 'ls-mini', title: 'Save PNG', onClick: () => this.snapshot() }, 'PNG'),
        h('button', { class: 'ls-mini', title: 'Hide panels (H)', onClick: () => document.body.classList.toggle('ls-clean') }, 'Hide UI')),
    ));
  }

  snapshot() {
    const a = h('a', { href: this.view.snapshot(), download: `ligandscape-${location.hash.slice(3) || 'brain'}.png` });
    a.click();
  }

  onKey(e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('ls-clean');
    if (e.key === 'Escape') { this.state.pinned = null; this.view.probe.group.visible = false; this.scheduleProbe(); }
    const n = Number(e.key);
    if (n >= 1 && n <= VIEW_BUTTONS.length) this.view.setView(VIEW_BUTTONS[n - 1][0]);
  }
}

