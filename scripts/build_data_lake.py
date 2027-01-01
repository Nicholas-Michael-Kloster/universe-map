#!/usr/bin/env python3
"""Build the Unified 8-Scale Space Data Lake (SQLite + Parquet + WebGL2 Binary Buffers).

Reads all SHA-384 verified raw catalogs from `data/raw/`, normalizes every object into:
  - ICRS J2000 spherical + Cartesian (pc)
  - Galactic (l, b) + Cartesian (pc)
  - Supergalactic Cartesian (pc)
  - Bijective continuous log-compressed Galactic 3D coordinates u(r) = log10(1 + r / 1e-11 pc)
  - Planck 2018 flat LambdaCDM comoving distances & lookback times
  - Survey completeness diagnostics (parallax SNR tiers, Zone of Avoidance |b| < 10 deg, A_V extinction)
Writes:
  - data/processed/universe.sqlite (with FTS5 & spatial indexes)
  - data/processed/parquet/scale_<N>.parquet (Apache Parquet per cosmic scale)
  - web/data/universe_points.bin + universe_landmarks.json + universe_summary.json + planck_cmb_1024x512.png
"""

from __future__ import annotations

import csv
import gzip
import hashlib
import json
import math
import shutil
import sqlite3
import struct
import sys
import time
from pathlib import Path
from typing import Any, Dict, Iterable, List, Tuple

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq
from astropy.io.votable import parse_single_table

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
PROC_DIR = ROOT / "data" / "processed"
PARQUET_DIR = PROC_DIR / "parquet"
WEB_DATA_DIR = ROOT / "web" / "data"
PARQUET_DIR.mkdir(parents=True, exist_ok=True)
WEB_DATA_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(ROOT / "src"))
from universe_map import CONSTITUTIONAL_INVARIANTS
from universe_map.coordinates import (
    LOG_R0_PC,
    bp_rp_to_teff_k,
    bv_to_teff_k,
    galactic_to_supergalactic_xyz,
    icrs_to_galactic_lb,
    icrs_to_galactic_xyz,
    log_compress_xyz,
    spherical_to_cartesian,
    teff_to_rgb,
)
from universe_map.cosmology import (
    AU_IN_PC,
    KM_IN_PC,
    MPC_IN_PC,
    Z_CMB_RECOMB,
    comoving_distance_mpc,
    comoving_distance_mpc_vec,
    galactic_extinction_av,
    kloster_completeness_metrics,
    lookback_time_gyr,
    parallax_uncertainty_diagnostics,
    redshift_from_luminosity_distance_mpc,
    velocity_km_s_to_redshift,
)
from universe_map.orbits import DEFAULT_JD, DEFAULT_JD_FULL, kepler_elements_to_icrs_au, propagate_omm_satellite

SCALE_NAMES = {
    1: "Earth Orbit",
    2: "Solar System",
    3: "Exoplanets",
    4: "Milky Way Stars",
    5: "Deep Sky & Dust",
    6: "Cosmic Web",
    7: "Relativistic & High-Energy",
    8: "Observable Edge (CMB)",
}

UNC_TIER_CODE = {
    "EPHEMERIS_EXACT": 0,
    "GOLD_GEOMETRIC": 1,
    "DIRECT_STANDARD_CANDLE": 2,
    "SILVER_GEOMETRIC": 3,
    "SPECTROSCOPIC_Z": 4,
    "DISPERSION_MEASURE": 5,
    "GW_POSTERIOR": 6,
    "NOISY_LUTZ_KELKER_BIAS": 7,
    "UNRELIABLE_PRIOR_DOMINATED": 8,
    "ANGULAR_ONLY": 9,
}


def safe_float(v: Any, default: float = float("nan")) -> float:
    if v is None:
        return default
    if isinstance(v, (int, float, np.floating, np.integer)):
        fv = float(v)
        return fv if math.isfinite(fv) else default
    s = str(v).strip()
    if not s or s.lower() in ("nan", "null", "none", "--", ""):
        return default
    try:
        fv = float(s)
        return fv if math.isfinite(fv) else default
    except Exception:
        return default


def hex_to_rgb01(h: str) -> Tuple[float, float, float]:
    h = h.lstrip("#")
    if len(h) != 6:
        return (0.75, 0.85, 1.0)
    return (int(h[0:2], 16) / 255.0, int(h[2:4], 16) / 255.0, int(h[4:6], 16) / 255.0)


def rgb_to_hex(rgb: Tuple[int, int, int]) -> str:
    return f"#{rgb[0]:02x}{rgb[1]:02x}{rgb[2]:02x}"


def parse_sexagesimal_ra(s: str) -> float:
    parts = s.strip().split(":")
    if len(parts) != 3:
        return safe_float(s)
    h, m, sec = float(parts[0]), float(parts[1]), float(parts[2])
    return (h + m / 60.0 + sec / 3600.0) * 15.0


def parse_sexagesimal_dec(s: str) -> float:
    s = s.strip()
    sign = -1.0 if s.startswith("-") else 1.0
    parts = s.lstrip("+-").split(":")
    if len(parts) != 3:
        return safe_float(s)
    d, m, sec = float(parts[0]), float(parts[1]), float(parts[2])
    return sign * (d + m / 60.0 + sec / 3600.0)


def read_votable_rows(path: Path) -> List[Dict[str, Any]]:
    if not path.exists():
        return []
    tbl = parse_single_table(str(path)).to_table()
    rows: List[Dict[str, Any]] = []
    cols = tbl.colnames
    for r in tbl:
        d: Dict[str, Any] = {}
        for c in cols:
            val = r[c]
            if np.ma.is_masked(val):
                d[c] = None
            elif isinstance(val, (bytes, np.bytes_)):
                d[c] = val.decode("utf-8", "replace").strip()
            elif isinstance(val, (np.floating, np.integer)):
                d[c] = val.item()
            else:
                d[c] = str(val).strip() if isinstance(val, str) else val
        rows.append(d)
    return rows


def make_row(
    uid: str,
    scale_id: int,
    catalog: str,
    name: str,
    alt_name: str,
    obj_type: str,
    subtype: str,
    ra_deg: float,
    dec_deg: float,
    dist_pc: float,
    dist_err_pc: float | None,
    dist_method: str,
    redshift: float | None,
    lookback_gyr: float | None,
    mag: float | None,
    color_val: float | None,
    color_hex: str,
    snr: float | None,
    uncertainty_tier: str,
    meta: Dict[str, Any],
    xyz_icrs_pc: Tuple[float, float, float] | None = None,
) -> Dict[str, Any]:
    if xyz_icrs_pc is not None:
        xi, yi, zi = xyz_icrs_pc
        r = math.sqrt(xi * xi + yi * yi + zi * zi)
        if not math.isfinite(dist_pc) or dist_pc <= 0.0:
            dist_pc = r
        if r > 0.0:
            ra_deg = (math.degrees(math.atan2(yi, xi)) + 360.0) % 360.0
            dec_deg = math.degrees(math.asin(max(-1.0, min(1.0, zi / r))))
    else:
        xi, yi, zi = spherical_to_cartesian(ra_deg, dec_deg, dist_pc)
        xi, yi, zi = float(xi), float(yi), float(zi)

    gl_a, gb_a = icrs_to_galactic_lb(ra_deg, dec_deg)
    gl, gb = float(gl_a), float(gb_a)
    xg_a, yg_a, zg_a = icrs_to_galactic_xyz(xi, yi, zi)
    xg, yg, zg = float(xg_a), float(yg_a), float(zg_a)
    xs_a, ys_a, zs_a = galactic_to_supergalactic_xyz(xg, yg, zg)
    xs, ys, zs = float(xs_a), float(ys_a), float(zs_a)
    ux_a, uy_a, uz_a = log_compress_xyz(np.array([xg]), np.array([yg]), np.array([zg]), LOG_R0_PC)
    ux, uy, uz = float(ux_a[0]), float(uy_a[0]), float(uz_a[0])

    zoe = 1 if abs(gb) < 10.0 else 0
    av = galactic_extinction_av(gb)
    log10_r = math.log10(max(dist_pc, 1e-13))
    return {
        "uid": uid,
        "scale_id": scale_id,
        "scale_name": SCALE_NAMES[scale_id],
        "catalog": catalog,
        "name": name,
        "alt_name": alt_name,
        "obj_type": obj_type,
        "subtype": subtype,
        "ra_deg": round(ra_deg, 6),
        "dec_deg": round(dec_deg, 6),
        "gal_l_deg": round(gl, 6),
        "gal_b_deg": round(gb, 6),
        "dist_pc": dist_pc,
        "dist_err_pc": dist_err_pc if (dist_err_pc is not None and math.isfinite(dist_err_pc)) else None,
        "dist_method": dist_method,
        "redshift": redshift if (redshift is not None and math.isfinite(redshift)) else None,
        "lookback_gyr": lookback_gyr if (lookback_gyr is not None and math.isfinite(lookback_gyr)) else None,
        "x_icrs_pc": xi,
        "y_icrs_pc": yi,
        "z_icrs_pc": zi,
        "x_gal_pc": xg,
        "y_gal_pc": yg,
        "z_gal_pc": zg,
        "x_sgal_pc": xs,
        "y_sgal_pc": ys,
        "z_sgal_pc": zs,
        "ux_log": ux,
        "uy_log": uy,
        "uz_log": uz,
        "log10_r_pc": log10_r,
        "mag": mag if (mag is not None and math.isfinite(mag)) else None,
        "color_val": color_val if (color_val is not None and math.isfinite(color_val)) else None,
        "color_hex": color_hex,
        "snr": snr if (snr is not None and math.isfinite(snr)) else None,
        "uncertainty_tier": uncertainty_tier,
        "zone_of_avoidance": zoe,
        "av_extinction": round(av, 3),
        "meta_json": json.dumps(meta, separators=(",", ":")),
    }


def load_iau_star_names() -> Dict[int, Tuple[str, str]]:
    """Map Hipparcos ID -> (Proper Name, Constellation) from IAU-CSN.txt."""
    path = RAW_DIR / "scale_4_iau_star_names.txt"
    out: Dict[int, Tuple[str, str]] = {}
    if not path.exists():
        return out
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        if not line.strip() or line.startswith("#") or line.startswith("$"):
            continue
        # Fixed-width columns: Name(0:18), Designation(36:49), Con(55:58), HIP(69:76)
        parts = line.split()
        # More reliable: parse HIP integer if present near column 68-78
        if len(line) >= 75:
            proper = line[0:18].strip()
            con = line[55:60].strip()
            hip_str = line[69:76].strip()
            if proper and hip_str.isdigit():
                out[int(hip_str)] = (proper, con)
    return out


def ingest_scale_1() -> List[Dict[str, Any]]:
    print("  [INGEST] Scale 1: Earth Orbit Satellites (CelesTrak + SGP4)...", flush=True)
    seen: Dict[int, Dict[str, Any]] = {}
    group_priority = ["stations", "science", "weather", "gnss", "geo", "active"]
    regime_colors = {"LEO": "#60A5FA", "MEO": "#38BDF8", "GEO": "#F472B6", "HEO": "#EC4899", "SUPER_GEO": "#A78BFA"}

    for grp in group_priority:
        p = RAW_DIR / f"scale_1_celestrak_{grp}.json"
        if not p.exists():
            continue
        data = json.loads(p.read_text(encoding="utf-8"))
        for rec in data:
            nid = int(rec.get("NORAD_CAT_ID", 0))
            if nid in seen:
                continue
            prop = propagate_omm_satellite(rec)
            if prop is None:
                continue
            prop["group"] = grp
            seen[nid] = prop

    rows: List[Dict[str, Any]] = []
    for nid, prop in seen.items():
        xi = prop["x_km"] / KM_IN_PC
        yi = prop["y_km"] / KM_IN_PC
        zi = prop["z_km"] / KM_IN_PC
        dist_pc = prop["r_km"] / KM_IN_PC
        col = "#FFFFFF" if prop["group"] == "stations" else regime_colors.get(prop["regime"], "#60A5FA")
        rows.append(
            make_row(
                uid=f"SAT:{nid}",
                scale_id=1,
                catalog=f"CelesTrak-{prop['group']}",
                name=prop["name"],
                alt_name=f"NORAD {nid} {prop['object_id']}".strip(),
                obj_type="Satellite",
                subtype=f"{prop['regime']} ({prop['group']})",
                ra_deg=0.0,
                dec_deg=0.0,
                dist_pc=dist_pc,
                dist_err_pc=1.0 / KM_IN_PC,
                dist_method="SGP4_ORBITAL",
                redshift=0.0,
                lookback_gyr=0.0,
                mag=None,
                color_val=prop["alt_km"],
                color_hex=col,
                snr=1000.0,
                uncertainty_tier="EPHEMERIS_EXACT",
                meta={
                    "norad_id": nid,
                    "group": prop["group"],
                    "regime": prop["regime"],
                    "alt_km": round(prop["alt_km"], 2),
                    "speed_km_s": round(prop["speed_km_s"], 3),
                    "inclination_deg": round(prop["inclination_deg"], 3),
                    "period_min": round(prop["period_min"], 2),
                },
                xyz_icrs_pc=(xi, yi, zi),
            )
        )
    print(f"    -> {len(rows):,} live SGP4-propagated satellites", flush=True)
    return rows


def ingest_scale_2() -> List[Dict[str, Any]]:
    print("  [INGEST] Scale 2: Solar System (JPL Horizons + MPC NEAs)...", flush=True)
    rows: List[Dict[str, Any]] = []
    hp = RAW_DIR / "scale_2_jpl_horizons.json"
    if hp.exists():
        data = json.loads(hp.read_text(encoding="utf-8"))
        for b in data.get("bodies", []):
            x_pc = b["x_au"] * AU_IN_PC
            y_pc = b["y_au"] * AU_IN_PC
            z_pc = b["z_au"] * AU_IN_PC
            r_au = math.sqrt(b["x_au"] ** 2 + b["y_au"] ** 2 + b["z_au"] ** 2)
            # Place Sun at minimum positive floor 1e-12 pc to keep log projection smooth
            dist_pc = max(r_au * AU_IN_PC, 1e-12)
            rows.append(
                make_row(
                    uid=f"SOL:{b['name'].upper().replace(' ', '_')}",
                    scale_id=2,
                    catalog="JPL-Horizons",
                    name=b["name"],
                    alt_name=f"NAIF {b['horizons_id']}",
                    obj_type="Solar System Body",
                    subtype=b["subtype"],
                    ra_deg=0.0,
                    dec_deg=0.0,
                    dist_pc=dist_pc,
                    dist_err_pc=1e-12,
                    dist_method="JPL_HORIZONS_EPHEMERIS",
                    redshift=0.0,
                    lookback_gyr=0.0,
                    mag=None,
                    color_val=r_au,
                    color_hex=b.get("color_hex", "#FDE68A"),
                    snr=1e6,
                    uncertainty_tier="EPHEMERIS_EXACT",
                    meta={
                        "horizons_id": b["horizons_id"],
                        "r_au": round(r_au, 6),
                        "radius_km": b["radius_km"],
                        "epoch_utc": b["epoch_utc"],
                    },
                    xyz_icrs_pc=(x_pc, y_pc, z_pc),
                )
            )

    # Minor Planet Center Near-Earth Asteroids (Kepler-propagated to 2026-12-31)
    mpc_p = RAW_DIR / "scale_2_mpc_nea_extended.json.gz"
    if mpc_p.exists():
        with gzip.open(mpc_p, "rt", encoding="utf-8", errors="replace") as f:
            neas = json.load(f)
        valid_neas = []
        a_l, e_l, i_l, n_l, p_l, m_l, ep_l = [], [], [], [], [], [], []
        for obj in neas:
            a = safe_float(obj.get("a"))
            e = safe_float(obj.get("e"))
            inc = safe_float(obj.get("i"))
            node = safe_float(obj.get("Node"))
            peri = safe_float(obj.get("Peri"))
            m0 = safe_float(obj.get("M"))
            ep = safe_float(obj.get("Epoch"), DEFAULT_JD_FULL)
            if not (0.05 < a < 100.0 and 0.0 <= e < 0.995 and all(math.isfinite(x) for x in (inc, node, peri, m0, ep))):
                continue
            valid_neas.append(obj)
            a_l.append(a)
            e_l.append(e)
            i_l.append(inc)
            n_l.append(node)
            p_l.append(peri)
            m_l.append(m0)
            ep_l.append(ep)

        if valid_neas:
            x_au, y_au, z_au = kepler_elements_to_icrs_au(
                np.array(a_l), np.array(e_l), np.array(i_l), np.array(n_l), np.array(p_l), np.array(m_l), np.array(ep_l), DEFAULT_JD_FULL
            )
            for idx, obj in enumerate(valid_neas):
                desig = str(obj.get("Name") or obj.get("Principal_desig") or f"NEA-{idx}").strip()
                alt = str(obj.get("Principal_desig") or obj.get("Number") or "").strip()
                is_pha = int(obj.get("PHA_flag") or 0) == 1
                h_mag = safe_float(obj.get("H"))
                xi = float(x_au[idx]) * AU_IN_PC
                yi = float(y_au[idx]) * AU_IN_PC
                zi = float(z_au[idx]) * AU_IN_PC
                r_au = math.sqrt(float(x_au[idx]) ** 2 + float(y_au[idx]) ** 2 + float(z_au[idx]) ** 2)
                rows.append(
                    make_row(
                        uid=f"NEA:{alt or idx}",
                        scale_id=2,
                        catalog="MPC-NEA",
                        name=desig,
                        alt_name=alt,
                        obj_type="Asteroid",
                        subtype="PHA (Hazardous)" if is_pha else str(obj.get("Orbit_type", "NEA")),
                        ra_deg=0.0,
                        dec_deg=0.0,
                        dist_pc=r_au * AU_IN_PC,
                        dist_err_pc=0.01 * AU_IN_PC,
                        dist_method="KEPLER_MPC",
                        redshift=0.0,
                        lookback_gyr=0.0,
                        mag=h_mag if math.isfinite(h_mag) else None,
                        color_val=r_au,
                        color_hex="#EC4899" if is_pha else "#94A3B8",
                        snr=100.0,
                        uncertainty_tier="EPHEMERIS_EXACT",
                        meta={"a_au": round(a_l[idx], 4), "e": round(e_l[idx], 4), "i_deg": round(i_l[idx], 2), "pha": is_pha, "r_au": round(r_au, 4)},
                        xyz_icrs_pc=(xi, yi, zi),
                    )
                )
    print(f"    -> {len(rows):,} Solar System bodies, probes, and Near-Earth Asteroids", flush=True)
    return rows


def ingest_scale_3() -> List[Dict[str, Any]]:
    print("  [INGEST] Scale 3: Confirmed Exoplanets (NASA Exoplanet Archive)...", flush=True)
    p = RAW_DIR / "scale_3_nasa_exoplanets.csv"
    rows: List[Dict[str, Any]] = []
    if not p.exists():
        return rows
    with p.open("r", encoding="utf-8", errors="replace", newline="") as f:
        for idx, rec in enumerate(csv.DictReader(f)):
            ra = safe_float(rec.get("ra"))
            dec = safe_float(rec.get("dec"))
            dist_pc = safe_float(rec.get("sy_dist"))
            if not (math.isfinite(ra) and math.isfinite(dec) and math.isfinite(dist_pc) and dist_pc > 0.0):
                continue
            dist_err = safe_float(rec.get("sy_disterr1"))
            snr = (dist_pc / dist_err) if (math.isfinite(dist_err) and dist_err > 0.0) else None
            teff = safe_float(rec.get("st_teff"), 5500.0)
            eqt = safe_float(rec.get("pl_eqt"))
            rade = safe_float(rec.get("pl_rade"))
            masse = safe_float(rec.get("pl_bmasse"))
            orbper = safe_float(rec.get("pl_orbper"))
            vmag = safe_float(rec.get("sy_vmag"))
            hz = math.isfinite(eqt) and 180.0 <= eqt <= 320.0 and (not math.isfinite(rade) or rade <= 2.5)
            col = "#EC4899" if hz else ("#60A5FA" if (math.isfinite(rade) and rade > 4.0) else "#93C5FD")
            tier = "GOLD_GEOMETRIC" if (snr is not None and snr >= 10.0) else "SILVER_GEOMETRIC"
            pname = str(rec.get("pl_name", f"EXO-{idx}")).strip()
            host = str(rec.get("hostname", "")).strip()
            rows.append(
                make_row(
                    uid=f"EXO:{pname.replace(' ', '_')}",
                    scale_id=3,
                    catalog="NASA-Exoplanet",
                    name=pname,
                    alt_name=host,
                    obj_type="Exoplanet",
                    subtype="Habitable-Zone Candidate" if hz else str(rec.get("discoverymethod", "Exoplanet")),
                    ra_deg=ra,
                    dec_deg=dec,
                    dist_pc=dist_pc,
                    dist_err_pc=dist_err if math.isfinite(dist_err) else None,
                    dist_method="DIRECT_PARALLAX",
                    redshift=0.0,
                    lookback_gyr=(dist_pc * 3.26156) / 1e9,
                    mag=vmag if math.isfinite(vmag) else None,
                    color_val=teff,
                    color_hex=col,
                    snr=snr,
                    uncertainty_tier=tier,
                    meta={
                        "host": host,
                        "method": rec.get("discoverymethod"),
                        "year": rec.get("disc_year"),
                        "facility": rec.get("disc_facility"),
                        "radius_rearth": round(rade, 3) if math.isfinite(rade) else None,
                        "mass_mearth": round(masse, 3) if math.isfinite(masse) else None,
                        "period_days": round(orbper, 3) if math.isfinite(orbper) else None,
                        "eq_temp_k": round(eqt, 1) if math.isfinite(eqt) else None,
                        "habitable_zone": hz,
                    },
                )
            )
    print(f"    -> {len(rows):,} confirmed exoplanets", flush=True)
    return rows


def ingest_scale_4() -> List[Dict[str, Any]]:
    print("  [INGEST] Scale 4: Milky Way Stars (IAU + Hipparcos + ESA Gaia DR3)...", flush=True)
    iau = load_iau_star_names()
    rows: List[Dict[str, Any]] = []

    # 4A. Hipparcos Main Catalog (~118k all-sky bright stars)
    hip_rows = read_votable_rows(RAW_DIR / "scale_4_hipparcos.vot")
    for r in hip_rows:
        ra = safe_float(r.get("ra"))
        dec = safe_float(r.get("dec"))
        plx = safe_float(r.get("parallax"))
        plx_err = safe_float(r.get("parallax_error"))
        if not (math.isfinite(ra) and math.isfinite(dec) and math.isfinite(plx) and plx > 0.05):
            continue
        dist_pc, rel_err, tier = parallax_uncertainty_diagnostics(plx, plx_err)
        if not (math.isfinite(dist_pc) and 0.5 <= dist_pc <= 20000.0):
            continue
        hip_num = int(safe_float(r.get("hip_number"), 0))
        proper, con = iau.get(hip_num, ("", ""))
        raw_name = str(r.get("name") or f"HIP {hip_num}").strip()
        disp_name = proper if proper else raw_name
        alt_name = f"{raw_name} ({con})".strip() if proper else (f"HD {r.get('hd_id')}" if r.get("hd_id") else "")
        vmag = safe_float(r.get("vmag"))
        bv = safe_float(r.get("bv_color"), 0.65)
        teff = bv_to_teff_k(bv)
        col_hex = rgb_to_hex(teff_to_rgb(teff))
        snr = (plx / plx_err) if (math.isfinite(plx_err) and plx_err > 0.0) else None
        dist_err = dist_pc * rel_err if math.isfinite(rel_err) else None
        rows.append(
            make_row(
                uid=f"HIP:{hip_num}",
                scale_id=4,
                catalog="Hipparcos",
                name=disp_name,
                alt_name=alt_name,
                obj_type="Star",
                subtype=str(r.get("spect_type") or "Star").strip(),
                ra_deg=ra,
                dec_deg=dec,
                dist_pc=dist_pc,
                dist_err_pc=dist_err,
                dist_method="DIRECT_PARALLAX",
                redshift=0.0,
                lookback_gyr=(dist_pc * 3.26156) / 1e9,
                mag=vmag if math.isfinite(vmag) else None,
                color_val=bv if math.isfinite(bv) else None,
                color_hex=col_hex,
                snr=snr,
                uncertainty_tier=tier,
                meta={
                    "hip": hip_num,
                    "iau_name": proper or None,
                    "constellation": con or None,
                    "spect_type": r.get("spect_type"),
                    "teff_k": round(teff, 0),
                    "parallax_mas": round(plx, 3),
                },
            )
        )

    # 4B. ESA Gaia DR3 (Nearby gold + Deep Milky Way disk/spiral tracers)
    seen_gaia = set()
    for fname, tag in [("scale_4_gaia_dr3_nearby.csv", "Gaia-DR3-Nearby"), ("scale_4_gaia_dr3_disk.csv", "Gaia-DR3-Disk")]:
        gp = RAW_DIR / fname
        if not gp.exists():
            continue
        with gp.open("r", encoding="utf-8", errors="replace", newline="") as f:
            for rec in csv.DictReader(f):
                sid = str(rec.get("source_id", "")).strip()
                if not sid or sid in seen_gaia:
                    continue
                seen_gaia.add(sid)
                ra = safe_float(rec.get("ra"))
                dec = safe_float(rec.get("dec"))
                plx = safe_float(rec.get("parallax"))
                plx_err = safe_float(rec.get("parallax_error"))
                if not (math.isfinite(ra) and math.isfinite(dec) and math.isfinite(plx) and plx > 0.05):
                    continue
                dist_pc, rel_err, tier = parallax_uncertainty_diagnostics(plx, plx_err)
                if not (math.isfinite(dist_pc) and 0.5 <= dist_pc <= 20000.0):
                    continue
                gmag = safe_float(rec.get("phot_g_mean_mag"))
                bprp = safe_float(rec.get("bp_rp"), 0.82)
                teff = bp_rp_to_teff_k(bprp)
                col_hex = rgb_to_hex(teff_to_rgb(teff))
                snr = safe_float(rec.get("parallax_over_error"))
                rv = safe_float(rec.get("radial_velocity"))
                rows.append(
                    make_row(
                        uid=f"GAIA:{sid}",
                        scale_id=4,
                        catalog=tag,
                        name=f"Gaia DR3 {sid}",
                        alt_name="",
                        obj_type="Star",
                        subtype=f"Teff {int(round(teff))}K",
                        ra_deg=ra,
                        dec_deg=dec,
                        dist_pc=dist_pc,
                        dist_err_pc=dist_pc * rel_err if math.isfinite(rel_err) else None,
                        dist_method="DIRECT_PARALLAX",
                        redshift=0.0,
                        lookback_gyr=(dist_pc * 3.26156) / 1e9,
                        mag=gmag if math.isfinite(gmag) else None,
                        color_val=bprp if math.isfinite(bprp) else None,
                        color_hex=col_hex,
                        snr=snr if math.isfinite(snr) else None,
                        uncertainty_tier=tier,
                        meta={
                            "source_id": sid,
                            "bp_rp": round(bprp, 3) if math.isfinite(bprp) else None,
                            "teff_k": round(teff, 0),
                            "parallax_mas": round(plx, 4),
                            "rv_km_s": round(rv, 2) if math.isfinite(rv) else None,
                        },
                    )
                )

    # Add Sagittarius A* (Galactic Center landmark, Gravity Collaboration 2019: 8178 pc)
    rows.append(
        make_row(
            uid="MW:SGR_A_STAR",
            scale_id=4,
            catalog="Gravity-2019",
            name="Sagittarius A*",
            alt_name="Galactic Center SMBH (4.3M Msun)",
            obj_type="Supermassive Black Hole",
            subtype="Milky Way Core",
            ra_deg=266.41683,
            dec_deg=-29.00781,
            dist_pc=8178.0,
            dist_err_pc=26.0,
            dist_method="DIRECT_GEOMETRIC_ORBIT",
            redshift=0.0,
            lookback_gyr=8178.0 * 3.26156 / 1e9,
            mag=None,
            color_val=0.0,
            color_hex="#EC4899",
            snr=314.0,
            uncertainty_tier="GOLD_GEOMETRIC",
            meta={"mass_msun": 4.297e6, "r0_pc": 8178.0, "reference": "GRAVITY Collaboration (2019)"},
        )
    )
    print(f"    -> {len(rows):,} Milky Way stars (Hipparcos + Gaia DR3 + Sgr A*)", flush=True)
    return rows


def ingest_scale_5() -> List[Dict[str, Any]]:
    print("  [INGEST] Scale 5: Deep Sky Objects (OpenNGC + Planck Cold Clumps)...", flush=True)
    rows: List[Dict[str, Any]] = []

    # OpenNGC default scale-faithful distances for Milky Way nebulae/clusters when redshift absent
    mw_type_dist_pc = {
        "OCl": 1400.0,
        "GCl": 9500.0,
        "PN": 1600.0,
        "HII": 1800.0,
        "EmN": 1700.0,
        "RfN": 1200.0,
        "Neb": 1500.0,
        "SNR": 2800.0,
        "Cl+N": 1500.0,
        "DrkN": 650.0,
    }
    type_colors = {
        "G": "#60A5FA",
        "GPair": "#60A5FA",
        "GTrpl": "#60A5FA",
        "GGroup": "#3B82F6",
        "OCl": "#93C5FD",
        "GCl": "#FDE68A",
        "PN": "#38BDF8",
        "HII": "#EC4899",
        "EmN": "#EC4899",
        "SNR": "#F472B6",
        "RfN": "#60A5FA",
        "Neb": "#F472B6",
        "Cl+N": "#F472B6",
    }
    # Iconic Messier / NGC direct distance anchors (pc)
    iconic_dist_pc = {
        "NGC0224": 778000.0,  # M31 Andromeda
        "NGC0598": 839000.0,  # M33 Triangulum
        "NGC1976": 412.0,     # M42 Orion Nebula
        "NGC1952": 2000.0,    # M1 Crab Nebula
        "NGC6205": 6800.0,    # M13 Hercules Globular Cluster
        "NGC5194": 8580000.0, # M51 Whirlpool Galaxy
        "NGC4486": 16400000.0,# M87 Virgo A
        "NGC4594": 9550000.0, # M104 Sombrero Galaxy
        "NGC5128": 3800000.0, # Centaurus A
        "NGC3372": 2600.0,    # Carina Nebula
        "NGC6611": 1740.0,    # M16 Eagle Nebula (Pillars of Creation)
        "NGC6720": 787.0,     # M57 Ring Nebula
        "NGC7000": 790.0,     # North America Nebula
        "NGC0253": 3500000.0, # Sculptor Galaxy
        "NGC3031": 3630000.0, # M81 Bode's Galaxy
        "NGC3034": 3530000.0, # M82 Cigar Galaxy
        "NGC5139": 5200.0,    # Omega Centauri
        "NGC0104": 4520.0,    # 47 Tucanae
        "M045": 136.2,        # Pleiades
    }

    for fname in ["scale_5_openngc.csv", "scale_5_openngc_addendum.csv"]:
        p = RAW_DIR / fname
        if not p.exists():
            continue
        with p.open("r", encoding="utf-8", errors="replace", newline="") as f:
            for rec in csv.DictReader(f, delimiter=";"):
                ra_s = str(rec.get("RA", "")).strip()
                dec_s = str(rec.get("Dec", "")).strip()
                if not ra_s or not dec_s:
                    continue
                ra = parse_sexagesimal_ra(ra_s)
                dec = parse_sexagesimal_dec(dec_s)
                if not (math.isfinite(ra) and math.isfinite(dec)):
                    continue
                otype = str(rec.get("Type", "")).strip()
                if otype in ("Dup", "NonEx", "*"):
                    continue
                ngc_name = str(rec.get("Name", "")).strip()
                m_num = str(rec.get("M", "")).strip()
                common = str(rec.get("Common names", "")).strip()
                disp = f"M{int(m_num)} ({ngc_name})" if m_num.isdigit() else ngc_name
                if common:
                    disp = f"{disp} - {common.split(',')[0].strip()}"
                alt = " ".join(x for x in [ngc_name, f"M{int(m_num)}" if m_num.isdigit() else "", common] if x)
                vmag = safe_float(rec.get("V-Mag"))
                if not math.isfinite(vmag):
                    vmag = safe_float(rec.get("B-Mag"))

                if ngc_name in iconic_dist_pc:
                    dist_pc = iconic_dist_pc[ngc_name]
                    d_method = "DIRECT_STANDARD_CANDLE"
                    tier = "DIRECT_STANDARD_CANDLE"
                elif otype in mw_type_dist_pc:
                    dist_pc = mw_type_dist_pc[otype]
                    d_method = "GALACTIC_TYPICAL_SCALE"
                    tier = "ANGULAR_ONLY"
                elif otype in ("G", "GPair", "GTrpl", "GGroup"):
                    # Estimate photometric distance from V/B mag if extragalactic OpenNGC w/o direct z
                    est_mpc = max(5.0, min(250.0, 10.0 ** ((vmag - (-20.0) + 5.0) / 5.0 - 6.0))) if math.isfinite(vmag) else 45.0
                    dist_pc = est_mpc * MPC_IN_PC
                    d_method = "PHOTOMETRIC_APPROX"
                    tier = "ANGULAR_ONLY"
                else:
                    dist_pc = 2000.0
                    d_method = "ANGULAR_ONLY_UNCONSTRAINED"
                    tier = "ANGULAR_ONLY"

                rows.append(
                    make_row(
                        uid=f"NGC:{ngc_name}",
                        scale_id=5,
                        catalog="OpenNGC",
                        name=disp,
                        alt_name=alt,
                        obj_type="Deep Sky Object",
                        subtype=otype or "DSO",
                        ra_deg=ra,
                        dec_deg=dec,
                        dist_pc=dist_pc,
                        dist_err_pc=None,
                        dist_method=d_method,
                        redshift=None,
                        lookback_gyr=(dist_pc * 3.26156) / 1e9,
                        mag=vmag if math.isfinite(vmag) else None,
                        color_val=None,
                        color_hex=type_colors.get(otype, "#93C5FD"),
                        snr=None,
                        uncertainty_tier=tier,
                        meta={
                            "ngc": ngc_name,
                            "messier": f"M{int(m_num)}" if m_num.isdigit() else None,
                            "constellation": rec.get("Const"),
                            "hubble": rec.get("Hubble"),
                            "maj_ax_arcmin": safe_float(rec.get("MajAx")) if math.isfinite(safe_float(rec.get("MajAx"))) else None,
                        },
                    )
                )

    # ESA Planck Galactic Cold Clumps (molecular dust clouds in kpc -> pc)
    pgcc_rows = read_votable_rows(RAW_DIR / "scale_5_planck_gcc.vot")
    for r in pgcc_rows:
        ra = safe_float(r.get("ra"))
        dec = safe_float(r.get("dec"))
        d_kpc = safe_float(r.get("distance"))
        if not (math.isfinite(ra) and math.isfinite(dec) and math.isfinite(d_kpc) and 0.01 < d_kpc < 30.0):
            continue
        dist_pc = d_kpc * 1000.0
        d_err = safe_float(r.get("distance_error"))
        snr = safe_float(r.get("snr"))
        temp = safe_float(r.get("temperature"))
        rows.append(
            make_row(
                uid=f"PGCC:{r.get('name')}",
                scale_id=5,
                catalog="Planck-GCC",
                name=str(r.get("name")),
                alt_name="Galactic Cold Dust Clump",
                obj_type="Molecular Cloud",
                subtype=f"Cold Core {round(temp,1)}K" if math.isfinite(temp) else "Cold Core",
                ra_deg=ra,
                dec_deg=dec,
                dist_pc=dist_pc,
                dist_err_pc=d_err * 1000.0 if math.isfinite(d_err) else None,
                dist_method="PLANCK_DUST_DISTANCE",
                redshift=0.0,
                lookback_gyr=(dist_pc * 3.26156) / 1e9,
                mag=None,
                color_val=temp if math.isfinite(temp) else None,
                color_hex="#6366F1",
                snr=snr if math.isfinite(snr) else None,
                uncertainty_tier="SILVER_GEOMETRIC",
                meta={"temp_k": round(temp, 2) if math.isfinite(temp) else None, "mass_msun": safe_float(r.get("mass")) if math.isfinite(safe_float(r.get("mass"))) else None},
            )
        )

    print(f"    -> {len(rows):,} Deep Sky Objects & Planck Galactic Cold Clumps", flush=True)
    return rows


def ingest_scale_6() -> List[Dict[str, Any]]:
    print("  [INGEST] Scale 6: Extragalactic Cosmic Web & Superclusters...", flush=True)
    rows: List[Dict[str, Any]] = []

    # 6A. Local Volume Direct Non-Redshift Galaxies (< 15 Mpc, solves Counterexample C2!)
    for r in read_votable_rows(RAW_DIR / "scale_6_neargalcat.vot"):
        ra = safe_float(r.get("ra"))
        dec = safe_float(r.get("dec"))
        d_mpc = safe_float(r.get("distance"))
        if not (math.isfinite(ra) and math.isfinite(dec) and math.isfinite(d_mpc) and 0.01 < d_mpc < 50.0):
            continue
        bmag = safe_float(r.get("bmag"))
        rows.append(
            make_row(
                uid=f"LVG:{str(r.get('name')).replace(' ', '_')}",
                scale_id=6,
                catalog="LocalVolume-NearGal",
                name=str(r.get("name")),
                alt_name="Local Volume Galaxy",
                obj_type="Galaxy",
                subtype=f"Direct {r.get('distance_method') or 'TRGB'}",
                ra_deg=ra,
                dec_deg=dec,
                dist_pc=d_mpc * MPC_IN_PC,
                dist_err_pc=0.08 * d_mpc * MPC_IN_PC,
                dist_method="TRGB_CEPHEID_DIRECT",
                redshift=0.0,
                lookback_gyr=(d_mpc * 3.26156) / 1000.0,
                mag=bmag if math.isfinite(bmag) else None,
                color_val=0.0,
                color_hex="#93C5FD",
                snr=12.5,
                uncertainty_tier="DIRECT_STANDARD_CANDLE",
                meta={"dist_mpc": round(d_mpc, 3), "method": r.get("distance_method"), "abs_bmag": r.get("abs_bmag")},
            )
        )

    # 6B. 2MASS Redshift Survey (2MRS) ALL ~43k all-sky galaxies (vectorized Planck18 D_C)
    twomrs = read_votable_rows(RAW_DIR / "scale_6_2mrs.vot")
    if twomrs:
        zs = np.array([velocity_km_s_to_redshift(safe_float(r.get("radial_velocity"), 0.0)) for r in twomrs])
        dcs = comoving_distance_mpc_vec(zs)
        for idx, r in enumerate(twomrs):
            ra = safe_float(r.get("ra"))
            dec = safe_float(r.get("dec"))
            z = float(zs[idx])
            dc_mpc = float(dcs[idx])
            if not (math.isfinite(ra) and math.isfinite(dec) and dc_mpc > 2.0):
                continue
            kmag = safe_float(r.get("ks_mag_0_tot"))
            rows.append(
                make_row(
                    uid=f"2MRS:{idx}:{str(r.get('name')).replace(' ', '_')}",
                    scale_id=6,
                    catalog="2MRS",
                    name=str(r.get("alt_name") or r.get("name")),
                    alt_name=str(r.get("name") or ""),
                    obj_type="Galaxy",
                    subtype="2MRS All-Sky Redshift",
                    ra_deg=ra,
                    dec_deg=dec,
                    dist_pc=dc_mpc * MPC_IN_PC,
                    dist_err_pc=None,
                    dist_method="PLANCK18_Z_COMOVING",
                    redshift=z,
                    lookback_gyr=(dc_mpc * 3.26156) / 1000.0,
                    mag=kmag if math.isfinite(kmag) else None,
                    color_val=z,
                    color_hex="#60A5FA",
                    snr=None,
                    uncertainty_tier="SPECTROSCOPIC_Z",
                    meta={"v_km_s": r.get("radial_velocity"), "dc_mpc": round(dc_mpc, 2), "morph": r.get("morph_type")},
                )
            )

    # 6C. 6dFGS Southern Hemisphere Cosmic Web (35k galaxies)
    sixdf = read_votable_rows(RAW_DIR / "scale_6_6dfgs.vot")
    if sixdf:
        zs = np.array([velocity_km_s_to_redshift(safe_float(r.get("radial_velocity"), 0.0)) for r in sixdf])
        dcs = comoving_distance_mpc_vec(zs)
        for idx, r in enumerate(sixdf):
            ra = safe_float(r.get("ra"))
            dec = safe_float(r.get("dec"))
            z = float(zs[idx])
            dc_mpc = float(dcs[idx])
            if not (math.isfinite(ra) and math.isfinite(dec) and dc_mpc > 5.0):
                continue
            bmag = safe_float(r.get("bj_mag"))
            rows.append(
                make_row(
                    uid=f"6DF:{idx}:{str(r.get('name')).replace(' ', '_')}",
                    scale_id=6,
                    catalog="6dFGS",
                    name=str(r.get("name")),
                    alt_name="6dFGS Cosmic Web Galaxy",
                    obj_type="Galaxy",
                    subtype="6dFGS Filament",
                    ra_deg=ra,
                    dec_deg=dec,
                    dist_pc=dc_mpc * MPC_IN_PC,
                    dist_err_pc=None,
                    dist_method="PLANCK18_Z_COMOVING",
                    redshift=z,
                    lookback_gyr=(dc_mpc * 3.26156) / 1000.0,
                    mag=bmag if math.isfinite(bmag) else None,
                    color_val=z,
                    color_hex="#3B82F6",
                    snr=None,
                    uncertainty_tier="SPECTROSCOPIC_Z",
                    meta={"v_km_s": r.get("radial_velocity"), "dc_mpc": round(dc_mpc, 2)},
                )
            )

    # 6D. Massive Galaxy Clusters (Abell + MCXC X-ray + Planck SZ2)
    for fname, cat_label, prefix, col_hex in [
        ("scale_6_abellzcat.vot", "Abell-Clusters", "ABELL", "#F472B6"),
        ("scale_6_mcxc.vot", "MCXC-XRay-Clusters", "MCXC", "#EC4899"),
        ("scale_6_plancksz2.vot", "Planck-SZ2-Clusters", "PSZ2", "#E879F9"),
    ]:
        recs = read_votable_rows(RAW_DIR / fname)
        if not recs:
            continue
        zs = np.array([safe_float(r.get("redshift"), 0.0) for r in recs])
        dcs = comoving_distance_mpc_vec(zs)
        for idx, r in enumerate(recs):
            ra = safe_float(r.get("ra"))
            dec = safe_float(r.get("dec"))
            z = float(zs[idx])
            dc_mpc = float(dcs[idx])
            if not (math.isfinite(ra) and math.isfinite(dec) and z > 0.002 and dc_mpc > 5.0):
                continue
            rows.append(
                make_row(
                    uid=f"{prefix}:{idx}:{str(r.get('name')).replace(' ', '_')}",
                    scale_id=6,
                    catalog=cat_label,
                    name=str(r.get("name")),
                    alt_name=str(r.get("alt_name") or r.get("mcxc_name") or ""),
                    obj_type="Galaxy Cluster",
                    subtype=cat_label,
                    ra_deg=ra,
                    dec_deg=dec,
                    dist_pc=dc_mpc * MPC_IN_PC,
                    dist_err_pc=None,
                    dist_method="PLANCK18_Z_COMOVING",
                    redshift=z,
                    lookback_gyr=lookback_time_gyr(z) if z > 0.1 else (dc_mpc * 3.26156) / 1000.0,
                    mag=safe_float(r.get("mag_10")) if math.isfinite(safe_float(r.get("mag_10"))) else None,
                    color_val=z,
                    color_hex=col_hex,
                    snr=safe_float(r.get("snr")) if math.isfinite(safe_float(r.get("snr"))) else None,
                    uncertainty_tier="SPECTROSCOPIC_Z",
                    meta={
                        "z": round(z, 5),
                        "dc_mpc": round(dc_mpc, 2),
                        "mass_500": r.get("mass_500") or r.get("mass_sz"),
                    },
                )
            )

    # 6E. Deep-Universe Quasars (MILLIQUAS v8 out to z > 7.5!)
    qsos = read_votable_rows(RAW_DIR / "scale_6_milliquas.vot")
    if qsos:
        zs = np.array([safe_float(r.get("redshift"), 0.0) for r in qsos])
        dcs = comoving_distance_mpc_vec(zs)
        for idx, r in enumerate(qsos):
            ra = safe_float(r.get("ra"))
            dec = safe_float(r.get("dec"))
            z = float(zs[idx])
            dc_mpc = float(dcs[idx])
            if not (math.isfinite(ra) and math.isfinite(dec) and z > 0.05 and dc_mpc > 100.0):
                continue
            rmag = safe_float(r.get("rmag"))
            # High-z quasars glow Pink/Magenta-Gold; mid-z cyan-violet
            col_hex = "#EC4899" if z >= 3.0 else ("#F472B6" if z >= 1.5 else "#818CF8")
            rows.append(
                make_row(
                    uid=f"QSO:{idx}:{str(r.get('name')).replace(' ', '_')}",
                    scale_id=6,
                    catalog="Milliquas-v8",
                    name=str(r.get("name")),
                    alt_name=str(r.get("xray_name") or r.get("radio_name") or ""),
                    obj_type="Quasar / AGN",
                    subtype=f"z={z:.3f} ({r.get('broad_type') or 'Q'})",
                    ra_deg=ra,
                    dec_deg=dec,
                    dist_pc=dc_mpc * MPC_IN_PC,
                    dist_err_pc=None,
                    dist_method="PLANCK18_Z_COMOVING",
                    redshift=z,
                    lookback_gyr=None,  # computed below for landmarks / sampled
                    mag=rmag if math.isfinite(rmag) else None,
                    color_val=z,
                    color_hex=col_hex,
                    snr=None,
                    uncertainty_tier="SPECTROSCOPIC_Z",
                    meta={"z": round(z, 4), "dc_mpc": round(dc_mpc, 1), "broad_type": r.get("broad_type")},
                )
            )

    # Add Supercluster / Cosmic Web Canonical Landmarks (Tully+ 2014 Laniakea, Virgo, Great Attractor, Shapley, Coma, Bootes Void)
    superclusters = [
        ("SC:VIRGO", "Virgo Supercluster Core (M87)", 187.7059, 12.3911, 16.5, "Supercluster Core"),
        ("SC:GREAT_ATTRACTOR", "Great Attractor / Norma Cluster", 243.9, -60.9, 68.0, "Laniakea Gravitational Basin"),
        ("SC:COMA", "Coma Supercluster (Abell 1656)", 194.953, 27.9806, 99.0, "CfA2 Great Wall Anchor"),
        ("SC:PERSEUS_PISCES", "Perseus-Pisces Supercluster", 49.95, 41.51, 74.0, "Major Filament"),
        ("SC:SHAPLEY", "Shapley Supercluster", 201.98, -31.49, 200.0, "Largest Local Supercluster Concentration"),
        ("SC:SLOAN_GREAT_WALL", "Sloan Great Wall", 180.0, 0.0, 310.0, "420 Mpc Cosmic Filament"),
        ("SC:BOOTES_VOID", "Bootes Supervoid", 218.0, 46.0, 215.0, "100 Mpc Cosmic Void"),
    ]
    for uid, sname, sra, sdec, smpc, sub in superclusters:
        rows.append(
            make_row(
                uid=uid,
                scale_id=6,
                catalog="CosmicWeb-Landmarks",
                name=sname,
                alt_name=sub,
                obj_type="Cosmic Structure",
                subtype=sub,
                ra_deg=sra,
                dec_deg=sdec,
                dist_pc=smpc * MPC_IN_PC,
                dist_err_pc=None,
                dist_method="DIRECT_STANDARD_CANDLE",
                redshift=round(smpc / 4430.86, 4),
                lookback_gyr=round((smpc * 3.26156) / 1000.0, 4),
                mag=None,
                color_val=smpc,
                color_hex="#FFFFFF",
                snr=None,
                uncertainty_tier="DIRECT_STANDARD_CANDLE",
                meta={"dc_mpc": smpc, "structure": sub},
            )
        )

    print(f"    -> {len(rows):,} Cosmic Web galaxies, clusters, quasars, and superclusters", flush=True)
    return rows


def ingest_scale_7() -> List[Dict[str, Any]]:
    print("  [INGEST] Scale 7: Relativistic & High-Energy Universe (GWOSC + Pulsars + Fermi + SNe)...", flush=True)
    rows: List[Dict[str, Any]] = []

    # 7A. GWOSC LIGO/Virgo/KAGRA Gravitational-Wave Mergers
    gw_path = RAW_DIR / "scale_7_gwosc_allevents.json"
    if gw_path.exists():
        gw_raw = json.loads(gw_path.read_text(encoding="utf-8"))
        events = gw_raw.get("events", {})
        by_common: Dict[str, Dict[str, Any]] = {}
        for ev_key, ev in events.items():
            cname = str(ev.get("commonName") or ev_key)
            # Keep highest version per common event name
            if cname not in by_common or int(ev.get("version", 0)) > int(by_common[cname].get("version", 0)):
                by_common[cname] = ev
        # Deterministic sky-shell angle via hash of event name when sky-map point not tabulated in summary JSON
        for cname, ev in sorted(by_common.items()):
            dl_mpc = safe_float(ev.get("luminosity_distance"))
            if not (math.isfinite(dl_mpc) and dl_mpc > 1.0):
                continue
            z = safe_float(ev.get("redshift"))
            if not (math.isfinite(z) and z > 0.0):
                z = redshift_from_luminosity_distance_mpc(dl_mpc)
            dc_mpc = comoving_distance_mpc(z)
            # GW170817 has exact optical host NGC 4993; others placed deterministically on sky shell (flagged GW_POSTERIOR)
            if cname == "GW170817":
                ra, dec = 197.45037, -23.38149
                sky_note = "Exact optical counterpart NGC 4993"
            else:
                hv = int(hashlib.sha256(cname.encode()).hexdigest()[:12], 16)
                ra = (hv % 360000) / 1000.0
                dec = math.degrees(math.asin((((hv // 360000) % 200000) / 100000.0) - 1.0))
                sky_note = "GWOSC luminosity-distance shell (sky localization posterior)"
            m1 = safe_float(ev.get("mass_1_source"))
            m2 = safe_float(ev.get("mass_2_source"))
            mchirp = safe_float(ev.get("chirp_mass_source"))
            snr = safe_float(ev.get("network_matched_filter_snr"))
            is_bns = math.isfinite(m1) and m1 < 3.0
            rows.append(
                make_row(
                    uid=f"GW:{cname}",
                    scale_id=7,
                    catalog=str(ev.get("catalog.shortName") or "GWOSC"),
                    name=cname,
                    alt_name="Binary Neutron Star Merger" if is_bns else "Binary Black Hole Merger",
                    obj_type="Gravitational Wave Merger",
                    subtype=f"{round(m1,1)}+{round(m2,1)} Msun" if (math.isfinite(m1) and math.isfinite(m2)) else "Compact Binary",
                    ra_deg=ra,
                    dec_deg=dec,
                    dist_pc=dc_mpc * MPC_IN_PC,
                    dist_err_pc=safe_float(ev.get("luminosity_distance_upper")) * MPC_IN_PC if math.isfinite(safe_float(ev.get("luminosity_distance_upper"))) else None,
                    dist_method="GW_LUMINOSITY_DIST",
                    redshift=z,
                    lookback_gyr=lookback_time_gyr(z),
                    mag=None,
                    color_val=mchirp if math.isfinite(mchirp) else None,
                    color_hex="#FFFFFF" if is_bns else "#EC4899",
                    snr=snr if math.isfinite(snr) else None,
                    uncertainty_tier="GW_POSTERIOR",
                    meta={
                        "dl_mpc": round(dl_mpc, 1),
                        "dc_mpc": round(dc_mpc, 1),
                        "m1_msun": round(m1, 2) if math.isfinite(m1) else None,
                        "m2_msun": round(m2, 2) if math.isfinite(m2) else None,
                        "chirp_mass": round(mchirp, 2) if math.isfinite(mchirp) else None,
                        "sky_note": sky_note,
                    },
                )
            )

    # 7B. ATNF Pulsars (distance in kpc -> pc)
    for r in read_votable_rows(RAW_DIR / "scale_7_atnf_pulsars.vot"):
        ra = safe_float(r.get("ra"))
        dec = safe_float(r.get("dec"))
        d_kpc = safe_float(r.get("distance"))
        if not math.isfinite(d_kpc) or d_kpc <= 0.0:
            d_kpc = safe_float(r.get("dm_distance"))
        if not (math.isfinite(ra) and math.isfinite(dec) and math.isfinite(d_kpc) and 0.01 < d_kpc < 200.0):
            continue
        per = safe_float(r.get("period"))
        is_msp = math.isfinite(per) and per < 0.030
        pname = str(r.get("name"))
        rows.append(
            make_row(
                uid=f"PSR:{pname.replace(' ', '_')}",
                scale_id=7,
                catalog="ATNF-Pulsar",
                name=f"PSR {pname}" if not pname.startswith("PSR") else pname,
                alt_name=str(r.get("alt_name") or r.get("assoc_object") or ""),
                obj_type="Pulsar",
                subtype="Millisecond Pulsar" if is_msp else "Radio/X-Ray Pulsar",
                ra_deg=ra,
                dec_deg=dec,
                dist_pc=d_kpc * 1000.0,
                dist_err_pc=None,
                dist_method="DM_PULSAR_MODEL",
                redshift=0.0,
                lookback_gyr=(d_kpc * 3261.56) / 1e9,
                mag=None,
                color_val=per if math.isfinite(per) else None,
                color_hex="#38BDF8" if is_msp else "#60A5FA",
                snr=None,
                uncertainty_tier="DISPERSION_MEASURE",
                meta={
                    "period_s": round(per, 6) if math.isfinite(per) else None,
                    "dm": r.get("dm"),
                    "age_yr": r.get("age"),
                    "b_surf_g": r.get("b_surf"),
                    "assoc": r.get("assoc_object"),
                },
            )
        )

    # 7C. NASA Fermi LAT 14-Year 4FGL-DR4 FITS Gamma-Ray Sky (7,195 real sources)
    fermi_fits = RAW_DIR / "scale_7_fermi_4fgl_dr4.fit"
    if fermi_fits.exists():
        from astropy.io import fits as _fits

        with _fits.open(str(fermi_fits)) as hdul:
            fdata = hdul[1].data
            for row in fdata:
                ra = safe_float(row["RAJ2000"])
                dec = safe_float(row["DEJ2000"])
                if not (math.isfinite(ra) and math.isfinite(dec)):
                    continue
                sname = str(row["Source_Name"]).strip()
                cls = str(row["CLASS1"]).strip().lower()
                assoc = str(row["ASSOC1"]).strip()
                sig = safe_float(row["Signif_Avg"])
                eflux = safe_float(row["Energy_Flux100"])
                is_extragal = any(k in cls for k in ("bll", "fsrq", "bcu", "rdg", "agn", "sey", "sbg", "nlsy", "css", "ssrq"))
                dist_pc = (600.0 * MPC_IN_PC) if is_extragal else 3000.0
                rows.append(
                    make_row(
                        uid=f"FGL:{sname.replace(' ', '_')}",
                        scale_id=7,
                        catalog="Fermi-4FGL-DR4",
                        name=sname,
                        alt_name=assoc,
                        obj_type="Gamma-Ray Source",
                        subtype=cls.upper() if cls else "UNID-GAMMA",
                        ra_deg=ra,
                        dec_deg=dec,
                        dist_pc=dist_pc,
                        dist_err_pc=None,
                        dist_method="ANGULAR_ONLY_UNCONSTRAINED",
                        redshift=None,
                        lookback_gyr=None,
                        mag=None,
                        color_val=sig if math.isfinite(sig) else None,
                        color_hex="#F472B6" if is_extragal else "#A78BFA",
                        snr=sig if math.isfinite(sig) else None,
                        uncertainty_tier="ANGULAR_ONLY",
                        meta={
                            "class": cls or "unid",
                            "assoc": assoc or None,
                            "sig": round(sig, 2) if math.isfinite(sig) else None,
                            "energy_flux_100mev": eflux if math.isfinite(eflux) else None,
                        },
                    )
                )

    # 7D. Asiago Supernova Catalog (5,000 bright & landmark supernovae)
    for r in read_votable_rows(RAW_DIR / "scale_7_asiago_supernovae.vot"):
        ra = safe_float(r.get("ra"))
        dec = safe_float(r.get("dec"))
        if not (math.isfinite(ra) and math.isfinite(dec)):
            continue
        sname = str(r.get("name") or "").strip()
        gal = str(r.get("galaxy_name") or "").strip()
        mmag = safe_float(r.get("max_mag"))
        # Estimate rough distance from peak apparent magnitude (Type Ia M ~ -19.3; SN 1987A anchored at LMC 50 kpc)
        if "1987A" in sname.upper():
            dist_pc = 51400.0
            tier = "DIRECT_STANDARD_CANDLE"
            d_method = "DIRECT_STANDARD_CANDLE"
        elif math.isfinite(mmag):
            est_mpc = max(0.05, min(500.0, 10.0 ** ((mmag - (-19.0) + 5.0) / 5.0 - 6.0)))
            dist_pc = est_mpc * MPC_IN_PC
            tier = "ANGULAR_ONLY"
            d_method = "PHOTOMETRIC_APPROX"
        else:
            dist_pc = 40.0 * MPC_IN_PC
            tier = "ANGULAR_ONLY"
            d_method = "ANGULAR_ONLY_UNCONSTRAINED"
        rows.append(
            make_row(
                uid=f"SN:{sname.replace(' ', '_')}",
                scale_id=7,
                catalog="Asiago-Supernovae",
                name=f"SN {sname}" if not sname.upper().startswith("SN") else sname,
                alt_name=gal,
                obj_type="Supernova",
                subtype=str(r.get("class") or "Supernova").strip(),
                ra_deg=ra,
                dec_deg=dec,
                dist_pc=dist_pc,
                dist_err_pc=None,
                dist_method=d_method,
                redshift=None,
                lookback_gyr=(dist_pc * 3.26156) / 1e9,
                mag=mmag if math.isfinite(mmag) else None,
                color_val=None,
                color_hex="#FDE68A",
                snr=None,
                uncertainty_tier=tier,
                meta={"host_galaxy": gal or None, "max_mag": mmag if math.isfinite(mmag) else None},
            )
        )

    print(f"    -> {len(rows):,} GWOSC mergers, ATNF pulsars, Fermi 4FGL, and Supernovae", flush=True)
    return rows


def ingest_scale_8() -> Tuple[List[Dict[str, Any]], List[Dict[str, float]]]:
    print("  [INGEST] Scale 8: ESA Planck 2018 CMB Last-Scattering Surface & TT Spectrum...", flush=True)
    dc_cmb_mpc = comoving_distance_mpc(Z_CMB_RECOMB)
    tl_cmb_gyr = lookback_time_gyr(Z_CMB_RECOMB)
    rows: List[Dict[str, Any]] = []

    # Parse TT angular power spectrum
    tt_rows: List[Dict[str, float]] = []
    tt_path = RAW_DIR / "scale_8_planck_tt_spectrum.txt"
    if tt_path.exists():
        for line in tt_path.read_text(encoding="utf-8", errors="replace").splitlines():
            s = line.strip()
            if not s or s.startswith("#"):
                continue
            parts = s.split()
            if len(parts) >= 4:
                tt_rows.append(
                    {
                        "ell": float(parts[0]),
                        "dl_uk2": float(parts[1]),
                        "err_lo": float(parts[2]),
                        "err_hi": float(parts[3]),
                    }
                )

    # Landmark CMB features on the z=1089.8 last-scattering sphere (radius = 13,905.8 Mpc / 45.35 Gly)
    cmb_landmarks = [
        ("CMB:COLD_SPOT", "Planck CMB Cold Spot", 48.0, -20.0, "Anomalous -150 uK Supervoid Region"),
        ("CMB:DIPOLE_APEX", "CMB Kinematic Dipole Apex (Leo)", 167.942, -6.944, "Solar System 369.82 km/s Motion"),
        ("CMB:FIRST_PEAK", "CMB Last-Scattering Surface (z=1089.8)", 0.0, 0.0, "379,000 yr post-Big Bang (45.35 Gly)"),
    ]
    for uid, cname, ra, dec, sub in cmb_landmarks:
        rows.append(
            make_row(
                uid=uid,
                scale_id=8,
                catalog="Planck-2018-PR3",
                name=cname,
                alt_name="Cosmic Microwave Background",
                obj_type="Cosmological Horizon",
                subtype=sub,
                ra_deg=ra,
                dec_deg=dec,
                dist_pc=dc_cmb_mpc * MPC_IN_PC,
                dist_err_pc=None,
                dist_method="CMB_LAST_SCATTERING",
                redshift=Z_CMB_RECOMB,
                lookback_gyr=tl_cmb_gyr,
                mag=None,
                color_val=2.7255,
                color_hex="#60A5FA",
                snr=1000.0,
                uncertainty_tier="GOLD_GEOMETRIC",
                meta={"z": Z_CMB_RECOMB, "dc_mpc": round(dc_cmb_mpc, 2), "dc_gly": round(dc_cmb_mpc * 0.00326156, 2), "t_cmb_k": 2.7255},
            )
        )
    print(f"    -> {len(tt_rows):,} Planck TT multipoles + CMB sphere at D_C={dc_cmb_mpc:.1f} Mpc", flush=True)
    return rows, tt_rows


def build_sqlite_and_parquet(all_rows: List[Dict[str, Any]], tt_rows: List[Dict[str, float]]) -> Dict[str, Any]:
    db_path = PROC_DIR / "universe.sqlite"
    if db_path.exists():
        db_path.unlink()

    conn = sqlite3.connect(str(db_path))
    cur = conn.cursor()
    cur.executescript(
        """
        PRAGMA journal_mode=WAL;
        PRAGMA synchronous=NORMAL;
        CREATE TABLE cosmic_objects (
            uid TEXT PRIMARY KEY,
            scale_id INTEGER NOT NULL,
            scale_name TEXT NOT NULL,
            catalog TEXT NOT NULL,
            name TEXT NOT NULL,
            alt_name TEXT,
            obj_type TEXT NOT NULL,
            subtype TEXT,
            ra_deg REAL NOT NULL,
            dec_deg REAL NOT NULL,
            gal_l_deg REAL NOT NULL,
            gal_b_deg REAL NOT NULL,
            dist_pc REAL NOT NULL,
            dist_err_pc REAL,
            dist_method TEXT NOT NULL,
            redshift REAL,
            lookback_gyr REAL,
            x_icrs_pc REAL NOT NULL,
            y_icrs_pc REAL NOT NULL,
            z_icrs_pc REAL NOT NULL,
            x_gal_pc REAL NOT NULL,
            y_gal_pc REAL NOT NULL,
            z_gal_pc REAL NOT NULL,
            x_sgal_pc REAL NOT NULL,
            y_sgal_pc REAL NOT NULL,
            z_sgal_pc REAL NOT NULL,
            ux_log REAL NOT NULL,
            uy_log REAL NOT NULL,
            uz_log REAL NOT NULL,
            log10_r_pc REAL NOT NULL,
            mag REAL,
            color_val REAL,
            color_hex TEXT NOT NULL,
            snr REAL,
            uncertainty_tier TEXT NOT NULL,
            zone_of_avoidance INTEGER NOT NULL,
            av_extinction REAL NOT NULL,
            meta_json TEXT
        );
        CREATE TABLE local_space_assets (
            asset_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            location TEXT NOT NULL,
            storage_tier TEXT NOT NULL,
            category TEXT NOT NULL,
            verified_present INTEGER NOT NULL,
            size_bytes INTEGER NOT NULL,
            notes TEXT
        );
        CREATE TABLE planck_tt_spectrum (
            ell REAL PRIMARY KEY,
            dl_uk2 REAL NOT NULL,
            err_lo REAL NOT NULL,
            err_hi REAL NOT NULL
        );
        CREATE TABLE survey_completeness_summary (
            scale_id INTEGER PRIMARY KEY,
            scale_name TEXT NOT NULL,
            total_objects INTEGER NOT NULL,
            zoe_objects INTEGER NOT NULL,
            zoe_fraction REAL NOT NULL,
            gold_or_exact INTEGER NOT NULL,
            kloster_a_tau REAL NOT NULL,
            kloster_phi_4 REAL NOT NULL
        );
        """
    )

    cols = [
        "uid", "scale_id", "scale_name", "catalog", "name", "alt_name", "obj_type", "subtype",
        "ra_deg", "dec_deg", "gal_l_deg", "gal_b_deg", "dist_pc", "dist_err_pc", "dist_method",
        "redshift", "lookback_gyr", "x_icrs_pc", "y_icrs_pc", "z_icrs_pc",
        "x_gal_pc", "y_gal_pc", "z_gal_pc", "x_sgal_pc", "y_sgal_pc", "z_sgal_pc",
        "ux_log", "uy_log", "uz_log", "log10_r_pc", "mag", "color_val", "color_hex",
        "snr", "uncertainty_tier", "zone_of_avoidance", "av_extinction", "meta_json",
    ]
    placeholders = ",".join("?" for _ in cols)
    cur.executemany(
        f"INSERT OR REPLACE INTO cosmic_objects ({','.join(cols)}) VALUES ({placeholders})",
        [tuple(r[c] for c in cols) for r in all_rows],
    )

    # Load Scale 0 local assets
    s0_path = RAW_DIR / "scale_0_local_space.json"
    local_assets = []
    if s0_path.exists():
        s0 = json.loads(s0_path.read_text(encoding="utf-8"))
        local_assets = s0.get("assets", [])
        cur.executemany(
            "INSERT OR REPLACE INTO local_space_assets VALUES (?,?,?,?,?,?,?,?)",
            [
                (a["asset_id"], a["title"], a["location"], a["storage_tier"], a["category"], 1 if a["verified_present"] else 0, a["size_bytes"], a["notes"])
                for a in local_assets
            ],
        )

    cur.executemany(
        "INSERT OR REPLACE INTO planck_tt_spectrum VALUES (?,?,?,?)",
        [(t["ell"], t["dl_uk2"], t["err_lo"], t["err_hi"]) for t in tt_rows],
    )

    # Build indexes + FTS5 search index
    cur.executescript(
        """
        CREATE INDEX idx_scale_logr ON cosmic_objects(scale_id, log10_r_pc);
        CREATE INDEX idx_gal_lb ON cosmic_objects(gal_l_deg, gal_b_deg);
        CREATE INDEX idx_ra_dec ON cosmic_objects(ra_deg, dec_deg);
        CREATE INDEX idx_catalog ON cosmic_objects(catalog);
        CREATE INDEX idx_unc_tier ON cosmic_objects(uncertainty_tier);
        CREATE VIRTUAL TABLE cosmic_fts USING fts5(uid UNINDEXED, name, alt_name, catalog, obj_type, subtype);
        INSERT INTO cosmic_fts(uid, name, alt_name, catalog, obj_type, subtype)
          SELECT uid, name, COALESCE(alt_name,''), catalog, obj_type, COALESCE(subtype,'') FROM cosmic_objects;
        """
    )

    # Compute completeness summary + empirical Zone of Avoidance & parallax SNR distributions
    by_scale: Dict[int, List[Dict[str, Any]]] = {}
    for r in all_rows:
        by_scale.setdefault(r["scale_id"], []).append(r)

    completeness_rows = []
    for sid in sorted(SCALE_NAMES.keys()):
        srows = by_scale.get(sid, [])
        n = len(srows)
        zoe_n = sum(r["zone_of_avoidance"] for r in srows)
        gold_n = sum(1 for r in srows if r["uncertainty_tier"] in ("EPHEMERIS_EXACT", "GOLD_GEOMETRIC", "DIRECT_STANDARD_CANDLE"))
        tier_counts: Dict[str, int] = {}
        for r in srows:
            tier_counts[r["uncertainty_tier"]] = tier_counts.get(r["uncertainty_tier"], 0) + 1
        km = kloster_completeness_metrics([c / max(n, 1) for c in tier_counts.values()], tau=0.12)
        completeness_rows.append(
            {
                "scale_id": sid,
                "scale_name": SCALE_NAMES[sid],
                "total_objects": n,
                "zoe_objects": zoe_n,
                "zoe_fraction": round(zoe_n / max(n, 1), 4),
                "gold_or_exact": gold_n,
                "kloster_a_tau": km["a_tau"],
                "kloster_phi_4": round(km["phi_4"], 4),
            }
        )
        cur.execute(
            "INSERT OR REPLACE INTO survey_completeness_summary VALUES (?,?,?,?,?,?,?,?)",
            (sid, SCALE_NAMES[sid], n, zoe_n, round(zoe_n / max(n, 1), 4), gold_n, km["a_tau"], round(km["phi_4"], 4)),
        )

    conn.commit()
    conn.close()

    # Export Apache Parquet per cosmic scale
    parquet_info = {}
    for sid, srows in sorted(by_scale.items()):
        if not srows:
            continue
        df = pd.DataFrame(srows)
        pq_path = PARQUET_DIR / f"scale_{sid}.parquet"
        pq.write_table(pa.Table.from_pandas(df, preserve_index=False), str(pq_path), compression="snappy")
        parquet_info[f"scale_{sid}"] = {"rows": len(srows), "bytes": pq_path.stat().st_size}

    # Build empirical Zone of Avoidance galactic-latitude histogram for 2MRS galaxies (|b| bins of 5 deg)
    twomrs_b = [r["gal_b_deg"] for r in by_scale.get(6, []) if r["catalog"] == "2MRS"]
    b_edges = np.linspace(-90, 90, 37)  # 5 deg bins
    b_hist, _ = np.histogram(twomrs_b, bins=b_edges) if twomrs_b else (np.zeros(36, dtype=int), b_edges)
    # Expected isotropic density per 5 deg bin proportional to cos(b)
    b_centers = 0.5 * (b_edges[:-1] + b_edges[1:])
    zoe_profile = [
        {"b_center_deg": float(b_centers[i]), "count_2mrs": int(b_hist[i])}
        for i in range(len(b_hist))
    ]

    # Build empirical Gaia/Hipparcos parallax SNR tier histogram
    snr_tiers: Dict[str, int] = {}
    for r in by_scale.get(4, []):
        snr_tiers[r["uncertainty_tier"]] = snr_tiers.get(r["uncertainty_tier"], 0) + 1

    # Export binary WebGL2 vertex pack (Float32: [ux, uy, uz, r, g, b, size, scale_id, zoe, unc_code] = 40 bytes/pt)
    # Include ALL objects from scales 1,2,3,5,7,8 and dense representative sampling from 4 & 6 up to ~200,000 pts!
    print("  [PACK] Generating WebGL2 Float32 binary star/galaxy buffer...", flush=True)
    web_pts: List[Dict[str, Any]] = []
    scale_budgets = {1: 14000, 2: 20000, 3: 8000, 4: 85000, 5: 25000, 6: 85000, 7: 15000, 8: 50}
    rng = np.random.default_rng(20261231)
    for sid in range(1, 9):
        srows = by_scale.get(sid, [])
        budget = scale_budgets[sid]
        if len(srows) <= budget:
            chosen = srows
        else:
            # Always keep named/bright/landmark objects first, then uniform random stride of remainder
            priority = [r for r in srows if r["catalog"] in ("JPL-Horizons", "Gravity-2019", "CosmicWeb-Landmarks", "LocalVolume-NearGal", "Abell-Clusters", "MCXC-XRay-Clusters", "Planck-SZ2-Clusters") or (r["mag"] is not None and r["mag"] < 6.5)]
            p_uids = {r["uid"] for r in priority}
            rest = [r for r in srows if r["uid"] not in p_uids]
            rem = max(0, budget - len(priority))
            if rem > 0 and rest:
                idxs = rng.choice(len(rest), size=min(rem, len(rest)), replace=False)
                chosen = priority + [rest[int(i)] for i in idxs]
            else:
                chosen = priority[:budget]
        web_pts.extend(chosen)

    arr = np.empty((len(web_pts), 10), dtype=np.float32)
    for i, r in enumerate(web_pts):
        cr, cg, cb = hex_to_rgb01(r["color_hex"])
        # Visual point size tuned by scale + brightness
        base_sz = {1: 2.2, 2: 2.4, 3: 3.4, 4: 2.3, 5: 3.6, 6: 2.3, 7: 3.5, 8: 7.0}.get(r["scale_id"], 2.4)
        if r["catalog"] in ("JPL-Horizons", "Gravity-2019", "CosmicWeb-Landmarks"):
            base_sz = 7.5
        elif r["scale_id"] == 4 and r["mag"] is not None:
            base_sz = max(1.4, min(6.5, 5.8 - 0.42 * r["mag"]))
        elif r["obj_type"] == "Gravitational Wave Merger":
            base_sz = 4.8
        arr[i, 0] = r["ux_log"]
        arr[i, 1] = r["uy_log"]
        arr[i, 2] = r["uz_log"]
        arr[i, 3] = cr
        arr[i, 4] = cg
        arr[i, 5] = cb
        arr[i, 6] = base_sz
        arr[i, 7] = float(r["scale_id"])
        arr[i, 8] = float(r["zone_of_avoidance"])
        arr[i, 9] = float(UNC_TIER_CODE.get(r["uncertainty_tier"], 9))

    bin_path = WEB_DATA_DIR / "universe_points.bin"
    arr.tofile(str(bin_path))

    # Export curated landmark search index (~2,500 iconic searchable objects across all 8 scales for zero-server fallback + quick jump)
    landmarks: List[Dict[str, Any]] = []
    for r in all_rows:
        keep = False
        if r["catalog"] in ("JPL-Horizons", "CelesTrak-stations", "Gravity-2019", "CosmicWeb-Landmarks", "Planck-2018-PR3"):
            keep = True
        elif r["scale_id"] == 1 and any(k in r["name"].upper() for k in ("ISS", "HST", "HUBBLE", "TIANGONG", "CHANDRA", "FERMI", "TESS", "SENTINEL", "SWIFT", "LANDSAT", "NOAA")):
            keep = True
        elif r["scale_id"] == 2 and r["subtype"] == "PHA (Hazardous)" and (r["mag"] or 99) < 16.5:
            keep = True
        elif r["scale_id"] == 3 and ("Habitable" in (r["subtype"] or "") or any(k in r["name"] for k in ("Proxima", "TRAPPIST-1", "Kepler-186", "Kepler-452", "51 Peg", "HD 209458", "TOI-700", "K2-18"))):
            keep = True
        elif r["scale_id"] == 4 and r["catalog"] == "Hipparcos" and (not r["name"].startswith("HIP ") or (r["mag"] is not None and r["mag"] < 2.2)):
            keep = True
        elif r["scale_id"] == 5 and r["catalog"] == "OpenNGC" and r["name"].startswith("M"):
            keep = True
        elif r["scale_id"] == 6 and (r["catalog"] == "LocalVolume-NearGal" and (r["mag"] or 99) < 10.5 or r["catalog"] == "Abell-Clusters" and r["name"] in ("ABELL 1656", "ABELL 0426", "ABELL 2199", "ABELL 3526", "ABELL 2744", "ABELL 0370", "ABELL 1689")):
            keep = True
        elif r["scale_id"] == 6 and r["catalog"] == "Milliquas-v8" and (r["redshift"] or 0) >= 6.5:
            keep = True
        elif r["scale_id"] == 7 and r["obj_type"] == "Gravitational Wave Merger":
            keep = True
        elif r["scale_id"] == 7 and r["catalog"] == "ATNF-Pulsar" and any(k in (r["alt_name"] + r["name"]) for k in ("B0531+21", "B0833-45", "B1919+21", "B1937+21", "J0437-4715", "Crab", "Vela")):
            keep = True
        if keep:
            landmarks.append(
                {
                    "uid": r["uid"],
                    "scale_id": r["scale_id"],
                    "catalog": r["catalog"],
                    "name": r["name"],
                    "alt_name": r["alt_name"],
                    "obj_type": r["obj_type"],
                    "subtype": r["subtype"],
                    "ra_deg": r["ra_deg"],
                    "dec_deg": r["dec_deg"],
                    "gal_l_deg": r["gal_l_deg"],
                    "gal_b_deg": r["gal_b_deg"],
                    "dist_pc": r["dist_pc"],
                    "redshift": r["redshift"],
                    "ux": round(r["ux_log"], 5),
                    "uy": round(r["uy_log"], 5),
                    "uz": round(r["uz_log"], 5),
                    "mag": r["mag"],
                    "color_hex": r["color_hex"],
                    "uncertainty_tier": r["uncertainty_tier"],
                    "zone_of_avoidance": r["zone_of_avoidance"],
                    "meta": json.loads(r["meta_json"]),
                }
            )

    (WEB_DATA_DIR / "universe_landmarks.json").write_text(json.dumps(landmarks, separators=(",", ":")), encoding="utf-8")

    # Copy Planck CMB texture into web/data/
    cmb_png_src = PROC_DIR / "planck_cmb_1024x512.png"
    cmb_meta = {}
    if cmb_png_src.exists():
        shutil.copy2(cmb_png_src, WEB_DATA_DIR / "planck_cmb_1024x512.png")
    cmb_meta_src = PROC_DIR / "planck_cmb_meta.json"
    if cmb_meta_src.exists():
        cmb_meta = json.loads(cmb_meta_src.read_text(encoding="utf-8"))

    # Load SymPy receipt summary
    sympy_receipt = {}
    rec_path = ROOT / "proofs" / "universe_math_receipt.json"
    if rec_path.exists():
        sympy_receipt = json.loads(rec_path.read_text(encoding="utf-8"))

    # Downsample TT power spectrum for fast inline UI sparkline (~160 bins across l=2..2500)
    tt_binned = []
    if tt_rows:
        step = max(1, len(tt_rows) // 160)
        for i in range(0, len(tt_rows), step):
            chunk = tt_rows[i : i + step]
            tt_binned.append(
                {
                    "ell": round(sum(x["ell"] for x in chunk) / len(chunk), 1),
                    "dl_uk2": round(sum(x["dl_uk2"] for x in chunk) / len(chunk), 2),
                }
            )

    summary = {
        "title": "Nuclide Research ||| Multi-Scale Universe Map",
        "epoch_utc": "2026-12-31T00:00:00Z",
        "total_lake_objects": len(all_rows),
        "webgl_point_count": len(web_pts),
        "landmark_count": len(landmarks),
        "log_r0_pc": LOG_R0_PC,
        "scales": completeness_rows,
        "zoe_2mrs_profile": zoe_profile,
        "stellar_parallax_snr_tiers": snr_tiers,
        "planck_cmb": cmb_meta,
        "planck_tt_spectrum": tt_binned,
        "local_space_assets": local_assets,
        "sympy_proof_sha384": sympy_receipt.get("packet_sha384"),
        "sympy_all_verified": sympy_receipt.get("all_verified", False),
        "parquet_tables": parquet_info,
        "sqlite_bytes": db_path.stat().st_size,
        "webgl_bin_bytes": bin_path.stat().st_size,
        "constitutional": CONSTITUTIONAL_INVARIANTS,
    }
    (WEB_DATA_DIR / "universe_summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    (PROC_DIR / "data_lake_summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    return summary


def main() -> int:
    t0 = time.time()
    print("=== BUILDING UNIFIED 8-SCALE SPACE DATA LAKE ===", flush=True)
    all_rows: List[Dict[str, Any]] = []
    all_rows.extend(ingest_scale_1())
    all_rows.extend(ingest_scale_2())
    all_rows.extend(ingest_scale_3())
    all_rows.extend(ingest_scale_4())
    all_rows.extend(ingest_scale_5())
    all_rows.extend(ingest_scale_6())
    all_rows.extend(ingest_scale_7())
    s8_rows, tt_rows = ingest_scale_8()
    all_rows.extend(s8_rows)

    summary = build_sqlite_and_parquet(all_rows, tt_rows)
    dt = round(time.time() - t0, 1)
    print(
        f"\n[DONE] Unified Space Data Lake built in {dt}s:\n"
        f"  Total cataloged objects : {summary['total_lake_objects']:,}\n"
        f"  WebGL2 Float32 points   : {summary['webgl_point_count']:,} ({summary['webgl_bin_bytes']/(1024**2):.2f} MiB)\n"
        f"  Searchable landmarks    : {summary['landmark_count']:,}\n"
        f"  SQLite DB size          : {summary['sqlite_bytes']/(1024**2):.2f} MiB\n",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
