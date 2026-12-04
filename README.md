# Ligandscape

**Receptor and drug atlas of the human brain.** Pick one of 19 neurotransmitter receptors or
transporters to see its PET-measured density on a real cortical surface and the deep nuclei.
Or pick a drug: its targets light up, weighted by binding affinity from ChEMBL. The view shows
where the drug acts and suggests hypotheses for its effects and side effects.

Built for pharmacology teaching and for quick research hypotheses. It grew out of
[Brainiact](https://github.com/dhilipkumar99/brainiact): the probe is Brainiact's virtual
scalpel, and the panel design comes from its UI. The schematic artist mesh and hand-placed
ellipsoids are replaced by real MNI152 anatomy.

## What you can do

| | |
|---|---|
| **Receptor maps** | 19 maps from Hansen et al. 2022 (via neuromaps): 5-HT1A/1B/2A/4/6, 5-HTT, D1, D2, DAT, NET, α4β2, M1, VAChT, GABA-A, NMDA, mGluR5, MOR, CB1, H3 |
| **Drug maps** | ~85 curated CNS drugs, or **any compound typed into the search box** (looked up live: PubChem name → ChEMBL mechanisms + pChEMBL activities) |
| **Probe** | Hover anywhere: region (Harvard-Oxford), exact MNI152 coordinate, and all 19 densities at that point. Click to pin the scalpel there |
| **Explain** | Densest regions, a target table (Ki, mechanism-of-action flag, agonist/antagonist), targets with no PET map, textbook notes per target |
| **Anatomy tools** | 9 view presets, hemisphere toggles, cortex transparency to see the basal ganglia, sagittal/coronal/axial cutting plane, cortical inflation |
| **Share** | URL hash per layer (`#r=D2`, `#d=clozapine`), PNG export, a "Hide UI" mode for projection (`H`) |

Keys: `1`–`9` views · `H` hide panels · `Esc` unpin probe.

## Resolution

| | Brainiact | Ligandscape standard | Ligandscape ultra |
|---|---|---|---|
| Cortex | artist mesh, 39k vertices, no real sulci | fsaverage6 pial, 82k vertices | fsaverage pial, 328k vertices |
| Deep structures | hand-placed ellipsoids | 15 Harvard-Oxford structures as 1 mm surfaces (~45k vertices) | same |
| Space | one linear fit to approximate MNI | MNI152 throughout | MNI152 throughout |

## How the data is made

```
pipeline/build_assets.py   Python: PET volumes → per-vertex densities on cortex + subcortex
scripts/build-drugs.mjs    Node: ChEMBL targets + drug pharmacology (same client as the live lookup)
pipeline/validate.py       13 biology checks (e.g. D2 striatum > cortex, 5-HT1A hippocampus > striatum)
```

* **Cortex**: values are sampled at each fsaverage vertex's *registration-fusion* MNI152
  coordinate (Wu et al. 2018), the same mapping `neuromaps.transforms.mni152_to_fsaverage`
  uses. Each value is a 7-point (±1.5 mm) average. Display geometry is carried into MNI152 by an
  affine fitted to those correspondences (median residual ≈ 2 mm).
* **Subcortex**: marching cubes on Harvard-Oxford labels. Vertex values are a Gaussian-weighted
  average of PET voxels inside the structure only, so white matter and CSF don't bleed in.
* **Normalisation**: each map is scaled to its own 0.5–99.5th percentile across the brain
  ("% of brain max"). Tracers have different units, so compare patterns across receptors, not
  absolute numbers.
* **Cerebellum** is drawn for context but not painted: it is the reference region for many of
  these tracers, so its "density" is near zero by construction.
* **Drug weights**: for each mapped receptor, take the median pChEMBL (binding Ki/Kd if any,
  then other binding data, then functional). Weight = Ki(best target)/Ki(target). Targets
  more than 100× weaker are dropped. ChEMBL mechanism-of-action targets are always kept. The
  painted map is the weighted mean of the normalised densities. **This is relative affinity, not
  receptor occupancy**; occupancy also needs free brain concentration at a clinical dose.

### Caveats worth teaching

* Only 19 targets have PET atlases. Many drugs act largely through unmapped targets (H1, α1,
  5-HT2C, 5-HT3, AChE, VMAT2, adenosine...). The UI lists these explicitly rather than hiding them.
* D2 uses [11C]FLB-457, which is tuned for extrastriatal receptors, so striatal D2 is underestimated.
* Group-average maps from healthy adults; tracer cohorts differ in age and sex.
* Peripheral effects (gut, vasculature, pituitary) are outside the brain map.

## Develop

```bash
npm install
npm run dev            # http://localhost:5173
npm test               # vitest: pharmacology, decoding, colormaps
```

Rebuild the data (needs Python ≥ 3.10; downloads ~400 MB of atlases into `.cache/`):

```bash
uv venv .venv && uv pip install --python .venv/bin/python -r pipeline/requirements.txt
npm run data:brain     # standard + ultra meshes and maps
.venv/bin/python pipeline/validate.py
npm run data:drugs     # ChEMBL (cached in .cache/chembl; --refresh to refetch)
```

Add drugs in `src/data/drugCatalog.js`, and receptors or tracers in `pipeline/receptors.py`.

## Data sources and citation

* Hansen JY et al. (2022) Mapping neurotransmitter systems to the structural and functional
  organization of the human neocortex. *Nat Neurosci* 25:1569–1581. Individual tracer studies are
  cited in the app.
* Markello RD et al. (2022) neuromaps. *Nat Methods* 19:1472–1479.
* Wu J et al. (2018) Accurate nonlinear mapping between MNI volumetric and FreeSurfer surface
  coordinate systems. *Hum Brain Mapp* 39:3793–3808.
* Harvard-Oxford atlases (FSL); fsaverage (FreeSurfer).
* ChEMBL (EMBL-EBI, CC BY-SA 3.0); PubChem (NCBI); UniProt.

PET maps keep their original licences (see each neuromaps annotation). For teaching and research
only; not for clinical decisions.
