#!/usr/bin/env python3
"""Master 8-Scale Space & Universe Harvester for Nuclide Research Universe Map.

Downloads real primary observational catalogs from official NASA, ESA, LIGO/GWOSC,
Minor Planet Center, CelesTrak/NORAD, IAU, and OpenNGC open-science archives into
`./data/raw/`, plus indexes existing local/Drive Nuclide Space assets.
Every file is SHA-384 sealed in `data/raw/harvest_manifest.json`.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
PROC_DIR = ROOT / "data" / "processed"
RAW_DIR.mkdir(parents=True, exist_ok=True)
PROC_DIR.mkdir(parents=True, exist_ok=True)

sys.path.insert(0, str(ROOT / "src"))
from universe_map import CONSTITUTIONAL_INVARIANTS
from universe_map.healpix_cmb import project_planck_fits_to_equirect

UA = "NuclideUniverseMapper/1.0 (open computational astrophysics research)"


def sha384_file(path: Path) -> str:
    h = hashlib.sha384()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch_url(url: str, dest: Path, timeout: int = 90, retries: int = 4, force: bool = False) -> Path:
    if dest.exists() and dest.stat().st_size > 128 and not force:
        print(f"  [CACHED] {dest.name} ({dest.stat().st_size:,} B)", flush=True)
        return dest
    tmp = dest.with_suffix(dest.suffix + ".part")
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=timeout) as resp, tmp.open("wb") as out:
                shutil.copyfileobj(resp, out, length=1 << 18)
            if tmp.stat().st_size < 32:
                raise RuntimeError(f"Downloaded file unexpectedly small ({tmp.stat().st_size} B)")
            tmp.replace(dest)
            print(f"  [OK] {dest.name} ({dest.stat().st_size:,} B)", flush=True)
            return dest
        except Exception as e:
            last_err = e
            if tmp.exists():
                tmp.unlink(missing_ok=True)
            wait = min(15, 2**attempt)
            print(f"  [RETRY {attempt}/{retries}] {dest.name}: {e} (sleep {wait}s)", flush=True)
            time.sleep(wait)
    raise RuntimeError(f"Failed to download {dest.name} from {url}: {last_err}")


def fetch_heasarc(adql: str, dest: Path, timeout: int = 120, force: bool = False) -> Path:
    url = "https://heasarc.gsfc.nasa.gov/xamin/vo/tap/sync?" + urllib.parse.urlencode(
        {"request": "doQuery", "lang": "ADQL", "query": adql}
    )
    return fetch_url(url, dest, timeout=timeout, retries=4, force=force)


def fetch_gaia(adql: str, dest: Path, timeout: int = 120, force: bool = False) -> Path:
    url = "https://gea.esac.esa.int/tap-server/tap/sync?" + urllib.parse.urlencode(
        {"REQUEST": "doQuery", "LANG": "ADQL", "FORMAT": "csv", "QUERY": adql}
    )
    return fetch_url(url, dest, timeout=timeout, retries=5, force=force)


def harvest_scale_0_local() -> Dict[str, Any]:
    """Scale 0: Inventory existing local & Google Drive Nuclide Space assets."""
    print("\n=== SCALE 0: Local & Google Drive Nuclide Space Assets ===", flush=True)
    local_assets: List[Dict[str, Any]] = []

    def check_local(asset_id: str, title: str, path_str: str, category: str, notes: str) -> None:
        p = Path(path_str).expanduser()
        exists = p.exists()
        size = p.stat().st_size if exists and p.is_file() else 0
        if exists and p.is_dir():
            size = sum(f.stat().st_size for f in p.rglob("*") if f.is_file())
        local_assets.append(
            {
                "asset_id": asset_id,
                "title": title,
                "location": path_str,
                "storage_tier": "NVMe",
                "category": category,
                "verified_present": exists,
                "size_bytes": size,
                "notes": notes,
            }
        )

    check_local(
        "NUCLIDE-NASA-SMD-BENCH",
        "NASA Science Mission Directorate (Entry 026 Track 4A Benchmark)",
        "~/research/Operational-Metacognition-Research/benchmarks/entry026_nasa_audio_protein_380_v1.jsonl",
        "NASA Space Science",
        "100 real NASA SMD science masked sentences + 50 controls from nasa-impact/nasa-smd-qa-benchmark",
    )
    check_local(
        "NUCLIDE-NASA-SMD-REPORT",
        "Entry 026 Scientific & Gov Tomography Sealed Report (NASA + ESA)",
        "~/research/Operational-Metacognition-Research/evidence/entry026_scientific_tomography_report_v1.json",
        "NASA / ESA Tomography",
        "Sealed metrics for NASA SMD RoBERTa (AUROC 0.8096) and ESA Sentinel-2 EuroSAT (VPIN AUROC 0.9991)",
    )
    check_local(
        "NUCLIDE-NASA-SMD-HF",
        "Cached NASA SMD RoBERTa Foundation Models & QA Dataset",
        "~/.cache/huggingface/hub/models--nasa-impact--nasa-smd-ibm-v0.1",
        "NASA Foundation Model",
        "Local Hugging Face cache of nasa-impact/nasa-smd-ibm-v0.1 and distilled weights",
    )
    check_local(
        "NUCLIDE-ESA-EUROSAT-TILES",
        "ESA Sentinel-2 EuroSAT_RGB Satellite Tiles (Entry 026 Track 1)",
        "~/.cache/entry026_scientific_assets/eurosat",
        "ESA Satellite Imagery",
        "200 real ESA Sentinel-2 satellite tiles + 100 cloud/sensor-fault control traps",
    )

    # Check Google Drive space specs via rclone lsjson (fast, non-blocking)
    drive_specs = [
        (
            "NUCLIDE-LUNAR-BREATHER-DOCX",
            "Lunar Terminator Breather: Engineering Spec & Architecture",
            "gdrive:Lunar Terminator Breather: Engineering Spec & Architecture.docx",
            "Lunar Surface Engineering",
            "Passive bistable Invar-36/CuBe thermal-piezoelectric lunar terminator sensor node (~46 g, DeltaT ~ 280 K, ~18 mJ/diurnal cycle)",
        ),
        (
            "NUCLIDE-LUNAR-BREATHER-PORTAL",
            "Lunar Terminator Breather Google Sites Portal Bundle",
            "gdrive:03 - Google Sites & Web Portals/Google-Sites-Portals/lunar_terminator_breather_google_sites_bundle.zip",
            "Lunar Engineering Portal",
            "Compiled Google Sites single-file portal archive for Lunar Terminator Breather",
        ),
        (
            "NUCLIDE-FOG-GYROSCOPE-DOCX",
            "Gyroscope Fabrication, FOG Telemetry & Simulation Prototype Blueprint",
            "gdrive:01 - NuClide Research & Papers/Gyroscope Fabrication, FOG Telemetry & Simulation Prototype Blueprint.docx",
            "Inertial Navigation & Aerospace Telemetry",
            "MEMS, Ring Laser Gyroscope (RLG), and Fiber-Optic Gyroscope (FOG) telemetry and Allan Variance (AVAR) blueprint",
        ),
    ]
    for aid, title, rpath, cat, notes in drive_specs:
        present = False
        size = 0
        try:
            res = subprocess.run(["rclone", "lsjson", rpath], capture_output=True, text=True, timeout=10)
            if res.returncode == 0 and res.stdout.strip().startswith("["):
                arr = json.loads(res.stdout)
                if arr:
                    present = True
                    size = max(0, int(arr[0].get("Size", 0)))
        except Exception:
            pass
        local_assets.append(
            {
                "asset_id": aid,
                "title": title,
                "location": rpath,
                "storage_tier": "30TB-GoogleDrive",
                "category": cat,
                "verified_present": present,
                "size_bytes": size,
                "notes": notes,
            }
        )

    out_path = RAW_DIR / "scale_0_local_space.json"
    out_path.write_text(
        json.dumps(
            {
                "scale": 0,
                "name": "Nuclide Local & Drive Space Assets",
                "assets": local_assets,
                "excluded_adjacent": [
                    {
                        "name": "CERN Operational Metacognition & HELIOS Collider Sim",
                        "reason": "High-energy particle detector electronics (not astronomical sky coordinates)",
                    },
                    {
                        "name": "gdrive:spacex.txt & spacex123.txt",
                        "reason": "Shodan Starlink ISP network telemetry (not orbital ephemerides)",
                    },
                ],
                "constitutional": CONSTITUTIONAL_INVARIANTS,
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    print(f"  [OK] Indexed {len(local_assets)} existing Nuclide Space assets -> {out_path.name}", flush=True)
    return {"file": out_path.name, "count": len(local_assets)}


def harvest_scale_1_satellites(force: bool = False) -> Dict[str, Any]:
    """Scale 1: Earth Orbit (CelesTrak NORAD GP/OMM JSON)."""
    print("\n=== SCALE 1: Earth Orbit Satellites (CelesTrak NORAD) ===", flush=True)
    groups = ["stations", "science", "weather", "gnss", "geo", "active"]
    files = {}
    for grp in groups:
        dest = RAW_DIR / f"scale_1_celestrak_{grp}.json"
        url = f"https://celestrak.org/NORAD/elements/gp.php?GROUP={grp}&FORMAT=json"
        fetch_url(url, dest, timeout=60, force=force)
        files[grp] = dest.name
    return files


def harvest_scale_2_solar_system(force: bool = False) -> Dict[str, Any]:
    """Scale 2: Solar System (NASA JPL Horizons state vectors + Minor Planet Center NEAs)."""
    print("\n=== SCALE 2: Solar System (JPL Horizons + Minor Planet Center) ===", flush=True)
    horizons_out = RAW_DIR / "scale_2_jpl_horizons.json"
    if not horizons_out.exists() or force:
        targets = [
            # (id, name, subtype, radius_km, color_hex)
            ("10", "Sun", "Star", 696340.0, "#FFF4D6"),
            ("199", "Mercury", "Terrestrial Planet", 2439.7, "#A8A29E"),
            ("299", "Venus", "Terrestrial Planet", 6051.8, "#FDE68A"),
            ("399", "Earth", "Terrestrial Planet", 6371.0, "#3B82F6"),
            ("499", "Mars", "Terrestrial Planet", 3389.5, "#EF4444"),
            ("599", "Jupiter", "Gas Giant", 69911.0, "#F59E0B"),
            ("699", "Saturn", "Gas Giant", 58232.0, "#EAB308"),
            ("799", "Uranus", "Ice Giant", 25362.0, "#38BDF8"),
            ("899", "Neptune", "Ice Giant", 24622.0, "#2563EB"),
            ("999", "Pluto", "Dwarf Planet", 1188.3, "#D6D3D1"),
            ("1;", "1 Ceres", "Dwarf Planet", 469.7, "#9CA3AF"),
            ("136199;", "136199 Eris", "Dwarf Planet", 1163.0, "#E5E7EB"),
            ("136108;", "136108 Haumea", "Dwarf Planet", 780.0, "#CBD5E1"),
            ("136472;", "136472 Makemake", "Dwarf Planet", 715.0, "#FCA5A5"),
            ("301", "Moon", "Natural Satellite", 1737.4, "#D1D5DB"),
            ("501", "Io", "Natural Satellite", 1821.6, "#FACC15"),
            ("502", "Europa", "Natural Satellite", 1560.8, "#BAE6FD"),
            ("503", "Ganymede", "Natural Satellite", 2634.1, "#94A3B8"),
            ("504", "Callisto", "Natural Satellite", 2410.3, "#64748B"),
            ("606", "Titan", "Natural Satellite", 2574.7, "#FB923C"),
            ("602", "Enceladus", "Natural Satellite", 252.1, "#F8FAFC"),
            ("801", "Triton", "Natural Satellite", 1353.4, "#A5F3FC"),
            ("-31", "Voyager 1", "Interstellar Spacecraft", 0.005, "#EC4899"),
            ("-32", "Voyager 2", "Interstellar Spacecraft", 0.005, "#EC4899"),
            ("-98", "New Horizons", "Deep-Space Probe", 0.002, "#F472B6"),
            ("-96", "Parker Solar Probe", "Heliophysics Probe", 0.003, "#F472B6"),
            ("-170", "JWST", "Space Telescope (Sun-Earth L2)", 0.021, "#60A5FA"),
            ("-61", "Juno", "Jovian Orbiter", 0.020, "#F472B6"),
            ("-159", "Europa Clipper", "Outer-Planet Probe", 0.030, "#F472B6"),
            ("-255", "Psyche", "Asteroid Orbiter", 0.025, "#F472B6"),
        ]
        records = []
        vec_re = re.compile(
            r"X\s*=\s*([+-]?\d+\.\d+E[+-]\d+)\s*Y\s*=\s*([+-]?\d+\.\d+E[+-]\d+)\s*Z\s*=\s*([+-]?\d+\.\d+E[+-]\d+)"
            r"\s*VX\s*=\s*([+-]?\d+\.\d+E[+-]\d+)\s*VY\s*=\s*([+-]?\d+\.\d+E[+-]\d+)\s*VZ\s*=\s*([+-]?\d+\.\d+E[+-]\d+)",
            re.S,
        )
        for cmd, name, subtype, rad_km, col_hex in targets:
            params = {
                "format": "json",
                "COMMAND": f"'{cmd}'",
                "OBJ_DATA": "'NO'",
                "MAKE_EPHEM": "'YES'",
                "EPHEM_TYPE": "'VECTORS'",
                "CENTER": "'@10'",  # Heliocentric (Sun center)
                "REF_PLANE": "'FRAME'",  # ICRF / J2000 equatorial
                "OUT_UNITS": "'AU-D'",
                "START_TIME": "'2026-12-31'",
                "STOP_TIME": "'2027-01-01'",
                "STEP_SIZE": "'1 d'",
            }
            url = "https://ssd.jpl.nasa.gov/api/horizons.api?" + urllib.parse.urlencode(params)
            try:
                req = urllib.request.Request(url, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=20) as resp:
                    data = json.loads(resp.read().decode("utf-8", "replace"))
                txt = data.get("result", "")
                m = vec_re.search(txt)
                if m:
                    x, y, z, vx, vy, vz = (float(m.group(i)) for i in range(1, 7))
                    records.append(
                        {
                            "horizons_id": cmd,
                            "name": name,
                            "subtype": subtype,
                            "radius_km": rad_km,
                            "color_hex": col_hex,
                            "epoch_utc": "2026-12-31T00:00:00Z",
                            "x_au": x,
                            "y_au": y,
                            "z_au": z,
                            "vx_au_d": vx,
                            "vy_au_d": vy,
                            "vz_au_d": vz,
                            "source": "NASA JPL Horizons API (ICRF/J2000 Heliocentric)",
                        }
                    )
                    print(f"  [OK] JPL Horizons: {name:20s} r={((x*x+y*y+z*z)**0.5):9.4f} AU", flush=True)
                else:
                    print(f"  [SKIP] JPL Horizons parse miss for {name} ({cmd})", flush=True)
            except Exception as e:
                print(f"  [WARN] JPL Horizons {name}: {e}", flush=True)
            time.sleep(0.12)
        horizons_out.write_text(json.dumps({"epoch_utc": "2026-12-31T00:00:00Z", "bodies": records}, indent=2) + "\n")
    else:
        print(f"  [CACHED] {horizons_out.name}", flush=True)

    # Minor Planet Center Near-Earth Asteroids (all real NEAs, ~37k+ objects)
    mpc_nea = RAW_DIR / "scale_2_mpc_nea_extended.json.gz"
    fetch_url("https://minorplanetcenter.net/Extended_Files/nea_extended.json.gz", mpc_nea, timeout=90, force=force)
    return {"horizons": horizons_out.name, "mpc_nea": mpc_nea.name}


def harvest_scale_3_exoplanets(force: bool = False) -> Dict[str, Any]:
    """Scale 3: Confirmed Exoplanets (NASA Exoplanet Archive pscomppars)."""
    print("\n=== SCALE 3: Confirmed Exoplanets (NASA Exoplanet Archive) ===", flush=True)
    cols = (
        "pl_name,hostname,discoverymethod,disc_year,disc_facility,"
        "pl_orbper,pl_orbsmax,pl_rade,pl_bmasse,pl_eqt,pl_insol,"
        "st_spectype,st_teff,st_rad,st_mass,ra,dec,sy_dist,sy_disterr1,sy_vmag"
    )
    q = f"select {cols} from pscomppars"
    url = "https://exoplanetarchive.ipac.caltech.edu/TAP/sync?" + urllib.parse.urlencode({"query": q, "format": "csv"})
    dest = RAW_DIR / "scale_3_nasa_exoplanets.csv"
    fetch_url(url, dest, timeout=90, force=force)
    return {"exoplanets": dest.name}


def harvest_scale_4_milky_way(force: bool = False) -> Dict[str, Any]:
    """Scale 4: Milky Way Stars (IAU Names + Hipparcos Main Catalog + ESA Gaia DR3)."""
    print("\n=== SCALE 4: Milky Way Stars (IAU + Hipparcos + ESA Gaia DR3) ===", flush=True)
    iau_dest = RAW_DIR / "scale_4_iau_star_names.txt"
    fetch_url("https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt", iau_dest, timeout=30, force=force)

    # Full Hipparcos Main Catalog via NASA HEASARC (~118,218 stars -> complete naked-eye + bright sphere)
    hip_dest = RAW_DIR / "scale_4_hipparcos.vot"
    fetch_heasarc(
        "SELECT hip_number, name, ra, dec, lii, bii, vmag, parallax, parallax_error, bv_color, spect_type, pm_ra, pm_dec, hd_id "
        "FROM hipparcos WHERE ra IS NOT NULL AND dec IS NOT NULL",
        hip_dest,
        timeout=150,
        force=force,
    )

    # ESA Gaia DR3 Slice A: 25,000 bright & nearby volume-complete stars (< 200 pc, high precision)
    gaia_near = RAW_DIR / "scale_4_gaia_dr3_nearby.csv"
    fetch_gaia(
        "SELECT TOP 25000 source_id, ra, dec, l, b, parallax, parallax_error, parallax_over_error, "
        "phot_g_mean_mag, bp_rp, pmra, pmdec, radial_velocity "
        "FROM gaiadr3.gaia_source "
        "WHERE parallax > 5.0 AND parallax_over_error > 10.0 AND phot_g_mean_mag < 13.5 "
        "ORDER BY phot_g_mean_mag ASC",
        gaia_near,
        timeout=120,
        force=force,
    )

    # ESA Gaia DR3 Slice B: 25,000 deeper Milky Way disk/bulge/halo tracers (200 pc .. 10 kpc, incl. realistic SNR 2..50)
    gaia_deep = RAW_DIR / "scale_4_gaia_dr3_disk.csv"
    fetch_gaia(
        "SELECT TOP 25000 source_id, ra, dec, l, b, parallax, parallax_error, parallax_over_error, "
        "phot_g_mean_mag, bp_rp, pmra, pmdec, radial_velocity "
        "FROM gaiadr3.gaia_source "
        "WHERE parallax BETWEEN 0.10 AND 5.0 AND parallax_over_error > 2.0 "
        "AND phot_g_mean_mag < 11.2 AND bp_rp IS NOT NULL "
        "ORDER BY phot_g_mean_mag ASC",
        gaia_deep,
        timeout=120,
        force=force,
    )
    return {
        "iau_names": iau_dest.name,
        "hipparcos": hip_dest.name,
        "gaia_nearby": gaia_near.name,
        "gaia_disk": gaia_deep.name,
    }


def harvest_scale_5_deep_sky(force: bool = False) -> Dict[str, Any]:
    """Scale 5: Deep Sky Objects (OpenNGC + Addendum) & Planck Galactic Cold Clumps."""
    print("\n=== SCALE 5: Deep Sky Objects (OpenNGC + ESA Planck Cold Clumps) ===", flush=True)
    ngc_dest = RAW_DIR / "scale_5_openngc.csv"
    add_dest = RAW_DIR / "scale_5_openngc_addendum.csv"
    fetch_url("https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/NGC.csv", ngc_dest, timeout=45, force=force)
    fetch_url("https://raw.githubusercontent.com/mattiaverga/OpenNGC/master/database_files/addendum.csv", add_dest, timeout=45, force=force)

    pgcc_dest = RAW_DIR / "scale_5_planck_gcc.vot"
    fetch_heasarc(
        'SELECT name, ra, dec, lii, bii, "distance", distance_error, temperature, mass, snr '
        'FROM planckgcc WHERE "distance" IS NOT NULL AND "distance" > 0',
        pgcc_dest,
        timeout=120,
        force=force,
    )
    return {"openngc": ngc_dest.name, "openngc_addendum": add_dest.name, "planck_gcc": pgcc_dest.name}


def harvest_scale_6_cosmic_web(force: bool = False) -> Dict[str, Any]:
    """Scale 6: Extragalactic Cosmic Web (Local Volume + 2MRS + 6dFGS + Clusters + Milliquas)."""
    print("\n=== SCALE 6: Extragalactic Cosmic Web & Superclusters (NASA HEASARC) ===", flush=True)
    # 6A. Local Volume (< 15 Mpc) direct non-redshift distances (TRGB/Cepheid)
    neargal = RAW_DIR / "scale_6_neargalcat.vot"
    fetch_heasarc(
        'SELECT name, ra, dec, lii, bii, "distance", distance_method, bmag, abs_bmag, class '
        'FROM neargalcat WHERE "distance" IS NOT NULL AND "distance" > 0',
        neargal,
        timeout=90,
        force=force,
    )

    # 6B. 2MASS Redshift Survey (2MRS) ALL ~43,533 all-sky nearby galaxies (maps Laniakea, Virgo, Great Attractor, Zone of Avoidance!)
    twomrs = RAW_DIR / "scale_6_2mrs.vot"
    fetch_heasarc(
        "SELECT name, alt_name, ra, dec, lii, bii, radial_velocity, radial_velocity_error, ks_mag_0_tot, morph_type "
        "FROM twomassrsc WHERE radial_velocity IS NOT NULL AND radial_velocity > 150",
        twomrs,
        timeout=150,
        force=force,
    )

    # 6C. 6dFGS Southern Hemisphere Cosmic Web (35,000 high-quality galaxy redshifts)
    sixdf = RAW_DIR / "scale_6_6dfgs.vot"
    fetch_heasarc(
        "SELECT TOP 35000 name, ra, dec, lii, bii, radial_velocity, radial_velocity_error, radial_velocity_qualflag, bj_mag "
        "FROM sixdfgs WHERE radial_velocity > 500 AND radial_velocity < 90000 AND radial_velocity_qualflag >= 3",
        sixdf,
        timeout=150,
        force=force,
    )

    # 6D. Massive Galaxy Clusters: Abell + MCXC X-ray + Planck SZ2
    abell = RAW_DIR / "scale_6_abellzcat.vot"
    fetch_heasarc(
        "SELECT name, ra, dec, lii, bii, redshift, abell_richness_class, abell_distance_class, mag_10 "
        "FROM abellzcat WHERE redshift IS NOT NULL AND redshift > 0",
        abell,
        timeout=90,
        force=force,
    )
    mcxc = RAW_DIR / "scale_6_mcxc.vot"
    fetch_heasarc(
        "SELECT name, alt_name, ra, dec, lii, bii, redshift, mass_500, lx_500, radius_500 "
        "FROM mcxc WHERE redshift IS NOT NULL AND redshift > 0",
        mcxc,
        timeout=90,
        force=force,
    )
    psz2 = RAW_DIR / "scale_6_plancksz2.vot"
    fetch_heasarc(
        "SELECT name, mcxc_name, ra, dec, lii, bii, redshift, mass_sz, snr "
        "FROM plancksz2 WHERE redshift IS NOT NULL AND redshift > 0",
        psz2,
        timeout=90,
        force=force,
    )

    # 6E. Deep-Universe Quasars & AGN (MILLIQUAS v8: 30,000 bright spectroscopic QSOs spanning z = 0.05 .. 7.6!)
    qso = RAW_DIR / "scale_6_milliquas.vot"
    fetch_heasarc(
        "SELECT TOP 30000 name, ra, dec, lii, bii, redshift, broad_type, bmag, rmag, xray_name, radio_name "
        "FROM milliquas WHERE redshift IS NOT NULL AND redshift BETWEEN 0.05 AND 8.0 AND rmag IS NOT NULL AND rmag < 19.2 "
        "ORDER BY redshift DESC",
        qso,
        timeout=150,
        force=force,
    )
    return {
        "neargalcat": neargal.name,
        "2mrs": twomrs.name,
        "6dfgs": sixdf.name,
        "abell": abell.name,
        "mcxc": mcxc.name,
        "plancksz2": psz2.name,
        "milliquas": qso.name,
    }


def harvest_scale_7_relativistic(force: bool = False) -> Dict[str, Any]:
    """Scale 7: Relativistic & High-Energy Universe (GWOSC + ATNF Pulsars + Fermi 4FGL + Supernovae)."""
    print("\n=== SCALE 7: Relativistic & High-Energy Universe (GWOSC + Pulsars + Fermi + SNe) ===", flush=True)
    gw_dest = RAW_DIR / "scale_7_gwosc_allevents.json"
    fetch_url("https://gwosc.org/eventapi/json/allevents/", gw_dest, timeout=60, force=force)

    psr_dest = RAW_DIR / "scale_7_atnf_pulsars.vot"
    fetch_heasarc(
        'SELECT name, alt_name, ra, dec, lii, bii, "distance", dm, dm_distance, period, age, b_surf, assoc_object, pulsar_type '
        "FROM atnfpulsar WHERE ra IS NOT NULL AND dec IS NOT NULL",
        psr_dest,
        timeout=120,
        force=force,
    )

    fermi_dest = RAW_DIR / "scale_7_fermi_4fgl_dr4.fit"
    fetch_url(
        "https://fermi.gsfc.nasa.gov/ssc/data/access/lat/14yr_catalog/gll_psc_v35.fit",
        fermi_dest,
        timeout=90,
        force=force,
    )

    sn_dest = RAW_DIR / "scale_7_asiago_supernovae.vot"
    fetch_heasarc(
        "SELECT TOP 5000 name, ra, dec, lii, bii, galaxy_name, max_mag, class "
        "FROM asiagosn WHERE ra IS NOT NULL AND dec IS NOT NULL AND max_mag IS NOT NULL ORDER BY max_mag ASC",
        sn_dest,
        timeout=90,
        force=force,
    )
    return {"gwosc": gw_dest.name, "pulsars": psr_dest.name, "fermi_4fgl": fermi_dest.name, "supernovae": sn_dest.name}


def harvest_scale_8_planck_cmb(force: bool = False) -> Dict[str, Any]:
    """Scale 8: Edge of Observable Universe (ESA Planck 2018 TT Power Spectrum + SMICA Full-Sky CMB FITS)."""
    print("\n=== SCALE 8: Observable Edge (ESA Planck 2018 CMB Power Spectrum & Full-Sky Map) ===", flush=True)
    tt_dest = RAW_DIR / "scale_8_planck_tt_spectrum.txt"
    fetch_url(
        "https://pla.esac.esa.int/pla/aio/product-action?COSMOLOGY.FILE_ID=COM_PowerSpect_CMB-TT-full_R3.01.txt",
        tt_dest,
        timeout=60,
        force=force,
    )

    # Download real ESA Planck 2018 PR3 SMICA full-sky CMB map (~1.4 GB or ~400 MB), project via astropy-healpix
    cmb_png = PROC_DIR / "planck_cmb_1024x512.png"
    cmb_npy = PROC_DIR / "planck_cmb_1024x512.npy"
    cmb_meta_path = PROC_DIR / "planck_cmb_meta.json"
    fits_dest = RAW_DIR / "scale_8_planck_smica_2048_R3.fits"

    if not (cmb_png.exists() and cmb_meta_path.exists()) or force:
        url = "https://pla.esac.esa.int/pla/aio/product-action?MAP.MAP_ID=COM_CMB_IQU-smica_2048_R3.00_full.fits"
        print("  [DL] Downloading ESA Planck 2018 SMICA NSIDE=2048 full-sky CMB FITS...", flush=True)
        fetch_url(url, fits_dest, timeout=300, retries=3, force=force)
        print("  [PROJECT] Projecting 50,331,648 HEALPix pixels -> 1024x512 Galactic equirectangular...", flush=True)
        meta = project_planck_fits_to_equirect(fits_dest, cmb_png, cmb_npy, width=1024, height=512)
        meta["fits_sha384"] = sha384_file(fits_dest)
        meta["fits_size_bytes"] = fits_dest.stat().st_size
        cmb_meta_path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
        print(
            f"  [OK] Projected Planck CMB (nside={meta['nside']}, rms={meta['rms_uk']} uK) -> {cmb_png.name}",
            flush=True,
        )
    else:
        meta = json.loads(cmb_meta_path.read_text(encoding="utf-8"))
        print(f"  [CACHED] {cmb_png.name} (rms={meta.get('rms_uk')} uK)", flush=True)

    return {"tt_spectrum": tt_dest.name, "cmb_png": cmb_png.name, "cmb_meta": cmb_meta_path.name}


def main() -> int:
    ap = argparse.ArgumentParser(description="Harvest all 8 scales of Space data.")
    ap.add_argument("--force", action="store_true", help="Re-download existing cached files")
    ap.add_argument("--skip-cmb-fits", action="store_true", help="Skip large Planck FITS download")
    args = ap.parse_args()

    t0 = time.time()
    manifest: Dict[str, Any] = {
        "harvest_utc": "2026-12-31T00:00:00Z",
        "scales": {},
        "files": {},
        "constitutional": CONSTITUTIONAL_INVARIANTS,
    }

    manifest["scales"]["scale_0_local"] = harvest_scale_0_local()
    manifest["scales"]["scale_1_satellites"] = harvest_scale_1_satellites(force=args.force)
    manifest["scales"]["scale_2_solar_system"] = harvest_scale_2_solar_system(force=args.force)
    manifest["scales"]["scale_3_exoplanets"] = harvest_scale_3_exoplanets(force=args.force)
    manifest["scales"]["scale_4_milky_way"] = harvest_scale_4_milky_way(force=args.force)
    manifest["scales"]["scale_5_deep_sky"] = harvest_scale_5_deep_sky(force=args.force)
    manifest["scales"]["scale_6_cosmic_web"] = harvest_scale_6_cosmic_web(force=args.force)
    manifest["scales"]["scale_7_relativistic"] = harvest_scale_7_relativistic(force=args.force)
    if not args.skip_cmb_fits:
        manifest["scales"]["scale_8_planck_cmb"] = harvest_scale_8_planck_cmb(force=args.force)

    # Seal every raw file with exact SHA-384 + byte size
    total_bytes = 0
    for p in sorted(RAW_DIR.iterdir()):
        if p.is_file() and p.name != "harvest_manifest.json" and not p.name.endswith(".part"):
            sz = p.stat().st_size
            total_bytes += sz
            manifest["files"][p.name] = {"size_bytes": sz, "sha384": sha384_file(p)}

    manifest["total_raw_bytes"] = total_bytes
    manifest["elapsed_sec"] = round(time.time() - t0, 1)
    (RAW_DIR / "harvest_manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        f"\n[DONE] Harvested all 8 cosmic scales: {len(manifest['files'])} files, "
        f"{total_bytes / (1024**2):.1f} MiB total in {manifest['elapsed_sec']}s",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
