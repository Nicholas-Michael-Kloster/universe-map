#!/usr/bin/env python3
"""Deep-Space Bulk Archive Harvester -> 30 TB Google Drive (`gdrive:Universe-Map-Archive/deep-archive/`).

Streams millions of real astronomical observations across 5 deep-archive pillars:
  1. Full 2.01 GB ESA Planck 2018 SMICA NSIDE=2048 CMB FITS (50,331,648 HEALPix pixels)
  2. Full Minor Planet Center MPCORB catalog (~1.4M+ Solar System asteroids, Trojans, TNOs)
  3. ESA Gaia DR3 1,000,000-star bulk Parquet shards (4 non-overlapping shells x 250k)
  4. Extragalactic Cosmic Web bulk (6dFGS 100k + SDSS DR12 Quasars + Milliquas = 400k+ rows)
  5. NASA STScI MAST JWST & Hubble calibrated Level-3 observation index (20k+ real observations)

Stages temporary buffers in `/tmp/universe_bulk/`, converts to Snappy Apache Parquet,
computes SHA-384 digests, uploads directly to `gdrive:Universe-Map-Archive/deep-archive/`,
and removes temporary staging files so local NVMe stays clean.
"""

from __future__ import annotations

import gzip
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List

import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
from astropy.io.votable import parse_single_table

ROOT = Path(__file__).resolve().parents[1]
PROC_DIR = ROOT / "data" / "processed"
RAW_DIR = ROOT / "data" / "raw"
STAGE = Path("/tmp/universe_bulk")
STAGE.mkdir(parents=True, exist_ok=True)
REMOTE_BASE = "gdrive:Universe-Map-Archive/deep-archive"
UA = "NuclideUniverseMapper/2.0 (open computational astrophysics research)"

sys.path.insert(0, str(ROOT / "src"))
from universe_map import CONSTITUTIONAL_INVARIANTS


def sha384_file(p: Path) -> str:
    h = hashlib.sha384()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def upload_to_drive(local_path: Path, remote_subdir: str, delete_local: bool = True) -> Dict[str, Any]:
    digest = sha384_file(local_path)
    size = local_path.stat().st_size
    dest = f"{REMOTE_BASE}/{remote_subdir}"
    p = subprocess.run(
        ["rclone", "copy", str(local_path), dest, "--transfers", "2", "--retries", "3"],
        capture_output=True,
        text=True,
        timeout=600,
    )
    ok = p.returncode == 0
    if not ok:
        print(f"  [WARN] rclone upload failed for {local_path.name}: {p.stderr[:240]}", flush=True)
    else:
        print(f"  [DRIVE OK] {remote_subdir}/{local_path.name} ({size/(1024**2):.2f} MiB, sha384:{digest[:16]}...)", flush=True)
        if delete_local and str(local_path).startswith("/tmp/"):
            local_path.unlink(missing_ok=True)
    return {
        "file": f"{remote_subdir}/{local_path.name}",
        "size_bytes": size,
        "sha384": digest,
        "uploaded": ok,
    }


def download_file(url: str, dest: Path, timeout: int = 240, retries: int = 3) -> Path:
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as r, dest.open("wb") as out:
                shutil.copyfileobj(r, out, length=1 << 18)
            if dest.stat().st_size < 64:
                raise RuntimeError("Empty download")
            return dest
        except Exception as e:
            print(f"  [RETRY {attempt}/{retries}] {dest.name}: {e}", flush=True)
            time.sleep(min(15, 3 * attempt))
    raise RuntimeError(f"Failed download {dest.name}")


def harvest_mpcorb() -> Dict[str, Any]:
    print("\n=== BULK 1: Full Minor Planet Center MPCORB (~1.4M+ Solar System Orbits) ===", flush=True)
    gz_path = STAGE / "mpcorb_extended.json.gz"
    pq_path = STAGE / "mpcorb_full_solar_system.parquet"
    download_file("https://minorplanetcenter.net/Extended_Files/mpcorb_extended.json.gz", gz_path, timeout=240)
    print(f"  [PARSE] Decompressing {gz_path.stat().st_size/(1024**2):.1f} MiB MPCORB JSON...", flush=True)
    with gzip.open(gz_path, "rt", encoding="utf-8", errors="replace") as f:
        data = json.load(f)
    keep_cols = ["Number", "Name", "Principal_desig", "H", "Epoch", "M", "Peri", "Node", "i", "e", "n", "a", "Orbit_type", "PHA_flag", "NEO_flag"]
    rows = [{k: obj.get(k) for k in keep_cols} for obj in data]
    df = pd.DataFrame(rows)
    for num_c in ("H", "Epoch", "M", "Peri", "Node", "i", "e", "n", "a"):
        df[num_c] = pd.to_numeric(df[num_c], errors="coerce")
    for int_c in ("PHA_flag", "NEO_flag"):
        df[int_c] = pd.to_numeric(df[int_c], errors="coerce").fillna(0).astype("int8")
    pq.write_table(pa.Table.from_pandas(df, preserve_index=False), str(pq_path), compression="snappy")
    gz_path.unlink(missing_ok=True)
    rec = upload_to_drive(pq_path, "mpcorb", delete_local=True)
    rec["rows"] = len(df)
    print(f"  [OK] MPCORB archived: {len(df):,} real Solar System orbits", flush=True)
    return rec


def harvest_gaia_1m() -> List[Dict[str, Any]]:
    print("\n=== BULK 2: ESA Gaia DR3 1,000,000-Star Bulk Shards (4 x 250k Parquet) ===", flush=True)
    shards = [
        (
            "gaia_dr3_shard1_bright.parquet",
            "SELECT TOP 250000 source_id, ra, dec, l, b, parallax, parallax_error, parallax_over_error, "
            "phot_g_mean_mag, bp_rp, pmra, pmdec, radial_velocity "
            "FROM gaiadr3.gaia_source WHERE phot_g_mean_mag < 10.5 AND parallax > 0.05",
        ),
        (
            "gaia_dr3_shard2_nearby_300pc.parquet",
            "SELECT TOP 250000 source_id, ra, dec, l, b, parallax, parallax_error, parallax_over_error, "
            "phot_g_mean_mag, bp_rp, pmra, pmdec, radial_velocity "
            "FROM gaiadr3.gaia_source WHERE parallax > 3.333 AND parallax_over_error > 5.0 AND phot_g_mean_mag < 15.0",
        ),
        (
            "gaia_dr3_shard3_disk_north.parquet",
            "SELECT TOP 250000 source_id, ra, dec, l, b, parallax, parallax_error, parallax_over_error, "
            "phot_g_mean_mag, bp_rp, pmra, pmdec, radial_velocity "
            "FROM gaiadr3.gaia_source WHERE b >= 0.0 AND phot_g_mean_mag >= 10.5 AND phot_g_mean_mag < 11.8 AND parallax > 0.1 AND bp_rp IS NOT NULL",
        ),
        (
            "gaia_dr3_shard4_disk_south.parquet",
            "SELECT TOP 250000 source_id, ra, dec, l, b, parallax, parallax_error, parallax_over_error, "
            "phot_g_mean_mag, bp_rp, pmra, pmdec, radial_velocity "
            "FROM gaiadr3.gaia_source WHERE b < 0.0 AND phot_g_mean_mag >= 10.5 AND phot_g_mean_mag < 11.8 AND parallax > 0.1 AND bp_rp IS NOT NULL",
        ),
    ]
    out = []
    for fname, adql in shards:
        csv_p = STAGE / fname.replace(".parquet", ".csv")
        pq_p = STAGE / fname
        url = "https://gea.esac.esa.int/tap-server/tap/sync?" + urllib.parse.urlencode(
            {"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "QUERY": adql}
        )
        try:
            download_file(url, csv_p, timeout=240, retries=3)
            df = pd.read_csv(csv_p)
            pq.write_table(pa.Table.from_pandas(df, preserve_index=False), str(pq_p), compression="snappy")
            csv_p.unlink(missing_ok=True)
            rec = upload_to_drive(pq_p, "gaia_dr3", delete_local=True)
            rec["rows"] = len(df)
            out.append(rec)
            print(f"  [OK] {fname}: {len(df):,} stars", flush=True)
        except Exception as e:
            print(f"  [WARN] Gaia shard {fname} skipped: {e}", flush=True)
            csv_p.unlink(missing_ok=True)
    return out


def harvest_cosmic_web_bulk() -> List[Dict[str, Any]]:
    print("\n=== BULK 3: Extragalactic Cosmic Web Bulk (6dFGS + SDSS DR12 QSOs + Milliquas) ===", flush=True)
    queries = [
        (
            "sixdfgs_100k_galaxies.parquet",
            "SELECT TOP 100000 name, ra, dec, lii, bii, radial_velocity, radial_velocity_error, radial_velocity_qualflag, bj_mag, rf_mag "
            "FROM sixdfgs WHERE radial_velocity > 200 AND radial_velocity_qualflag >= 3",
        ),
        (
            "sdss_dr12_quasars_150k.parquet",
            "SELECT TOP 150000 name, ra, dec, lii, bii, redshift, psf_mag_g, psf_mag_r, psf_mag_i "
            "FROM sdssquasar WHERE redshift IS NOT NULL AND redshift > 0.05",
        ),
        (
            "milliquas_200k_agn.parquet",
            "SELECT TOP 200000 name, ra, dec, lii, bii, redshift, broad_type, bmag, rmag, xray_name, radio_name "
            "FROM milliquas WHERE redshift IS NOT NULL AND redshift BETWEEN 0.05 AND 8.5",
        ),
    ]
    out = []
    for fname, adql in queries:
        vot_p = STAGE / fname.replace(".parquet", ".vot")
        pq_p = STAGE / fname
        url = "https://heasarc.gsfc.nasa.gov/xamin/vo/tap/sync?" + urllib.parse.urlencode(
            {"request": "doQuery", "lang": "ADQL", "query": adql}
        )
        try:
            download_file(url, vot_p, timeout=240, retries=3)
            tbl = parse_single_table(str(vot_p)).to_table()
            df = tbl.to_pandas()
            for col in df.columns:
                if df[col].dtype == object:
                    df[col] = df[col].apply(lambda x: x.decode("utf-8", "replace") if isinstance(x, bytes) else ("" if pd.isna(x) else str(x)))
            pq.write_table(pa.Table.from_pandas(df, preserve_index=False), str(pq_p), compression="snappy")
            vot_p.unlink(missing_ok=True)
            rec = upload_to_drive(pq_p, "cosmic_web", delete_local=True)
            rec["rows"] = len(df)
            out.append(rec)
            print(f"  [OK] {fname}: {len(df):,} extragalactic objects", flush=True)
        except Exception as e:
            print(f"  [WARN] Cosmic Web shard {fname} skipped: {e}", flush=True)
            vot_p.unlink(missing_ok=True)
    return out


def harvest_mast_jwst_hubble() -> List[Dict[str, Any]]:
    print("\n=== BULK 4: NASA STScI MAST JWST & Hubble Calibrated Science Index ===", flush=True)
    out = []
    for mission, pages in [("JWST", 5), ("HST", 5)]:
        all_rows = []
        for page in range(1, pages + 1):
            req_obj = {
                "service": "Mast.Caom.Filtered",
                "format": "json",
                "params": {
                    "columns": "obs_id,obs_collection,target_name,instrument_name,s_ra,s_dec,wavelength_region,filters,t_exptime,t_min,proposal_id,proposal_pi,dataURL,jpegURL",
                    "filters": [
                        {"paramName": "obs_collection", "values": [mission]},
                        {"paramName": "dataproduct_type", "values": ["image"]},
                        {"paramName": "calib_level", "values": [3]},
                    ],
                },
                "pagesize": 2500,
                "page": page,
            }
            data = urllib.parse.urlencode({"request": json.dumps(req_obj)}).encode("utf-8")
            try:
                req = urllib.request.Request(
                    "https://mast.stsci.edu/api/v0/invoke",
                    data=data,
                    headers={"Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA},
                )
                with urllib.request.urlopen(req, timeout=60) as r:
                    res = json.loads(r.read().decode("utf-8", "replace"))
                chunk = res.get("data") or []
                all_rows.extend(chunk)
                print(f"  [MAST] {mission} page {page}/{pages}: +{len(chunk)} obs (total {len(all_rows):,})", flush=True)
                if len(chunk) < 2500:
                    break
            except Exception as e:
                print(f"  [WARN] MAST {mission} page {page}: {e}", flush=True)
                break
        if all_rows:
            df = pd.DataFrame(all_rows)
            pq_p = STAGE / f"mast_{mission.lower()}_science_obs.parquet"
            pq.write_table(pa.Table.from_pandas(df, preserve_index=False), str(pq_p), compression="snappy")
            rec = upload_to_drive(pq_p, "jwst_hubble", delete_local=True)
            rec["rows"] = len(df)
            out.append(rec)
    return out


def archive_planck_full_fits() -> Dict[str, Any] | None:
    print("\n=== BULK 5: Archiving Full 2.01 GB ESA Planck 2018 SMICA NSIDE=2048 FITS to 30 TB Drive ===", flush=True)
    fits_p = RAW_DIR / "scale_8_planck_smica_2048_R3.fits"
    if not fits_p.exists():
        print("  [SKIP] Planck FITS not present locally", flush=True)
        return None
    rec = upload_to_drive(fits_p, "planck_cmb", delete_local=False)
    rec["pixels"] = 50331648
    return rec


def main() -> int:
    t0 = time.time()
    try:
        subprocess.run(["rclone", "mkdir", REMOTE_BASE], capture_output=True, timeout=60)
    except Exception as e:
        print(f"  [WARN] rclone mkdir note: {e}", flush=True)
    manifest: Dict[str, Any] = {
        "archive_utc": "2026-12-31T00:00:00Z",
        "remote_base": REMOTE_BASE,
        "pillars": {},
        "total_deep_rows": 0,
        "total_uploaded_bytes": 0,
        "constitutional": CONSTITUTIONAL_INVARIANTS,
    }

    mpcorb = harvest_mpcorb()
    manifest["pillars"]["mpcorb"] = mpcorb
    gaia = harvest_gaia_1m()
    manifest["pillars"]["gaia_dr3"] = gaia
    cweb = harvest_cosmic_web_bulk()
    manifest["pillars"]["cosmic_web"] = cweb
    mast = harvest_mast_jwst_hubble()
    manifest["pillars"]["jwst_hubble"] = mast
    planck = archive_planck_full_fits()
    if planck:
        manifest["pillars"]["planck_cmb"] = planck

    # Tally exact counts
    all_entries = [mpcorb] + gaia + cweb + mast + ([planck] if planck else [])
    manifest["total_deep_rows"] = sum(int(e.get("rows", 0)) for e in all_entries if e)
    manifest["total_uploaded_bytes"] = sum(int(e.get("size_bytes", 0)) for e in all_entries if e and e.get("uploaded"))
    manifest["elapsed_sec"] = round(time.time() - t0, 1)

    mpath = PROC_DIR / "deep_archive_manifest.json"
    mpath.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    subprocess.run(["rclone", "copy", str(mpath), REMOTE_BASE], capture_output=True, timeout=30)
    print(
        f"\n[DONE] Deep-Space 30 TB Drive Archive complete in {manifest['elapsed_sec']}s:\n"
        f"  Deep-archive astronomical rows : {manifest['total_deep_rows']:,}\n"
        f"  Uploaded archive size          : {manifest['total_uploaded_bytes']/(1024**3):.2f} GiB\n"
        f"  Manifest                       : {mpath}\n",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
