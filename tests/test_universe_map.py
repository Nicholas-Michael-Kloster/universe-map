"""Automated unit & integration tests for Nuclide Research Multi-Scale Universe Map."""

from __future__ import annotations

import json
import math
import sqlite3
import sys
from pathlib import Path

import numpy as np
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))

from universe_map import CONSTITUTIONAL_INVARIANTS
from universe_map.coordinates import (
    LOG_R0_PC,
    R_GAL_TO_SGAL,
    R_ICRS_TO_GAL,
    bp_rp_to_teff_k,
    icrs_to_galactic_lb,
    log_compress_xyz,
    spherical_to_cartesian,
    teff_to_rgb,
)
from universe_map.cosmology import (
    Z_CMB_RECOMB,
    angular_diameter_distance_mpc,
    comoving_distance_mpc,
    comoving_distance_mpc_vec,
    galactic_extinction_av,
    kloster_completeness_metrics,
    lookback_time_gyr,
    luminosity_distance_mpc,
    parallax_uncertainty_diagnostics,
    redshift_from_luminosity_distance_mpc,
)
from universe_map.orbits import kepler_elements_to_icrs_au, solve_kepler_elliptic


def test_constitutional_invariants():
    assert CONSTITUTIONAL_INVARIANTS["advisory_only"] is True
    assert CONSTITUTIONAL_INVARIANTS["clinical_action_authorized"] is False
    assert CONSTITUTIONAL_INVARIANTS["cure_claim"] is False
    assert CONSTITUTIONAL_INVARIANTS["wet_lab_validation_required"] is True
    assert CONSTITUTIONAL_INVARIANTS["sentience_claimed"] is False
    assert CONSTITUTIONAL_INVARIANTS["zoe_clone_claimed"] is False
    assert CONSTITUTIONAL_INVARIANTS["l5_agi_qualified"] is False


def test_so3_coordinate_orthogonality_and_sgr_a():
    assert np.allclose(R_ICRS_TO_GAL.T @ R_ICRS_TO_GAL, np.eye(3), atol=1e-14)
    assert abs(np.linalg.det(R_ICRS_TO_GAL) - 1.0) < 1e-14
    assert np.allclose(R_GAL_TO_SGAL.T @ R_GAL_TO_SGAL, np.eye(3), atol=1e-14)
    l_deg, b_deg = icrs_to_galactic_lb(266.41683, -29.00781)
    assert abs(float(l_deg) - 359.944) < 0.01
    assert abs(float(b_deg) - (-0.046)) < 0.01


def test_planck18_cosmology_and_etherington_reciprocity():
    for z in (0.05, 0.5, 1.5, 6.0, Z_CMB_RECOMB):
        dc = comoving_distance_mpc(z)
        dl = luminosity_distance_mpc(z)
        da = angular_diameter_distance_mpc(z)
        assert dc > 0.0
        assert abs(dl / da - (1.0 + z) ** 2) < 1e-9
    z_vec = np.array([0.01, 0.1, 1.0, 6.0])
    dc_vec = comoving_distance_mpc_vec(z_vec)
    for i, zv in enumerate(z_vec):
        assert abs(dc_vec[i] - comoving_distance_mpc(float(zv))) / comoving_distance_mpc(float(zv)) < 1e-5
    assert 13.7 < lookback_time_gyr(Z_CMB_RECOMB) < 13.85
    assert abs(redshift_from_luminosity_distance_mpc(luminosity_distance_mpc(0.42)) - 0.42) < 1e-8


def test_bijective_log_compression_preserves_angles_and_order():
    x, y, z = spherical_to_cartesian(np.array([45.0, 45.0]), np.array([30.0, 30.0]), np.array([1e-5, 1e8]))
    ux, uy, uz = log_compress_xyz(x, y, z, LOG_R0_PC)
    r1 = math.hypot(ux[0], uy[0], uz[0])
    r2 = math.hypot(ux[1], uy[1], uz[1])
    assert 0.0 < r1 < r2
    # Exact inverse recovers radii
    assert abs(LOG_R0_PC * (10.0**r1 - 1.0) - 1e-5) / 1e-5 < 1e-10
    assert abs(LOG_R0_PC * (10.0**r2 - 1.0) - 1e8) / 1e8 < 1e-10


def test_kepler_solver_and_blackbody_color():
    m = np.array([0.0, 0.5, 1.5, 2.8, -1.2])
    e = np.array([0.0, 0.2, 0.5, 0.85, 0.92])
    E = solve_kepler_elliptic(m, e)
    assert np.max(np.abs(E - e * np.sin(E) - m)) < 1e-12
    x, y, z = kepler_elements_to_icrs_au(
        np.array([1.0]), np.array([0.0167]), np.array([0.0]), np.array([0.0]), np.array([102.9]), np.array([0.0]), np.array([2461405.5]), 2461405.5
    )
    r_au = math.sqrt(float(x[0] ** 2 + y[0] ** 2 + z[0] ** 2))
    assert 0.98 < r_au < 1.02
    assert teff_to_rgb(bp_rp_to_teff_k(0.0))[2] == 255  # Hot blue star
    assert teff_to_rgb(bp_rp_to_teff_k(3.0))[0] == 255  # Cool red star


def test_parallax_uncertainty_zoe_and_kloster():
    _, _, t_gold = parallax_uncertainty_diagnostics(10.0, 0.2)
    _, _, t_lk = parallax_uncertainty_diagnostics(1.0, 0.3)
    _, _, t_bad = parallax_uncertainty_diagnostics(0.2, 0.15)
    assert t_gold == "GOLD_GEOMETRIC"
    assert t_lk == "NOISY_LUTZ_KELKER_BIAS"
    assert t_bad == "UNRELIABLE_PRIOR_DOMINATED"
    assert galactic_extinction_av(0.0) > galactic_extinction_av(45.0)
    km = kloster_completeness_metrics([0.8, 0.15, 0.05], tau=0.12)
    assert km["a_tau"] == 2.0
    assert 0.8 <= km["phi_4"] <= 0.81


def test_data_lake_and_web_assets_exist_if_built():
    db_path = ROOT / "data" / "processed" / "universe.sqlite"
    if not db_path.exists():
        pytest.skip("Data lake not built yet")
    conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        total = conn.execute("SELECT COUNT(*) FROM cosmic_objects").fetchone()[0]
        scales = conn.execute("SELECT COUNT(DISTINCT scale_id) FROM cosmic_objects").fetchone()[0]
        assert total > 100000
        assert scales == 8
        # Verify landmark search works across multiple scales
        from universe_map.cli import query_search, query_cone
        assert len(query_search("Voyager 1", limit=5)) >= 1
        assert len(query_search("Sirius", limit=5)) >= 1
        assert len(query_search("GW170817", limit=5)) >= 1
        assert len(query_cone(266.41683, -29.00781, 2.0, limit=10)) >= 1
    finally:
        conn.close()

    summary = json.loads((ROOT / "web" / "data" / "universe_summary.json").read_text(encoding="utf-8"))
    assert summary["sympy_all_verified"] is True
    assert summary["webgl_point_count"] > 50000
    assert (ROOT / "web" / "data" / "universe_points.bin").stat().st_size == summary["webgl_point_count"] * 40
    assert (ROOT / "web" / "data" / "planck_cmb_1024x512.png").exists()


def test_living_cosmos_web_bundle_and_sympy_receipt():
    receipt = json.loads((ROOT / "proofs" / "universe_math_receipt.json").read_text(encoding="utf-8"))
    assert receipt["all_verified"] is True
    assert len(receipt["theorems"]) == 10
    assert all(t["verified"] for t in receipt["theorems"].values())
    assert len(receipt["honest_counterexamples"]) == 3

    summary = json.loads((ROOT / "web" / "data" / "universe_summary.json").read_text(encoding="utf-8"))
    assert summary["total_lake_objects"] == 361119
    assert summary["webgl_point_count"] == 243198
    assert summary["sympy_all_verified"] is True
    assert (ROOT / "web" / "data" / "universe_points.bin").stat().st_size == 243198 * 40
    assert (ROOT / "web" / "data" / "planck_cmb_1024x512.png").exists()

    geom = json.loads((ROOT / "web" / "data" / "universe_geometry.json").read_text(encoding="utf-8"))
    assert len(geom["constellations"]) == 15
    assert len(geom["solar_orbits"]) == 10
    assert len(geom["probe_tracks"]) == 6
    assert len(geom["milky_way_arms"]) == 4
    assert len(geom["voyage_chapters"]) == 10

    landmarks = json.loads((ROOT / "web" / "data" / "universe_landmarks.json").read_text(encoding="utf-8"))
    assert len(landmarks) >= 850

    v3 = json.loads((ROOT / "web" / "data" / "living_cosmos_v3_kinematics.json").read_text(encoding="utf-8"))
    assert len(v3["constellations_3d_vel"]) == 15
    assert len(v3["drift_stars"]) >= 1500
    assert len(v3["solar_zones"]) == 6500
    assert len(v3["jwst_hst_pointings"]) >= 1500
    assert v3["kirkwood_summary"]["3:1"]["depletion_pct"] > 75.0
    assert v3["kirkwood_summary"]["2:1"]["depletion_pct"] > 75.0

    gfx = (ROOT / "web" / "graphics_v4.js").read_text(encoding="utf-8")
    assert "HDRBloomPipeline" in gfx and "CelestialVolumeRenderer" in gfx and "acesFilmic" in gfx
    assert "EXOPLANET MOLTEN LAVA WORLD" in gfx and "GRAVITATIONAL-WAVE QUADRUPOLE RIPPLE" in gfx

    flt = (ROOT / "web" / "flight_v5.js").read_text(encoding="utf-8")
    assert "FlightController" in flt and "COSMIC_BEACONS" in flt and "drawFlightHUD" in flt
    assert "PILOT_RANKS" in flt and "setOrbitAnchor" in flt

    gemn = (ROOT / "web" / "gem_n_ship.js").read_text(encoding="utf-8")
    assert "GemNShipComputer" in gemn and "YOUTUBE_PRESETS" in gemn and "youtube-nocookie.com/embed/" in gemn
    assert "snapCorner" in gemn and "stepQueue" in gemn

    cli_src = (ROOT / "src" / "universe_map" / "cli.py").read_text(encoding="utf-8")
    assert "script-src 'self'" in cli_src and "frame-src https://www.youtube-nocookie.com" in cli_src

    for asset in (ROOT / "web").glob("*.*"):
        if asset.suffix in {".html", ".css", ".js"}:
            txt = asset.read_text(encoding="utf-8")
            assert "\u2014" not in txt, f"U+2014 em dash found in {asset.name}"


def test_deep_astrophysics_kernels_u7_to_u10():
    from universe_map.physics import (
        astrometry_to_space_velocity_pc_yr,
        canonical_kirkwood_gaps,
        cmb_acoustic_scale,
        equilibrium_temp_k,
        habitable_zone_au,
        planck_radiance_norm,
        wien_peak_nm,
    )

    vx, vy, vz, vtot = astrometry_to_space_velocity_pc_yr(269.45207, 4.69339, 1.828, -801.55, 10362.39, -110.5)
    assert 140.0 < float(vtot) < 146.0  # Barnard's Star ~142.7 km/s
    gaps = canonical_kirkwood_gaps()
    assert 2.49 < gaps["3:1"] < 2.51
    assert 3.27 < gaps["2:1"] < 3.29
    assert 500.0 < wien_peak_nm(5772.0) < 504.0
    spec = planck_radiance_norm(np.linspace(100.0, 2200.0, 200), 5772.0)
    assert abs(float(np.max(spec)) - 1.0) < 1e-12
    assert 253.0 < equilibrium_temp_k(5772.0, 1.0, 1.0, 0.30) < 256.0
    rin, rout = habitable_zone_au(5772.0, 1.0)
    assert 0.95 < rin < 1.02 and 1.65 < rout < 1.75
    cmb = cmb_acoustic_scale(13905.806)
    assert 300.0 < cmb["delta_l_acoustic"] < 305.0
