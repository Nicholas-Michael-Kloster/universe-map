"""Planck 2018 flat LambdaCDM cosmology, distance ladder, and survey completeness math.

Constants follow Planck Collaboration (2020, A&A 641, A6) TT,TE,EE+lowE+lensing+BAO:
  H0 = 67.66 km/s/Mpc
  Omega_m = 0.30966
  Omega_r = 9.15e-5 (photons + 3 massless-equivalent neutrino species at T_cmb = 2.7255 K)
  Omega_Lambda = 1.0 - Omega_m - Omega_r (flat spatial geometry, Omega_k = 0)
"""

from __future__ import annotations

import math
from typing import Tuple

import numpy as np
from scipy import integrate

# Exact SI / IAU astronomical constants
C_KM_S: float = 299792.458
PC_IN_METERS: float = 3.0856775814913673e16
AU_IN_METERS: float = 1.495978707e11
KM_IN_PC: float = PC_IN_METERS / 1000.0
AU_IN_PC: float = AU_IN_METERS / PC_IN_METERS  # ~4.848136811e-6 pc
LY_IN_PC: float = 1.0 / 3.2615637771674335
MPC_IN_PC: float = 1.0e6
GYR_IN_S: float = 3.15576e16
MPC_IN_KM: float = PC_IN_METERS * 1.0e3  # 3.08567758e19 km

# Planck 2018 flat LambdaCDM parameters
H0_PLANCK18: float = 67.66
OMEGA_M_PLANCK18: float = 0.30966
OMEGA_R_PLANCK18: float = 9.15e-5
OMEGA_L_PLANCK18: float = 1.0 - OMEGA_M_PLANCK18 - OMEGA_R_PLANCK18
T_CMB_K: float = 2.7255
Z_CMB_RECOMB: float = 1089.80
HUBBLE_DISTANCE_MPC: float = C_KM_S / H0_PLANCK18  # 4430.86695 Mpc
HUBBLE_TIME_GYR: float = (MPC_IN_KM / H0_PLANCK18) / GYR_IN_S  # ~14.452 Gyr


def e_of_z(
    z: float | np.ndarray,
    omega_m: float = OMEGA_M_PLANCK18,
    omega_r: float = OMEGA_R_PLANCK18,
    omega_l: float = OMEGA_L_PLANCK18,
) -> float | np.ndarray:
    """Dimensionless Hubble expansion rate E(z) = H(z) / H_0 for flat LambdaCDM."""
    zp1 = 1.0 + z
    return np.sqrt(omega_r * zp1**4 + omega_m * zp1**3 + omega_l)


def comoving_distance_mpc(
    z: float,
    h0: float = H0_PLANCK18,
    omega_m: float = OMEGA_M_PLANCK18,
    omega_r: float = OMEGA_R_PLANCK18,
) -> float:
    """Line-of-sight comoving distance D_C(z) in Mpc via Gauss-Kronrod quadrature."""
    if z <= 0.0:
        return 0.0
    omega_l = 1.0 - omega_m - omega_r
    dh = C_KM_S / h0
    val, _ = integrate.quad(
        lambda zp: 1.0 / math.sqrt(omega_r * (1.0 + zp) ** 4 + omega_m * (1.0 + zp) ** 3 + omega_l),
        0.0,
        float(z),
        epsabs=1e-12,
        epsrel=1e-12,
        limit=200,
    )
    return dh * val


def comoving_distance_mpc_vec(z_arr: np.ndarray) -> np.ndarray:
    """Fast vectorized Planck 2018 comoving distance D_C(z) using log-spaced spline table."""
    z = np.asarray(z_arr, dtype=np.float64)
    out = np.zeros_like(z)
    pos = z > 0.0
    if not np.any(pos):
        return out
    z_max = max(float(np.max(z[pos])) * 1.05, 12.0)
    # Dense Chebyshev-like log grid: exact to < 1e-6 relative error across z in [0, 1200]
    grid = np.concatenate(([0.0], np.geomspace(1e-6, z_max, 4096)))
    inv_e = 1.0 / e_of_z(grid)
    # Cumulative Simpson/trapezoidal quadrature on dense log grid
    dz = np.diff(grid)
    mid = 0.5 * (grid[:-1] + grid[1:])
    inv_e_mid = 1.0 / e_of_z(mid)
    # Simpson's rule on each sub-interval
    seg = (dz / 6.0) * (inv_e[:-1] + 4.0 * inv_e_mid + inv_e[1:])
    cum = np.concatenate(([0.0], np.cumsum(seg))) * HUBBLE_DISTANCE_MPC
    out[pos] = np.interp(z[pos], grid, cum)
    return out


def luminosity_distance_mpc(z: float) -> float:
    """Luminosity distance D_L(z) = (1 + z) D_C(z) in flat LambdaCDM (Mpc)."""
    return (1.0 + z) * comoving_distance_mpc(z)


def angular_diameter_distance_mpc(z: float) -> float:
    """Angular diameter distance D_A(z) = D_C(z) / (1 + z) in flat LambdaCDM (Mpc)."""
    return comoving_distance_mpc(z) / (1.0 + z) if z >= 0.0 else 0.0


def lookback_time_gyr(
    z: float,
    h0: float = H0_PLANCK18,
    omega_m: float = OMEGA_M_PLANCK18,
    omega_r: float = OMEGA_R_PLANCK18,
) -> float:
    """Cosmological lookback time t_L(z) in Gyr."""
    if z <= 0.0:
        return 0.0
    omega_l = 1.0 - omega_m - omega_r
    th = (MPC_IN_KM / h0) / GYR_IN_S
    val, _ = integrate.quad(
        lambda zp: 1.0
        / ((1.0 + zp) * math.sqrt(omega_r * (1.0 + zp) ** 4 + omega_m * (1.0 + zp) ** 3 + omega_l)),
        0.0,
        float(z),
        epsabs=1e-12,
        epsrel=1e-12,
        limit=200,
    )
    return th * val


def redshift_from_luminosity_distance_mpc(dl_mpc: float) -> float:
    """Invert flat LambdaCDM D_L(z) -> z using monotonic bisection (for GWOSC mergers)."""
    if dl_mpc <= 0.0:
        return 0.0
    lo, hi = 0.0, 20.0
    while luminosity_distance_mpc(hi) < dl_mpc and hi < 2000.0:
        hi *= 2.0
    for _ in range(64):
        mid = 0.5 * (lo + hi)
        if luminosity_distance_mpc(mid) < dl_mpc:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def velocity_km_s_to_redshift(v_km_s: float) -> float:
    """Convert optical heliocentric radial velocity v = c z (or relativistic) to redshift z."""
    if v_km_s <= 0.0:
        return 0.0
    # Standard optical convention in 2MRS / 6dFGS is cz = v_km_s
    return v_km_s / C_KM_S


def galactic_extinction_av(gal_b_deg: float, a0: float = 0.18) -> float:
    """Cosecant-law Milky Way dust extinction proxy A_V(b) in magnitudes (Zone of Avoidance)."""
    sin_b = max(abs(math.sin(math.radians(gal_b_deg))), math.sin(math.radians(1.5)))
    return min(a0 / sin_b, 8.0)


def parallax_uncertainty_diagnostics(
    parallax_mas: float, parallax_err_mas: float
) -> Tuple[float, float, str]:
    """Compute distance (pc), fractional error, and Lutz-Kelker / Bailer-Jones quality tier.

    Returns (distance_pc, rel_err, quality_tier).
    """
    if parallax_mas <= 0.0 or not math.isfinite(parallax_mas):
        return (float("nan"), float("inf"), "NON_POSITIVE_PARALLAX")
    dist_pc = 1000.0 / parallax_mas
    if parallax_err_mas <= 0.0 or not math.isfinite(parallax_err_mas):
        return (dist_pc, float("nan"), "UNREPORTED_ERROR")
    snr = parallax_mas / parallax_err_mas
    rel_err = 1.0 / snr
    if snr >= 10.0:
        tier = "GOLD_GEOMETRIC"
    elif snr >= 5.0:
        tier = "SILVER_GEOMETRIC"
    elif snr >= 2.0:
        tier = "NOISY_LUTZ_KELKER_BIAS"
    else:
        tier = "UNRELIABLE_PRIOR_DOMINATED"
    return (dist_pc, rel_err, tier)


def kloster_completeness_metrics(probs: list[float], tau: float = 0.12) -> dict[str, float]:
    """Exact operational metacognition metrics A_tau(p) and Phi_4(p) = (sum p_i^4)^(1/4)."""
    clean = [float(x) for x in probs if math.isfinite(x) and x > 0.0]
    s = sum(clean)
    if s <= 0.0:
        return {"a_tau": 0.0, "phi_4": 0.0, "shannon_h": 0.0}
    p = [x / s for x in clean]
    a_tau = float(sum(1 for x in p if x > tau))
    phi_4 = float(sum(x**4 for x in p) ** 0.25)
    shannon_h = float(-sum(x * math.log(x) for x in p if x > 0.0))
    return {"a_tau": a_tau, "phi_4": phi_4, "shannon_h": shannon_h}
