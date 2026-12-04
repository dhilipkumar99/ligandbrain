#!/usr/bin/env node
/**
 * Bake ChEMBL pharmacology for the curated drug library.
 *
 *   node scripts/build-drugs.mjs            # resolve targets + all drugs (cached)
 *   node scripts/build-drugs.mjs --refresh  # ignore the cache
 *
 * Writes public/data/targets.json and public/data/drugs.json. Raw API responses are
 * cached under .cache/chembl so reruns are fast and the build is reproducible.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveReceptorTargets, fetchDrugRecord, fetchMechanismRecords, fetchJSON, CHEMBL, targetsForAccession, uniprotAccession,
} from '../src/data/chembl.js';
import { aggregate, weights } from '../src/core/pharmacology.js';
import { DRUG_CATALOG } from '../src/data/drugCatalog.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, '.cache', 'chembl');
const OUT = path.join(ROOT, 'public', 'data');
const refresh = process.argv.includes('--refresh');

async function cached(key, fn) {
  const file = path.join(CACHE, `${key.replace(/[^\w.-]+/g, '_')}.json`);
  if (!refresh) {
    try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { /* miss */ }
  }
  const value = await fn();
  await fs.writeFile(file, JSON.stringify(value));
  return value;
}

async function pool(items, n, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  }));
  return results;
}

async function bake(d, targetMap, failures) {
  try {
    const rec = await cached(`drug-${d.name}`, () => fetchDrugRecord({ name: d.name, chemblId: d.chemblId }, targetMap, { retries: 4, timeout: 120000 }));
    // mechanisms are cached separately (they are looked up by parent id, see chembl.js)
    rec.mechanisms = await cached(`mech-${rec.chemblId}`, () => fetchMechanismRecords(rec.chemblId, targetMap, { retries: 4, timeout: 120000 }));
    const aff = aggregate(rec, targetMap);
    const w = weights(aff);
    console.log(`  ${d.name.padEnd(24)} ${rec.chemblId.padEnd(14)} mapped: ${Object.keys(w).join(', ') || '—'}`);
    return {
      name: d.name, cls: d.cls, chemblId: rec.chemblId, pubchemCid: rec.pubchemCid,
      mechanisms: rec.mechanisms, affinities: aff,
    };
  } catch (err) {
    failures.push(`${d.name}: ${err.message.slice(0, 120)}`);
    return null;
  }
}

async function main() {
  await fs.mkdir(CACHE, { recursive: true });
  const manifest = JSON.parse(await fs.readFile(path.join(OUT, 'standard', 'brain.json'), 'utf8'));
  const receptors = manifest.receptors;

  const status = await fetchJSON(`${CHEMBL}/status.json`).catch(() => null);
  console.log(`ChEMBL release: ${status?.chembl_db_version ?? 'unknown'}`);

  const resolved = await resolveReceptorTargets(receptors, (m) => console.log('  ', m), {
    lookup: (acc) => cached(`target-${acc}`, () => targetsForAccession(acc)),
    accession: (gene) => cached(`uniprot-${gene}`, () => uniprotAccession(gene)),
  });
  const targetMap = resolved.targets;
  await fs.writeFile(path.join(OUT, 'targets.json'), JSON.stringify({
    chemblRelease: status?.chembl_db_version ?? null, accessions: resolved.accessions, targets: targetMap,
  }));
  console.log(`${Object.keys(targetMap).length} ChEMBL targets mapped to ${receptors.length} receptors`);

  // ChEMBL intermittently returns 500s; successes are cached, so a few passes fill the gaps
  let failures = [];
  let drugs = [];
  for (let pass = 1; pass <= 4; pass += 1) {
    failures = [];
    drugs = await pool(DRUG_CATALOG, 6, (d) => bake(d, targetMap, failures));
    if (!failures.length) break;
    console.log(`pass ${pass}: ${failures.length} failed, retrying…`);
  }

  const ok = drugs.filter(Boolean);
  await fs.writeFile(path.join(OUT, 'drugs.json'), JSON.stringify({
    chemblRelease: status?.chembl_db_version ?? null, generated: new Date().toISOString().slice(0, 10), drugs: ok,
  }));
  console.log(`\n${ok.length}/${DRUG_CATALOG.length} drugs baked to public/data/drugs.json`);
  if (failures.length) {
    console.log('Failed:');
    failures.forEach((f) => console.log('  ', f));
    process.exitCode = ok.length ? 0 : 1;
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
