/**
 * Isomorphic ChEMBL / PubChem / UniProt client (runs in Node >= 18 and the browser).
 *
 * Used twice: by scripts/build-drugs.mjs to bake the curated drug library, and live in
 * the browser to look up any other compound. All three services send CORS headers.
 */

export const CHEMBL = 'https://www.ebi.ac.uk/chembl/api/data';
const PUBCHEM = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug';
const UNIPROT = 'https://rest.uniprot.org/uniprotkb';

/**
 * Target types whose ligands act on the mapped receptor. PROTEIN FAMILY targets (e.g. "D2-like
 * dopamine receptor") are kept only to recognise curated mechanisms; ChEMBL files many MoAs
 * there. Affinities measured against a family are ignored (see core/pharmacology.js).
 */
const MAX_FAMILY_SIZE = 6;
const TARGET_TYPES = new Set(['SINGLE PROTEIN', 'PROTEIN COMPLEX', 'PROTEIN COMPLEX GROUP', 'SELECTIVITY GROUP', 'PROTEIN FAMILY']);

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

export async function fetchJSON(url, { retries = 3, timeout = 45000, signal } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onAbort);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.json();
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err;
      if (attempt < retries) await sleep(800 * 2 ** attempt);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }
  throw lastErr;
}

/** Follow ChEMBL pagination and return every record under `key`. */
export async function chemblAll(path, key, opts) {
  const out = [];
  let url = `${CHEMBL}/${path}${path.includes('?') ? '&' : '?'}format=json&limit=${opts?.pageSize || 1000}`;
  while (url) {
    const page = await fetchJSON(url, opts);
    if (!page) break;
    out.push(...(page[key] || []));
    const next = page.page_meta?.next;
    url = next ? new URL(next, 'https://www.ebi.ac.uk').toString() : null;
  }
  return out;
}

/* ------------------------------------------------------------------ targets */

export async function uniprotAccession(gene) {
  const q = encodeURIComponent(`gene_exact:${gene} AND organism_id:9606 AND reviewed:true`);
  const d = await fetchJSON(`${UNIPROT}/search?query=${q}&fields=accession,gene_primary&format=json&size=5`);
  const hit = d?.results?.find((r) => r.genes?.some((g) => g.geneName?.value === gene)) || d?.results?.[0];
  if (!hit) throw new Error(`No reviewed human UniProt entry for ${gene}`);
  return hit.primaryAccession;
}

/**
 * Resolve each receptor to the human ChEMBL targets that contain its protein.
 * Returns { targets: { CHEMBLxxx: { name, type, receptors: [ids] } }, accessions: {gene: acc} }.
 */
export const targetsForAccession = (acc) => chemblAll(
  `target.json?target_components__accession=${acc}&organism=Homo%20sapiens`, 'targets', { pageSize: 100, timeout: 150000, retries: 4 },
);

export async function resolveReceptorTargets(receptors, log = () => {}, { lookup = targetsForAccession, accession = uniprotAccession } = {}) {
  const accessions = {};
  const genes = [...new Set(receptors.flatMap((r) => [...r.genes, ...(r.require || [])]))];
  for (const g of genes) accessions[g] = await accession(g);

  // fetch every receptor's candidate targets concurrently, then merge in registry order
  const found = await Promise.all(receptors.map((r) => lookup(accessions[r.genes[0]])));
  const targets = {};
  receptors.forEach((r, i) => {
    const required = (r.require || []).map((g) => accessions[g]);
    let kept = 0;
    for (const t of found[i]) {
      if (t.organism !== 'Homo sapiens' || !TARGET_TYPES.has(t.target_type)) continue;
      // broad families ("Serotonin (5-HT) receptor", 17 members) do not imply action at a given member
      if (t.target_type === 'PROTEIN FAMILY' && (t.target_components || []).length > MAX_FAMILY_SIZE) continue;
      const comps = new Set((t.target_components || []).map((c) => c.accession));
      if (required.some((a) => !comps.has(a))) continue;
      // GABA-A: the benzodiazepine site needs a complex, not an isolated subunit
      if (r.id === 'GABAA' && t.target_type === 'SINGLE PROTEIN') continue;
      const entry = targets[t.target_chembl_id] ||= {
        name: t.pref_name, type: t.target_type, receptors: [], ...(t.target_type === 'PROTEIN FAMILY' ? { family: true } : {}),
      };
      if (!entry.receptors.includes(r.id)) entry.receptors.push(r.id);
      kept += 1;
    }
    log(`${r.id}: ${kept} ChEMBL targets via ${r.genes[0]} (${accessions[r.genes[0]]})`);
  });
  return { accessions, targets };
}

/* -------------------------------------------------------------- molecules */

/**
 * Name -> candidate ChEMBL molecule ids, via PubChem synonyms (ChEMBL's own name
 * search is the slowest and least reliable endpoint of its API).
 */
export async function resolveName(name, opts) {
  const d = await fetchJSON(`${PUBCHEM}/compound/name/${encodeURIComponent(name)}/synonyms/JSON`, { retries: 1, ...opts });
  const info = d?.InformationList?.Information?.[0];
  if (!info) return null;
  const ids = [...new Set((info.Synonym || []).filter((s) => /^CHEMBL\d+$/.test(s)))];
  return { cid: info.CID, chemblIds: ids };
}

/**
 * ChEMBL files curated mechanisms under the approved form (often a salt, e.g. imipramine HCl),
 * so query by parent id, and fall back to the molecule itself.
 */
export async function fetchMechanisms(chemblId, opts) {
  const byParent = await chemblAll(`mechanism.json?parent_molecule_chembl_id=${chemblId}`, 'mechanisms', opts);
  const rows = byParent.length ? byParent : await chemblAll(`mechanism.json?molecule_chembl_id=${chemblId}`, 'mechanisms', opts);
  const seen = new Set();
  return rows.filter((m) => {
    const k = `${m.target_chembl_id}|${m.action_type}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Mechanisms with readable target names, in the shape stored in drug records. */
export async function fetchMechanismRecords(chemblId, targetMap, opts) {
  const mechanisms = await fetchMechanisms(chemblId, opts);
  const unmapped = [...new Set(mechanisms.map((m) => m.target_chembl_id).filter((t) => t && !targetMap[t]))];
  const names = await fetchTargetNames(unmapped, opts);
  return mechanisms.map((m) => ({
    target: m.target_chembl_id,
    targetName: targetMap[m.target_chembl_id]?.name || names[m.target_chembl_id]?.name || m.target_chembl_id,
    action: m.action_type,
    moa: m.mechanism_of_action,
  }));
}

export async function fetchActivities(chemblId, targetIds, opts) {
  const out = [];
  const ids = [...targetIds];
  if (!ids.length) return out;
  for (let i = 0; i < ids.length; i += 60) {
    const chunk = ids.slice(i, i + 60).join(',');
    const rows = await chemblAll(
      `activity.json?molecule_chembl_id=${chemblId}&target_chembl_id__in=${chunk}&pchembl_value__isnull=false`
      + '&only=target_chembl_id,standard_type,standard_relation,pchembl_value,assay_type,data_validity_comment,document_chembl_id',
      'activities',
      opts,
    );
    out.push(...rows);
  }
  return out;
}

export async function fetchTargetNames(ids, opts) {
  if (!ids.length) return {};
  const rows = await chemblAll(`target.json?target_chembl_id__in=${ids.join(',')}&only=target_chembl_id,pref_name,organism`, 'targets', opts);
  return Object.fromEntries(rows.map((t) => [t.target_chembl_id, { name: t.pref_name, organism: t.organism }]));
}

/** Count of pChEMBL activities a molecule has on the mapped targets (to pick among PubChem's ChEMBL ids). */
async function activityCount(chemblId, targetIds, opts) {
  const d = await fetchJSON(
    `${CHEMBL}/activity.json?format=json&limit=1&molecule_chembl_id=${chemblId}&pchembl_value__isnull=false&target_chembl_id__in=${targetIds.slice(0, 60).join(',')}`,
    opts,
  );
  return d?.page_meta?.total_count || 0;
}

/**
 * Raw pharmacology record for one compound: its ChEMBL mechanisms and its pChEMBL
 * activities on every mapped target. Aggregation happens in core/pharmacology.js.
 */
export async function fetchDrugRecord({ name, chemblId, cid }, targetMap, opts = {}) {
  const targetIds = Object.keys(targetMap).filter((t) => !targetMap[t].family);
  let id = chemblId;
  let pubchemCid = cid;
  if (!id) {
    const r = await resolveName(name, opts);
    if (!r || !r.chemblIds.length) throw new Error(`Could not find "${name}" in PubChem/ChEMBL`);
    pubchemCid = r.cid;
    id = r.chemblIds[0];
    if (r.chemblIds.length > 1) {
      let best = -1;
      for (const cand of r.chemblIds.slice(0, 4)) {
        const mech = (await fetchMechanisms(cand, opts)).length;
        const score = (mech ? 1e6 : 0) + await activityCount(cand, targetIds, opts);
        if (score > best) { best = score; id = cand; }
      }
    }
  }
  const [mechanisms, activities] = await Promise.all([fetchMechanismRecords(id, targetMap, opts), fetchActivities(id, targetIds, opts)]);
  return {
    name,
    chemblId: id,
    pubchemCid: pubchemCid ?? null,
    mechanisms,
    activities: activities.map((a) => ({
      target: a.target_chembl_id,
      type: a.standard_type,
      assay: a.assay_type,
      p: Number(a.pchembl_value),
      flag: a.data_validity_comment || null,
    })),
  };
}
