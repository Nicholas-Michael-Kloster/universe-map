"""Deep Astrophysics Kernels: 3D Stellar Space Velocity, Kirkwood Resonances,
Planck Blackbody & Exoplanet Habitable Zones, and CMB Acoustic Multipole Scales.

All formulas are formally cross-checked in `proofs/verify_universe_math.py`
(SymPy Theorems U7-U10, zero symbolic residual).
"""

from __future__ import annotations

import math
from typing import Dict, Tuple

import numpy as np

# Exact IAU 2012 astrometric conversion constants
AU_KM = 149_597_870.7
JULIAN_YEAR_S = 31_557_600.0
PC_KM = AU_KM * (648_000.0 / math.pi)
# 1 mas/yr at 1 kpc (= 1 AU/yr) in km/s:
K_ASTROM_KM_S = AU_KM / JULIAN_YEAR_S  # 4.740470463533349 km/s
KM_S_TO_PC_YR = JULIAN_YEAR_S / PC_KM  # 1.022712165045695e-6 pc/yr per km/s

# Physical constants (CODATA 2018 exact SI)
H_PLANCK = 6.62607015e-34      # J s
C_LIGHT_M_S = 299_792_458.0    # m/s
K_BOLTZMANN = 1.380649e-23     # J/K
WIEN_B_NM_K = 2_897_771.955    # nm * K (exact hc / (k_B * x_Wien))
R_SUN_AU = 0.00465047          # Solar radius in AU
A_JUPITER_AU = 5.2044          # Jupiter mean semi-major axis (AU)
PLANCK18_R_S_MPC = 144.43      # Planck 2018 TT,TE,EE+lowE+lensing sound horizon r_* (Mpc)


def astrometry_to_space_velocity_pc_yr(
    ra_deg: np.ndarray | float,
    dec_deg: np.ndarray | float,
    dist_pc: np.ndarray | float,
    pmra_mas_yr: np.ndarray | float,
    pmdec_mas_yr: np.ndarray | float,
    rv_km_s: np.ndarray | float = 0.0,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Convert (ra, dec, dist_pc, pmra*, pmdec, rv) into exact 3D ICRS velocity (pc/yr).

    Note: Gaia DR3 `pmra` and Hipparcos `pmRA` already include the `cos(dec)` factor
    (`mu_alpha* = d(alpha)/dt * cos(dec)` in mas/yr).

    Returns `(vx_pc_yr, vy_pc_yr, vz_pc_yr, v_total_km_s)`.
    """
    ra = np.deg2rad(np.asarray(ra_deg, dtype=np.float64))
    dec = np.deg2rad(np.asarray(dec_deg, dtype=np.float64))
    d_pc = np.asarray(dist_pc, dtype=np.float64)
    pmra = np.asarray(pmra_mas_yr, dtype=np.float64)
    pmdec = np.asarray(pmdec_mas_yr, dtype=np.float64)
    rv = np.asarray(rv_km_s, dtype=np.float64)

    ra, dec, d_pc, pmra, pmdec, rv = np.broadcast_arrays(ra, dec, d_pc, pmra, pmdec, rv)

    # Tangential velocities in km/s: v_t = K * (d_pc / 1000) * mu_mas_yr
    v_ra_kms = K_ASTROM_KM_S * (d_pc * 1e-3) * pmra
    v_dec_kms = K_ASTROM_KM_S * (d_pc * 1e-3) * pmdec
    v_tot_kms = np.sqrt(rv**2 + v_ra_kms**2 + v_dec_kms**2)

    ca, sa = np.cos(ra), np.sin(ra)
    cd, sd = np.cos(dec), np.sin(dec)

    # Orthonormal local sky triad in ICRS:
    #   e_r   = ( cos(d)cos(a),  cos(d)sin(a), sin(d))
    #   e_ra  = (-sin(a),        cos(a),       0     )
    #   e_dec = (-sin(d)cos(a), -sin(d)sin(a), cos(d))
    vx_kms = rv * (cd * ca) + v_ra_kms * (-sa) + v_dec_kms * (-sd * ca)
    vy_kms = rv * (cd * sa) + v_ra_kms * (ca) + v_dec_kms * (-sd * sa)
    vz_kms = rv * sd + v_dec_kms * cd

    return (
        vx_kms * KM_S_TO_PC_YR,
        vy_kms * KM_S_TO_PC_YR,
        vz_kms * KM_S_TO_PC_YR,
        v_tot_kms,
    )


def kirkwood_resonance_au(p: int, q: int, a_jupiter: float = A_JUPITER_AU) -> float:
    """Exact Kepler Third Law semi-major axis `a_res = a_J * (q / p)^(2/3)` for p:q MMR with Jupiter."""
    if p <= 0 or q <= 0:
        raise ValueError("Resonance integers p, q must be positive")
    return float(a_jupiter * (q / p) ** (2.0 / 3.0))


def canonical_kirkwood_gaps() -> Dict[str, float]:
    """Canonical Main Belt Kirkwood gaps + Hilda/Trojan resonances (AU)."""
    return {
        "4:1": kirkwood_resonance_au(4, 1),
        "3:1": kirkwood_resonance_au(3, 1),
        "5:2": kirkwood_resonance_au(5, 2),
        "7:3": kirkwood_resonance_au(7, 3),
        "2:1": kirkwood_resonance_au(2, 1),
        "3:2 (Hilda)": kirkwood_resonance_au(3, 2),
        "1:1 (Trojans)": kirkwood_resonance_au(1, 1),
    }


def wien_peak_nm(teff_k: float) -> float:
    """Wien's displacement law peak emission wavelength (nm) for blackbody T_eff (K)."""
    t = max(100.0, float(teff_k))
    return WIEN_B_NM_K / t


def planck_radiance_norm(wavelength_nm: np.ndarray, teff_k: float) -> np.ndarray:
    """Normalized spectral radiance B_lambda(T) / B_lambda_max(T) in [0, 1]."""
    lam_m = np.asarray(wavelength_nm, dtype=np.float64) * 1e-9
    t = max(100.0, float(teff_k))
    x = np.clip((H_PLANCK * C_LIGHT_M_S) / (lam_m * K_BOLTZMANN * t), 1e-6, 700.0)
    b_lam = 1.0 / ((lam_m**5) * np.expm1(x))
    b_max = float(np.max(b_lam))
    return b_lam / b_max if b_max > 0 else np.zeros_like(b_lam)


def equilibrium_temp_k(st_teff_k: float, st_rad_rsun: float, a_au: float, bond_albedo: float = 0.30) -> float:
    """Stefan-Boltzmann planetary radiative equilibrium temperature (K)."""
    if st_teff_k <= 0 or st_rad_rsun <= 0 or a_au <= 0:
        return float("nan")
    r_star_au = st_rad_rsun * R_SUN_AU
    return float(st_teff_k * math.sqrt(r_star_au / (2.0 * a_au)) * ((1.0 - bond_albedo) ** 0.25))


def habitable_zone_au(st_teff_k: float, st_rad_rsun: float) -> Tuple[float, float]:
    """Conservative liquid-water habitable zone inner/outer edges (AU) from stellar luminosity."""
    lum_lsun = (st_rad_rsun**2) * ((st_teff_k / 5772.0) ** 4)
    if lum_lsun <= 0:
        return (float("nan"), float("nan"))
    # Kopparapu et al. (2013) moist-greenhouse (S_eff ~ 1.014) to maximum-greenhouse (S_eff ~ 0.344)
    return (math.sqrt(lum_lsun / 1.014), math.sqrt(lum_lsun / 0.344))


def cmb_acoustic_scale(d_m_mpc: float, r_s_mpc: float = PLANCK18_R_S_MPC) -> Dict[str, float]:
    """Compute acoustic angular scale theta_*, multipole spacing Delta_l, and 100*theta_*."""
    theta_rad = r_s_mpc / d_m_mpc
    delta_l = math.pi * d_m_mpc / r_s_mpc
    return {
        "r_s_mpc": r_s_mpc,
        "d_m_mpc": d_m_mpc,
        "theta_star_rad": theta_rad,
        "theta_star_deg": math.degrees(theta_rad),
        "hundred_theta_star": 100.0 * theta_rad,
        "delta_l_acoustic": delta_l,
    }
