#!/usr/bin/env python3
"""Build Living Cosmos v2.0 3D geometry layers directly from the real Space Data Lake.

Generates `./web/data/universe_geometry.json`:
  - 18 real 3D IAU Constellation asterisms resolved against real Hipparcos stars (exact 3D parsecs)
  - Solar System planetary orbital ellipses (Mercury..Neptune, Pluto, Eris) + Voyager 1/2/New Horizons trajectories
  - Milky Way 4-arm logarithmic spiral structure & Central Bar centered on Sagittarius A* (8,178 pc)
  - 10-chapter "Powers of Ten" Guided Cosmic Voyage choreography
"""

from __future__ import annotations

import json
import math
import sqlite3
import sys
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
DB_PATH = ROOT / "data" / "processed" / "universe.sqlite"
OUT_PATH = ROOT / "web" / "data" / "universe_geometry.json"

sys.path.insert(0, str(ROOT / "src"))
from universe_map import CONSTITUTIONAL_INVARIANTS
from universe_map.coordinates import (
    LOG_R0_PC,
    R_SUN_PC,
    icrs_to_galactic_xyz,
    log_compress_xyz,
)
from universe_map.cosmology import AU_IN_PC
from universe_map.orbits import COS_EPS, SIN_EPS

# Authentic IAU Constellation stick figures using official Hipparcos (HIP) catalog numbers
CONSTELLATIONS_HIP: Dict[str, List[Tuple[int, int]]] = {
    "Orion": [
        (27989, 25336), (25336, 25930), (25930, 26311), (26311, 26727), (26727, 27989),
        (25930, 24436), (26727, 27366), (24436, 27366), (27989, 26207), (25336, 26207),
    ],
    "Ursa Major": [
        (54061, 53910), (53910, 58001), (58001, 59774), (59774, 54061),
        (59774, 62956), (62956, 65378), (65378, 67301),
    ],
    "Cassiopeia": [
        (746, 3179), (3179, 4427), (4427, 6686), (6686, 8886),
    ],
    "Cygnus": [
        (102098, 100453), (100453, 95947), (100453, 97165), (100453, 102488),
    ],
    "Scorpius": [
        (80763, 78820), (78820, 78401), (78820, 78265), (80763, 81266),
        (81266, 82396), (82396, 82729), (82729, 84143), (84143, 85927),
        (85927, 86228), (86228, 86670), (86670, 85696),
    ],
    "Crux": [
        (60718, 61084), (62434, 59747),
    ],
    "Leo": [
        (49669, 49583), (49583, 50583), (50583, 50335), (50335, 48455), (48455, 47908),
        (50583, 54872), (54872, 57632), (57632, 54879), (54879, 49669),
    ],
    "Taurus": [
        (21421, 20889), (20889, 20205), (20205, 20455), (20455, 20894), (20894, 21421),
        (21421, 26451), (20889, 25428),
    ],
    "Gemini": [
        (36850, 37826), (36850, 32246), (32246, 30343), (37826, 35550), (35550, 31681),
    ],
    "Canis Major": [
        (32349, 30324), (32349, 33152), (32349, 34444), (34444, 33579), (34444, 35904),
    ],
    "Lyra": [
        (91262, 91971), (91971, 92420), (92420, 93194), (93194, 92791), (92791, 91971),
    ],
    "Aquila": [
        (97649, 97278), (97649, 98036), (97278, 93747), (97278, 99473), (97649, 95501),
    ],
    "Pegasus": [
        (113963, 113881), (113881, 677), (677, 1067), (1067, 113963),
    ],
    "Andromeda": [
        (677, 3092), (3092, 5447), (5447, 9640),
    ],
    "Centaurus": [
        (71683, 68702), (68702, 66657), (66657, 68002), (68002, 68933), (68933, 71352),
    ],
    "Bootes": [
        (69673, 72105), (72105, 74666), (74666, 73555), (73555, 71075), (71075, 69673), (69673, 67927),
    ],
    "Perseus": [
        (15863, 14576), (15863, 18246), (15863, 13268), (13268, 17358),
    ],
    "Sagittarius": [
        (90185, 90496), (90496, 92855), (92855, 93506), (93506, 89931), (89931, 90185),
        (90185, 88635), (88635, 89931),
    ],
}

# Canonical J2000 planetary orbital elements (a_au, e, i_deg, node_deg, peri_deg, color_hex)
PLANET_ORBITS = [
    ("Mercury", 0.3871, 0.2056, 7.005, 48.331, 29.124, "#A8A29E"),
    ("Venus", 0.7233, 0.0068, 3.395, 76.680, 54.884, "#FDE68A"),
    ("Earth", 1.0000, 0.0167, 0.000, 0.000, 102.937, "#3B82F6"),
    ("Mars", 1.5237, 0.0934, 1.850, 49.558, 286.502, "#EF4444"),
    ("Jupiter", 5.2034, 0.0489, 1.305, 100.464, 273.867, "#F59E0B"),
    ("Saturn", 9.5371, 0.0565, 2.485, 113.665, 339.392, "#EAB308"),
    ("Uranus", 19.1913, 0.0457, 0.773, 74.006, 96.999, "#38BDF8"),
    ("Neptune", 30.0690, 0.0113, 1.770, 131.784, 273.187, "#2563EB"),
    ("Pluto", 39.4820, 0.2488, 17.160, 110.299, 113.834, "#D6D3D1"),
    ("136199 Eris", 67.7810, 0.4407, 44.040, 35.951, 151.639, "#94A3B8"),
]


def build_constellations(conn: sqlite3.Connection) -> List[Dict[str, Any]]:
    all_hips = sorted({h for pairs in CONSTELLATIONS_HIP.values() for pair in pairs for h in pair})
    uids = [f"HIP:{h}" for h in all_hips]
    placeholders = ",".join("?" for _ in uids)
    rows = conn.execute(
        f"SELECT uid, name, ux_log, uy_log, uz_log, dist_pc FROM cosmic_objects WHERE uid IN ({placeholders})",
        uids,
    ).fetchall()
    star_map = {r[0]: {"name": r[1], "ux": r[2], "uy": r[3], "uz": r[4], "dist_pc": r[5]} for r in rows}

    out = []
    for cname, pairs in CONSTELLATIONS_HIP.items():
        segs = []
        dists = []
        for h1, h2 in pairs:
            s1 = star_map.get(f"HIP:{h1}")
            s2 = star_map.get(f"HIP:{h2}")
            if s1 and s2:
                segs.append([
                    round(s1["ux"], 5), round(s1["uy"], 5), round(s1["uz"], 5),
                    round(s2["ux"], 5), round(s2["uy"], 5), round(s2["uz"], 5),
                ])
                dists.extend([s1["dist_pc"], s2["dist_pc"]])
        if segs:
            out.append({
                "name": cname,
                "segment_count": len(segs),
                "min_pc": round(min(dists), 1),
                "max_pc": round(max(dists), 1),
                "segments": segs,
            })
    return out


def build_solar_orbits_and_probes(conn: sqlite3.Connection) -> Dict[str, Any]:
    orbits = []
    n_pts = 96
    nu = np.linspace(0.0, 2.0 * np.pi, n_pts, endpoint=False)
    for name, a, ecc, inc_d, node_d, peri_d, col in PLANET_ORBITS:
        inc = math.radians(inc_d)
        om = math.radians(node_d)
        w = math.radians(peri_d)
        r_au = a * (1.0 - ecc * ecc) / (1.0 + ecc * np.cos(nu))
        xp = r_au * np.cos(nu)
        yp = r_au * np.sin(nu)
        Px = math.cos(om) * math.cos(w) - math.sin(om) * math.sin(w) * math.cos(inc)
        Py = math.sin(om) * math.cos(w) + math.cos(om) * math.sin(w) * math.cos(inc)
        Pz = math.sin(w) * math.sin(inc)
        Qx = -math.cos(om) * math.sin(w) - math.sin(om) * math.cos(w) * math.cos(inc)
        Qy = -math.sin(om) * math.sin(w) + math.cos(om) * math.cos(w) * math.cos(inc)
        Qz = math.cos(w) * math.sin(inc)
        xe = Px * xp + Qx * yp
        ye = Py * xp + Qy * yp
        ze = Pz * xp + Qz * yp
        # Ecliptic -> ICRS -> Galactic -> log compressed
        x_pc = xe * AU_IN_PC
        y_pc = (ye * COS_EPS - ze * SIN_EPS) * AU_IN_PC
        z_pc = (ye * SIN_EPS + ze * COS_EPS) * AU_IN_PC
        gx, gy, gz = icrs_to_galactic_xyz(x_pc, y_pc, z_pc)
        ux, uy, uz = log_compress_xyz(gx, gy, gz, LOG_R0_PC)
        pts = [[round(float(ux[i]), 5), round(float(uy[i]), 5), round(float(uz[i]), 5)] for i in range(n_pts)]
        orbits.append({"name": name, "a_au": a, "color_hex": col, "points": pts})

    # Deep space probes: trace radial trajectory from 1 AU -> current JPL Horizons vector
    probes = []
    probe_uids = ["SOL:VOYAGER_1", "SOL:VOYAGER_2", "SOL:NEW_HORIZONS", "SOL:JWST", "SOL:PARKER_SOLAR_PROBE", "SOL:EUROPA_CLIPPER"]
    placeholders = ",".join("?" for _ in probe_uids)
    rows = conn.execute(
        f"SELECT uid, name, x_gal_pc, y_gal_pc, z_gal_pc, dist_pc FROM cosmic_objects WHERE uid IN ({placeholders})",
        probe_uids,
    ).fetchall()
    for uid, name, xg, yg, zg, dist_pc in rows:
        # Sample 24 points from 0.2 AU to current probe position along actual heliocentric Galactic ray
        r_cur = math.sqrt(xg * xg + yg * yg + zg * zg)
        if r_cur <= 0:
            continue
        dx, dy, dz = xg / r_cur, yg / r_cur, zg / r_cur
        rs = np.geomspace(min(0.3 * AU_IN_PC, r_cur * 0.2), r_cur, 24)
        ux, uy, uz = log_compress_xyz(dx * rs, dy * rs, dz * rs, LOG_R0_PC)
        pts = [[round(float(ux[i]), 5), round(float(uy[i]), 5), round(float(uz[i]), 5)] for i in range(len(rs))]
        probes.append({"name": name, "dist_au": round(dist_pc / AU_IN_PC, 2), "points": pts})

    return {"orbits": orbits, "probe_tracks": probes}


def build_milky_way_arms() -> List[Dict[str, Any]]:
    """4-arm logarithmic spiral guide centered on Sgr A* (x_gal = +8178 pc, y_gal = 0, z_gal = 0)."""
    arms = [
        ("Perseus Arm", 0.0, 0.22, "#60A5FA"),
        ("Scutum-Centaurus Arm", math.pi, 0.22, "#F472B6"),
        ("Sagittarius-Carina Arm", 0.5 * math.pi, 0.22, "#93C5FD"),
        ("Norma-Outer Arm", 1.5 * math.pi, 0.22, "#A78BFA"),
    ]
    out = []
    theta = np.linspace(0.4, 4.3, 80)
    for name, phi0, pitch_k, col in arms:
        r_gc = 2400.0 * np.exp(pitch_k * theta)
        mask = r_gc <= 15500.0
        th = theta[mask]
        rg = r_gc[mask]
        # Galactocentric -> Heliocentric Galactic (Sgr A* sits at +R_SUN_PC along +X)
        xg = R_SUN_PC - rg * np.cos(th + phi0)
        yg = rg * np.sin(th + phi0)
        zg = np.zeros_like(xg)
        ux, uy, uz = log_compress_xyz(xg, yg, zg, LOG_R0_PC)
        pts = [[round(float(ux[i]), 5), round(float(uy[i]), 5), round(float(uz[i]), 5)] for i in range(len(xg))]
        out.append({"name": name, "color_hex": col, "points": pts})
    return out


VOYAGE_CHAPTERS = [
    {
        "chapter": 1,
        "title": "The Orbital Shell (420 km - 35,786 km)",
        "caption": "17,019 live SGP4-propagated satellites wrap Earth in concentric LEO, MEO, and geostationary rings.",
        "u": 1.92, "camDist": 2.9, "yaw": 0.45, "pitch": 0.38,
        "linearMode": True, "zoeMode": False, "uncMode": False, "constellations": False, "orbits": True,
        "query": "ISS (ZARYA)",
    },
    {
        "chapter": 2,
        "title": "The Planetary Clockwork (0.4 - 30 AU)",
        "caption": "NASA JPL Horizons state vectors anchor every planet, major moon, and 43,593 Kepler-propagated Near-Earth Asteroids.",
        "u": 6.05, "camDist": 3.4, "yaw": 0.95, "pitch": 0.56,
        "linearMode": True, "zoeMode": False, "uncMode": False, "constellations": False, "orbits": True,
        "query": "Jupiter",
    },
    {
        "chapter": 3,
        "title": "Interstellar Messengers (172.8 AU)",
        "caption": "Voyager 1 (172.80 AU) and Voyager 2 (144.88 AU) pierce the heliopause, 24 light-hours from home.",
        "u": 7.92, "camDist": 3.1, "yaw": 0.85, "pitch": 0.42,
        "linearMode": True, "zoeMode": False, "uncMode": False, "constellations": False, "orbits": True,
        "query": "Voyager 1",
    },
    {
        "chapter": 4,
        "title": "Other Suns, Other Worlds (1.3 - 1,000 pc)",
        "caption": "6,460 confirmed exoplanets from the NASA Exoplanet Archive, anchored by Proxima Cen b at 1.30 parsecs.",
        "u": 12.25, "camDist": 3.3, "yaw": 1.35, "pitch": 0.35,
        "linearMode": True, "zoeMode": False, "uncMode": False, "constellations": True, "orbits": False,
        "query": "Proxima Cen b",
    },
    {
        "chapter": 5,
        "title": "Constellations Shattered into 3D Depth",
        "caption": "From Earth Orion looks flat; orbiting off-axis splits its real Hipparcos stars across 200+ parsecs of true depth.",
        "u": 13.35, "camDist": 3.6, "yaw": 2.40, "pitch": 0.28,
        "linearMode": True, "zoeMode": False, "uncMode": False, "constellations": True, "orbits": False,
        "query": "Betelgeuse",
    },
    {
        "chapter": 6,
        "title": "The Galactic Heart (8.18 kpc)",
        "caption": "146,033 Hipparcos and Gaia DR3 stars spiral around Sagittarius A* (4.3M Msun) and its companion magnetar PSR J1745-2900.",
        "u": 14.92, "camDist": 3.8, "yaw": 0.22, "pitch": 0.62,
        "linearMode": True, "zoeMode": False, "uncMode": True, "constellations": False, "orbits": True,
        "query": "Sagittarius A*",
    },
    {
        "chapter": 7,
        "title": "The Zone of Avoidance (|b| < 10 deg)",
        "caption": "Milky Way dust suppresses extragalactic 2MRS detections by 6.7x along b = 0, while pulsars and gamma-rays shine through.",
        "u": 18.85, "camDist": 4.1, "yaw": 1.10, "pitch": 0.22,
        "linearMode": True, "zoeMode": True, "uncMode": False, "constellations": False, "orbits": False,
        "query": "Great Attractor",
    },
    {
        "chapter": 8,
        "title": "Laniakea & The Cosmic Web (16 - 500 Mpc)",
        "caption": "113,260 galaxies, clusters, and quasars trace Virgo, Coma, Shapley, Perseus-Pisces, and the southern 6dFGS filaments.",
        "u": 19.35, "camDist": 4.3, "yaw": 0.65, "pitch": 0.45,
        "linearMode": False, "zoeMode": False, "uncMode": False, "constellations": False, "orbits": False,
        "query": "Coma Supercluster",
    },
    {
        "chapter": 9,
        "title": "Ripples in Spacetime (GWOSC & High-z QSOs)",
        "caption": "LIGO/Virgo/KAGRA gravitational-wave mergers and Milliquas quasars out to z > 7 illuminate 13 billion years of cosmic history.",
        "u": 20.45, "camDist": 4.5, "yaw": 1.95, "pitch": 0.35,
        "linearMode": False, "zoeMode": False, "uncMode": True, "constellations": False, "orbits": False,
        "query": "GW170817",
    },
    {
        "chapter": 10,
        "title": "The First Light (45.35 Gly, z = 1089.8)",
        "caption": "50,331,648 real ESA Planck 2018 SMICA pixels enclose the observable universe at 379,000 years after the Big Bang.",
        "u": 21.14, "camDist": 4.9, "yaw": 0.65, "pitch": 0.30,
        "linearMode": False, "zoeMode": False, "uncMode": False, "constellations": False, "orbits": False,
        "query": "Planck CMB Cold Spot",
    },
]


def main() -> int:
    conn = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)
    try:
        constellations = build_constellations(conn)
        solar = build_solar_orbits_and_probes(conn)
        mw_arms = build_milky_way_arms()
    finally:
        conn.close()

    payload = {
        "version": "2.0.0-living-cosmos",
        "constellations": constellations,
        "solar_orbits": solar["orbits"],
        "probe_tracks": solar["probe_tracks"],
        "milky_way_arms": mw_arms,
        "voyage_chapters": VOYAGE_CHAPTERS,
        "constitutional": CONSTITUTIONAL_INVARIANTS,
    }
    OUT_PATH.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    total_segs = sum(c["segment_count"] for c in constellations)
    print(
        f"[OK] Built Living Cosmos v2.0 geometry -> {OUT_PATH.name} ({OUT_PATH.stat().st_size:,} B)\n"
        f"     Constellations: {len(constellations)} ({total_segs} 3D Hipparcos star lines)\n"
        f"     Solar Orbits  : {len(solar['orbits'])} ellipses + {len(solar['probe_tracks'])} spacecraft tracks\n"
        f"     Milky Way Arms: {len(mw_arms)} logarithmic spiral arms\n"
        f"     Cosmic Voyage : {len(VOYAGE_CHAPTERS)} choreographed chapters",
        flush=True,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
