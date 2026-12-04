"""Biological sanity checks on the baked assets (run after build_assets.py).

    python pipeline/validate.py [standard|ultra]

Each check encodes a well-replicated feature of human receptor anatomy. If a
pipeline change breaks registration, sampling or normalisation, these fail.
"""
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]

CHECKS = [  # (receptor, higher group, lower group, why)
    ("DAT", "Putamen", "Cortex", "dopamine terminals are striatal"),
    ("D1", "Putamen", "Cortex", "D1 is densest in striatum"),
    ("D2", "Putamen", "Cortex", "D2 is densest in striatum"),
    ("VAChT", "Putamen", "Cortex", "striatal cholinergic interneurons"),
    ("5HT4", "Putamen", "Cortex", "5-HT4 is densest in striatum"),
    ("5HT1A", "Hippocampus", "Putamen", "5-HT1A is limbic, sparse in striatum"),
    ("5HT1A", "Cortex", "Caudate", "5-HT1A is cortical, sparse in striatum"),
    ("5HT2A", "Cortex", "Thalamus", "5-HT2A is neocortical"),
    ("5HT2A", "Cortex", "Caudate", "5-HT2A is neocortical"),
    ("A4B2", "Thalamus", "Cortex", "α4β2 is densest in thalamus"),
    ("MOR", "Accumbens", "Cortex", "μ-opioid receptors are dense in ventral striatum"),
    ("5HTT", "Thalamus", "Cortex", "SERT is dense in thalamus, sparse in cortex"),
    ("GABAA", "Cortex", "Thalamus", "BZ-site density is cortical"),
]


def main(lod="standard"):
    m = json.loads((ROOT / f"public/data/{lod}/brain.json").read_text())
    b = (ROOT / f"public/data/{lod}/brain.bin").read_bytes()
    arr = lambda v: np.frombuffer(b, dtype=v["dtype"], count=v["length"], offset=v["offset"])  # noqa: E731
    ids = [r["id"] for r in m["receptors"]]
    groups = {}
    for mesh in m["meshes"]:
        if "maps" not in mesh:
            continue
        g = "Cortex" if mesh["kind"] == "cortex" else m["regions"][arr(mesh["region"])[0]]["group"]
        M = np.stack([arr(x) for x in mesh["maps"]], 1).astype(float)
        M[M == m["noData"]] = np.nan
        groups.setdefault(g, []).append(M / m["mapScale"])
    means = {g: np.nanmean(np.concatenate(v), 0) for g, v in groups.items()}

    failed = 0
    for rid, hi, lo, why in CHECKS:
        i = ids.index(rid)
        ok = means[hi][i] > means[lo][i]
        failed += not ok
        print(f"{'PASS' if ok else 'FAIL'}  {rid:6} {hi} {means[hi][i]:.2f} > {lo} {means[lo][i]:.2f}  ({why})")
    n_vert = sum(x["vertexCount"] for x in m["meshes"])
    print(f"\n{lod}: {n_vert:,} vertices, {len(m['regions'])} regions, {len(ids)} receptors; {len(CHECKS) - failed}/{len(CHECKS)} checks passed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main(*sys.argv[1:])
