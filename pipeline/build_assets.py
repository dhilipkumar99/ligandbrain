"""Bake brain geometry + receptor density maps into compact web assets.

    python pipeline/build_assets.py --lod standard   # fsaverage6, 41k vertices / hemisphere
    python pipeline/build_assets.py --lod ultra      # fsaverage, 164k vertices / hemisphere

Everything ends up in MNI152 space (millimetres, RAS):

* Cortex: fsaverage pial + inflated surfaces. Receptor values are sampled at
  each vertex's registration-fusion coordinate (Wu et al. 2018, as used by
  neuromaps.transforms.mni152_to_fsaverage), so values are exact MNI152 lookups.
  The display geometry (fsaverage/MNI305) is carried into MNI152 with an affine
  fitted to those same correspondences.
* Subcortex: Harvard-Oxford structures meshed by marching cubes. Vertex values
  are a distance-weighted average of the PET voxels *inside* the structure, so
  white matter and CSF do not bleed into the surface colour.
* Cerebellum: context only (it is the reference region for many of the tracers,
  so its "density" is ~0 by construction and would mislead).

Output: public/data/<lod>/brain.json (manifest) + brain.bin (typed arrays).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import nibabel as nib
import numpy as np
from scipy import ndimage, sparse
from scipy.spatial import cKDTree
from skimage import measure

sys.path.insert(0, str(Path(__file__).parent))
from receptors import RECEPTORS, SYSTEM_COLORS  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
OUT = ROOT / "public" / "data"
DENSITY = {"standard": "41k", "ultra": "164k"}
POS_SCALE = 1 / 200  # int16 positions: 0.005 mm steps, ±163 mm range

SUBCORTICAL = {  # Harvard-Oxford subcortical label -> (display name, group)
    4: ("Left Thalamus", "Thalamus"), 15: ("Right Thalamus", "Thalamus"),
    5: ("Left Caudate", "Caudate"), 16: ("Right Caudate", "Caudate"),
    6: ("Left Putamen", "Putamen"), 17: ("Right Putamen", "Putamen"),
    7: ("Left Pallidum", "Pallidum"), 18: ("Right Pallidum", "Pallidum"),
    11: ("Left Accumbens", "Accumbens"), 21: ("Right Accumbens", "Accumbens"),
    9: ("Left Hippocampus", "Hippocampus"), 19: ("Right Hippocampus", "Hippocampus"),
    10: ("Left Amygdala", "Amygdala"), 20: ("Right Amygdala", "Amygdala"),
    8: ("Brainstem", "Brainstem"),
}


# --------------------------------------------------------------------------- io

def log(*a):
    print("[build]", *a, flush=True)


def load_volume(path: Path) -> nib.Nifti1Image:
    img = nib.load(str(path))
    data = np.asarray(img.dataobj, dtype=np.float32)
    data = np.nan_to_num(data.reshape(data.shape[:3]))
    return nib.Nifti1Image(data, img.affine)


def sample_world(img: nib.Nifti1Image, xyz: np.ndarray, order: int = 1) -> np.ndarray:
    """Sample a volume at world (mm) coordinates; outside the field of view -> 0."""
    ijk = nib.affines.apply_affine(np.linalg.inv(img.affine), xyz)
    return ndimage.map_coordinates(np.asarray(img.dataobj), ijk.T, order=order, mode="constant", cval=0.0)


def neuromaps_meta() -> dict:
    import neuromaps
    meta = json.loads((Path(neuromaps.__file__).parent / "datasets" / "data" / "meta.json").read_text())
    return {tuple(a["annot"].get(k) or a["annot"].get("den") for k in ("source", "desc", "space", "res")):
            a.get("demographics", {}) for a in meta["annotations"]}


# --------------------------------------------------------------------- geometry

def taubin(verts: np.ndarray, faces: np.ndarray, iters: int = 12, lam: float = 0.5, mu: float = -0.53):
    n = len(verts)
    i = np.concatenate([faces[:, 0], faces[:, 1], faces[:, 2], faces[:, 1], faces[:, 2], faces[:, 0]])
    j = np.concatenate([faces[:, 1], faces[:, 2], faces[:, 0], faces[:, 0], faces[:, 1], faces[:, 2]])
    adj = sparse.coo_matrix((np.ones(len(i)), (i, j)), shape=(n, n)).tocsr()
    adj.data[:] = 1.0
    deg = np.asarray(adj.sum(1)).ravel()
    deg[deg == 0] = 1
    lap = sparse.diags(1 / deg) @ adj
    v = verts.astype(np.float64)
    for _ in range(iters):
        v = v + lam * (lap @ v - v)
        v = v + mu * (lap @ v - v)
    return v.astype(np.float32)


def mesh_mask(mask: np.ndarray, affine: np.ndarray, upsample: int, sigma: float = 1.0):
    """Smooth iso-surface of a binary mask, returned in world coordinates."""
    pad = 3
    m = np.pad(mask.astype(np.float32), pad)
    field = ndimage.gaussian_filter(m, sigma)
    if upsample > 1:
        field = ndimage.zoom(field, upsample, order=1)
    verts, faces, _, _ = measure.marching_cubes(field, 0.5)
    verts = verts / upsample - pad
    # skimage winds faces so normals point toward increasing field (inward): flip.
    faces = faces[:, ::-1].copy()
    verts = taubin(verts, faces, iters=8)
    return nib.affines.apply_affine(affine, verts).astype(np.float32), faces.astype(np.uint32)


def fit_affine(src: np.ndarray, dst: np.ndarray) -> np.ndarray:
    a = np.c_[src, np.ones(len(src))]
    m, *_ = np.linalg.lstsq(a, dst, rcond=None)
    out = np.eye(4)
    out[:3, :] = m.T
    return out


def largest_component(mask: np.ndarray) -> np.ndarray:
    lab, n = ndimage.label(mask)
    if n == 0:
        return mask
    sizes = ndimage.sum(mask, lab, range(1, n + 1))
    return lab == (1 + int(np.argmax(sizes)))


# ------------------------------------------------------------------------ build

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lod", choices=DENSITY, default="standard")
    args = ap.parse_args()
    den = DENSITY[args.lod]
    upsample = 1  # 1 mm marching cubes; finer adds bytes, not anatomy (atlas is 1 mm)

    from neuromaps.datasets import fetch_annotation, fetch_atlas, fetch_regfusion
    from nilearn import datasets as nds
    from nilearn.datasets import load_mni152_brain_mask

    nm_dir = str(CACHE / "neuromaps")
    meta = neuromaps_meta()

    # ---- receptor volumes
    log("loading receptor volumes")
    vols = []
    for r in RECEPTORS:
        p = fetch_annotation(source=r["nm"][0], desc=r["nm"][1], space=r["nm"][2], res=r["nm"][3],
                             data_dir=nm_dir, verbose=0)
        vols.append(load_volume(Path(p)))

    # ---- atlases
    ho_sub = nds.fetch_atlas_harvard_oxford("sub-maxprob-thr25-1mm", data_dir=str(CACHE / "nilearn"))
    ho_cort = nds.fetch_atlas_harvard_oxford("cort-maxprob-thr25-1mm", data_dir=str(CACHE / "nilearn"),
                                             symmetric_split=True)
    sub_img = ho_sub.maps if hasattr(ho_sub.maps, "affine") else nib.load(ho_sub.maps)
    cort_img = ho_cort.maps if hasattr(ho_cort.maps, "affine") else nib.load(ho_cort.maps)
    sub_lab = np.asarray(sub_img.dataobj).astype(np.int16)
    cort_lab = np.asarray(cort_img.dataobj).astype(np.int16)
    cort_names = list(ho_cort.labels)

    regions: list[dict] = []  # index = region id stored per vertex

    def region_id(name, group, kind):
        for i, rg in enumerate(regions):
            if rg["name"] == name:
                return i
        regions.append(dict(name=name, group=group, kind=kind))
        return len(regions) - 1

    region_id("Medial wall (no cortex)", "Medial wall", "none")
    meshes, blobs = [], []
    offset = 0

    def add_blob(arr: np.ndarray) -> dict:
        nonlocal offset
        arr = np.ascontiguousarray(arr)
        pad = (-offset) % 4
        if pad:
            blobs.append(b"\0" * pad)
            offset += pad
        view = dict(offset=offset, length=int(arr.size), dtype=str(arr.dtype))
        blobs.append(arr.tobytes())
        offset += arr.nbytes
        return view

    def q_pos(v: np.ndarray) -> np.ndarray:
        return np.round(v / POS_SCALE).astype(np.int16)

    raw_values = []  # per mesh: (V, R) float32 raw samples

    # ---- cortex
    atlas = fetch_atlas("fsaverage", den, data_dir=nm_dir, verbose=0)
    rf = fetch_regfusion("fsaverage", data_dir=nm_dir, verbose=0)[den]
    cort_mask = cort_lab > 0
    _, nearest_idx = ndimage.distance_transform_edt(~cort_mask, return_indices=True)
    cort_inv = np.linalg.inv(cort_img.affine)

    hemis = {}
    for h, side in (("L", "Left"), ("R", "Right")):
        pial, faces = (np.asarray(a) for a in nib.load(str(getattr(atlas["pial"], h))).agg_data())
        white = nib.load(str(getattr(atlas["white"], h))).agg_data()[0]
        infl = nib.load(str(getattr(atlas["inflated"], h))).agg_data()[0]
        sulc = nib.load(str(getattr(atlas["sulc"], h))).agg_data()
        cortex = nib.load(str(getattr(atlas["medial"], h))).agg_data().astype(bool)
        mni = np.loadtxt(str(getattr(rf, h)))
        hemis[h] = dict(pial=pial, white=white, infl=infl, faces=faces, sulc=sulc, cortex=cortex, mni=mni, side=side)

    # fsaverage (MNI305-like) -> MNI152, fitted on cortical vertices of both hemispheres
    src = np.concatenate([(d["pial"] + d["white"])[d["cortex"]] / 2 for d in hemis.values()])
    dst = np.concatenate([d["mni"][d["cortex"]] for d in hemis.values()])
    fs2mni = fit_affine(src, dst)
    resid = np.linalg.norm(nib.affines.apply_affine(fs2mni, src) - dst, axis=1)
    log(f"fsaverage->MNI152 affine fit: median residual {np.median(resid):.2f} mm (n={len(src)})")

    for h, d in hemis.items():
        pial = nib.affines.apply_affine(fs2mni, d["pial"]).astype(np.float32)
        infl = d["infl"].astype(np.float32).copy()
        # place inflated hemispheres side by side with a 6 mm gap
        infl[:, 0] += (-(infl[:, 0].max()) - 3) if h == "L" else (-(infl[:, 0].min()) + 3)
        infl[:, 1] += pial[:, 1].mean() - infl[:, 1].mean()
        infl[:, 2] += pial[:, 2].mean() - infl[:, 2].mean()

        # receptor samples: average a 7-point stencil (±1.5 mm) around each regfusion coordinate
        stencil = np.array([[0, 0, 0], [1.5, 0, 0], [-1.5, 0, 0], [0, 1.5, 0], [0, -1.5, 0], [0, 0, 1.5], [0, 0, -1.5]])
        vals = np.stack([np.mean([sample_world(v, d["mni"] + s) for s in stencil], axis=0) for v in vols], 1)
        vals[~d["cortex"]] = np.nan

        # anatomical label: nearest Harvard-Oxford cortical voxel
        ijk = np.clip(np.round(nib.affines.apply_affine(cort_inv, d["mni"])).astype(int), 0, np.array(cort_lab.shape) - 1)
        near = nearest_idx[:, ijk[:, 0], ijk[:, 1], ijk[:, 2]]
        labs = cort_lab[near[0], near[1], near[2]]
        rid = np.zeros(len(labs), np.uint16)
        for lab in np.unique(labs):
            name = cort_names[lab]
            group = name.replace("Left ", "").replace("Right ", "").split(",")[0]
            rid[labs == lab] = region_id(name, group, "cortex")
        rid[~d["cortex"]] = 0

        sulc = d["sulc"]
        sulc8 = np.clip((sulc - sulc.min()) / (np.ptp(sulc) + 1e-9) * 255, 0, 255).astype(np.uint8)
        meshes.append(dict(
            name=f"{d['side']} cortex", kind="cortex", hemi=h, vertexCount=int(len(pial)), triangleCount=int(len(d["faces"])),
            position=add_blob(q_pos(pial)), inflated=add_blob(q_pos(infl)), mni=add_blob(q_pos(d["mni"].astype(np.float32))),
            sulc=add_blob(sulc8), region=add_blob(rid), index=add_blob(d["faces"].astype(np.uint32)),
        ))
        raw_values.append(vals)
        log(f"cortex {h}: {len(pial)} vertices, {len(d['faces'])} triangles")

    # ---- subcortex
    sub_aff = sub_img.affine
    vox_xyz_cache = {}
    for lab, (name, group) in SUBCORTICAL.items():
        mask = largest_component(sub_lab == lab)
        verts, faces = mesh_mask(mask, sub_aff, upsample)
        ijk = np.argwhere(mask)
        xyz = nib.affines.apply_affine(sub_aff, ijk)
        vox_vals = np.stack([sample_world(v, xyz) for v in vols], 1)
        tree = cKDTree(xyz)
        k = min(19, len(xyz))
        dist, idx = tree.query(verts, k=k)
        w = np.exp(-(dist ** 2) / (2 * 1.5 ** 2))
        vals = (vox_vals[idx] * w[..., None]).sum(1) / w.sum(1, keepdims=True)
        vox_xyz_cache[lab] = xyz
        rid = np.full(len(verts), region_id(name, group, "subcortex"), np.uint16)
        meshes.append(dict(
            name=name, kind="subcortex", hemi="L" if name.startswith("Left") else "R" if name.startswith("Right") else "M",
            vertexCount=int(len(verts)), triangleCount=int(len(faces)),
            position=add_blob(q_pos(verts)), region=add_blob(rid), index=add_blob(faces),
        ))
        raw_values.append(vals.astype(np.float32))
        log(f"{name}: {len(verts)} vertices")

    # ---- cerebellum (context)
    bm = load_mni152_brain_mask(resolution=1)
    ijk = np.argwhere(np.ones(sub_lab.shape, bool))
    xyz = nib.affines.apply_affine(sub_aff, ijk)
    brain = (sample_world(bm, xyz, order=0) > 0.5).reshape(sub_lab.shape)
    ys, zs = xyz[:, 1].reshape(sub_lab.shape), xyz[:, 2].reshape(sub_lab.shape)
    stem = ndimage.binary_dilation(sub_lab == 8, iterations=2)
    cereb = brain & (sub_lab == 0) & (cort_lab == 0) & ~stem & (ys < -38) & (zs < 0)
    cereb = ndimage.binary_opening(cereb, iterations=2)
    cereb = largest_component(cereb)
    cereb = ndimage.binary_closing(cereb, iterations=2)
    log(f"cerebellum mask: {cereb.sum() / 1000:.0f} cm3")
    verts, faces = mesh_mask(cereb, sub_aff, upsample, sigma=1.2)
    rid = np.full(len(verts), region_id("Cerebellum", "Cerebellum", "context"), np.uint16)
    meshes.append(dict(name="Cerebellum", kind="context", hemi="M", vertexCount=int(len(verts)), triangleCount=int(len(faces)),
                       position=add_blob(q_pos(verts)), region=add_blob(rid), index=add_blob(faces)))
    raw_values.append(None)

    # ---- normalise each receptor over every mapped vertex, then quantise to uint8 (255 = no data)
    allv = np.concatenate([v for v in raw_values if v is not None])
    receptors_out = []
    for ri, r in enumerate(RECEPTORS):
        col = allv[:, ri]
        col = col[np.isfinite(col)]
        lo, hi = np.percentile(col, 0.5), np.percentile(col, 99.5)
        demo = meta.get(tuple(r["nm"]), {})
        receptors_out.append(dict(
            id=r["id"], label=r["label"], system=r["system"], color=SYSTEM_COLORS[r["system"]], tracer=r["tracer"],
            source=r["nm"][0], annotation="/".join(r["nm"]), n=demo.get("N"), age=demo.get("age"),
            citation=r["citation"], genes=r["genes"], require=r.get("require", []), note=r.get("note", ""),
            rawRange=[float(lo), float(hi)],
        ))
        for mi, vals in enumerate(raw_values):
            if vals is None:
                continue
            q = np.clip((vals[:, ri] - lo) / (hi - lo), 0, 1)
            q = np.where(np.isfinite(vals[:, ri]), np.round(q * 254), 255).astype(np.uint8)
            meshes[mi].setdefault("maps", []).append(add_blob(q))

    out = OUT / args.lod
    out.mkdir(parents=True, exist_ok=True)
    (out / "brain.bin").write_bytes(b"".join(blobs))
    manifest = dict(
        version=1, lod=args.lod, density=den, space="MNI152 (mm, RAS)", positionScale=POS_SCALE,
        noData=255, mapScale=254, receptors=receptors_out, regions=regions, meshes=meshes,
        provenance=dict(
            cortex=f"fsaverage {den} pial/inflated (neuromaps); values sampled via registration fusion (Wu et al. 2018)",
            subcortex="Harvard-Oxford subcortical atlas, maxprob thr25 1mm (FSL)",
            cortexLabels="Harvard-Oxford cortical atlas, maxprob thr25 1mm, nearest labelled voxel",
            receptors="Hansen et al. 2022 Nat Neurosci receptor set, distributed by neuromaps (Markello et al. 2022)",
            fs2mniResidualMm=float(np.median(resid)),
        ),
    )
    (out / "brain.json").write_text(json.dumps(manifest, separators=(",", ":")))
    size = (out / "brain.bin").stat().st_size / 1e6
    log(f"wrote {out}/brain.bin ({size:.1f} MB), {sum(m['vertexCount'] for m in meshes)} vertices total")


if __name__ == "__main__":
    main()
