"""Orbital mechanics: SGP4 Earth-satellite propagation and Keplerian heliocentric propagation.

Supports:
  - CelesTrak OMM/GP JSON propagation via sgp4.omm.initialize -> TEME/ECI (x, y, z) km
  - Minor Planet Center asteroid/comet orbital elements -> Heliocentric ICRS (x, y, z) AU
  - Exact Newton-Raphson Kepler equation solver (|M - (E - e sin E)| < 1e-12 rad)
"""

from __future__ import annotations

import math
from typing import Any, Dict, Tuple

import numpy as np
from sgp4 import omm
from sgp4.api import Satrec, jday

EARTH_RADIUS_KM: float = 6378.137
# J2000 obliquity of the ecliptic (IAU 2006): 23 deg 26' 21.406"
OBLIQUITY_J2000_RAD: float = math.radians(23.43929111111111)
COS_EPS: float = math.cos(OBLIQUITY_J2000_RAD)
SIN_EPS: float = math.sin(OBLIQUITY_J2000_RAD)
# Gaussian gravitational constant k (rad/day)
K_GAUSS: float = 0.01720209895

# Deterministic reference epoch: 2026-12-31 00:00:00 UTC
DEFAULT_EPOCH_ISO: str = "2026-12-31T00:00:00Z"
DEFAULT_JD, DEFAULT_FR = jday(2026, 12, 31, 0, 0, 0.0)
DEFAULT_JD_FULL: float = DEFAULT_JD + DEFAULT_FR  # 2461405.5


def classify_earth_orbit(alt_km: float, ecc: float, period_min: float) -> str:
    """Classify Earth satellite orbital regime from altitude, eccentricity, and period."""
    if ecc >= 0.25:
        return "HEO"
    if alt_km < 2000.0:
        return "LEO"
    if 34500.0 <= alt_km <= 37000.0 and 1400.0 <= period_min <= 1470.0:
        return "GEO"
    if alt_km < 34500.0:
        return "MEO"
    return "SUPER_GEO"


def propagate_omm_satellite(
    rec: Dict[str, Any], jd: float = DEFAULT_JD, fr: float = DEFAULT_FR
) -> Dict[str, Any] | None:
    """Propagate a single CelesTrak OMM JSON record with SGP4 to (jd, fr) in TEME/ECI km."""
    try:
        sat = Satrec()
        omm.initialize(sat, rec)
        err, r_km, v_km_s = sat.sgp4(jd, fr)
        if err != 0 or not all(math.isfinite(c) for c in r_km):
            return None
        x_km, y_km, z_km = float(r_km[0]), float(r_km[1]), float(r_km[2])
        r_mag = math.sqrt(x_km * x_km + y_km * y_km + z_km * z_km)
        alt_km = r_mag - EARTH_RADIUS_KM
        if alt_km < 80.0 or alt_km > 500000.0:
            return None
        speed_km_s = math.sqrt(v_km_s[0] ** 2 + v_km_s[1] ** 2 + v_km_s[2] ** 2)
        mm = float(rec.get("MEAN_MOTION") or 15.0)
        period_min = 1440.0 / mm if mm > 0 else 0.0
        ecc = float(rec.get("ECCENTRICITY") or 0.0)
        inc = float(rec.get("INCLINATION") or 0.0)
        regime = classify_earth_orbit(alt_km, ecc, period_min)
        return {
            "norad_id": int(rec.get("NORAD_CAT_ID", 0)),
            "name": str(rec.get("OBJECT_NAME", "UNKNOWN")).strip(),
            "object_id": str(rec.get("OBJECT_ID", "")).strip(),
            "x_km": x_km,
            "y_km": y_km,
            "z_km": z_km,
            "r_km": r_mag,
            "alt_km": alt_km,
            "speed_km_s": speed_km_s,
            "inclination_deg": inc,
            "eccentricity": ecc,
            "period_min": period_min,
            "regime": regime,
        }
    except Exception:
        return None


def solve_kepler_elliptic(m_rad: np.ndarray, e: np.ndarray, iters: int = 10) -> np.ndarray:
    """Vectorized Newton-Raphson solver for Kepler's equation M = E - e sin(E)."""
    m_wrapped = (m_rad + np.pi) % (2.0 * np.pi) - np.pi
    E = np.where(e > 0.8, np.pi * np.sign(m_wrapped + 1e-15), m_wrapped + e * np.sin(m_wrapped))
    for _ in range(iters):
        f = E - e * np.sin(E) - m_wrapped
        fp = 1.0 - e * np.cos(E)
        dE = f / fp
        E = E - dE
        if float(np.max(np.abs(dE))) < 1e-12:
            break
    return E


def kepler_elements_to_icrs_au(
    a_au: np.ndarray,
    e: np.ndarray,
    i_deg: np.ndarray,
    node_deg: np.ndarray,
    peri_deg: np.ndarray,
    m0_deg: np.ndarray,
    epoch_jd: np.ndarray,
    target_jd: float = DEFAULT_JD_FULL,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Propagate elliptic heliocentric orbital elements to J2000 ICRS Cartesian (x, y, z) AU."""
    a = np.asarray(a_au, dtype=np.float64)
    ecc = np.asarray(e, dtype=np.float64)
    inc = np.radians(i_deg)
    om = np.radians(node_deg)
    w = np.radians(peri_deg)
    m0 = np.radians(m0_deg)
    dt = float(target_jd) - np.asarray(epoch_jd, dtype=np.float64)

    # Mean motion n = k / a^(3/2) rad/day
    n_rad_day = K_GAUSS / np.power(np.maximum(a, 1e-6), 1.5)
    M = m0 + n_rad_day * dt
    E = solve_kepler_elliptic(M, ecc)

    cos_E = np.cos(E)
    sin_E = np.sin(E)
    xp = a * (cos_E - ecc)
    yp = a * np.sqrt(np.maximum(1.0 - ecc * ecc, 0.0)) * sin_E

    cos_om, sin_om = np.cos(om), np.sin(om)
    cos_w, sin_w = np.cos(w), np.sin(w)
    cos_i, sin_i = np.cos(inc), np.sin(inc)

    Px = cos_om * cos_w - sin_om * sin_w * cos_i
    Py = sin_om * cos_w + cos_om * sin_w * cos_i
    Pz = sin_w * sin_i

    Qx = -cos_om * sin_w - sin_om * cos_w * cos_i
    Qy = -sin_om * sin_w + cos_om * cos_w * cos_i
    Qz = cos_w * sin_i

    # Heliocentric ecliptic J2000
    xe = Px * xp + Qx * yp
    ye = Py * xp + Qy * yp
    ze = Pz * xp + Qz * yp

    # Rotate ecliptic -> equatorial ICRS by +obliquity around X-axis
    x_eq = xe
    y_eq = ye * COS_EPS - ze * SIN_EPS
    z_eq = ye * SIN_EPS + ze * COS_EPS
    return x_eq, y_eq, z_eq
