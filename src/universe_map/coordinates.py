"""Celestial coordinate transformations, unified log-radius mapping, and blackbody color.

Frames supported:
  - ICRS / J2000 equatorial spherical (ra_deg, dec_deg, dist_pc) -> Cartesian (x_icrs, y_icrs, z_icrs)
  - Galactic (l_deg, b_deg) via exact IAU / Hipparcos orthogonal rotation matrix R_GAL
  - Galactocentric Cartesian (x_gc, y_gc, z_gc) with R_0 = 8178 pc, z_sun = 20.8 pc
  - Supergalactic (sgl_deg, sgb_deg) via exact de Vaucouleurs orthogonal rotation matrix R_SGAL
  - Bijective continuous logarithmic radius projection u(r) = log10(1 + r / r_0) for 22-decade 3D WebGL
"""

from __future__ import annotations

import math
from typing import Tuple

import numpy as np

# Exact IAU / Hipparcos (1997) Galactic pole in ICRS J2000
ALPHA_G_DEG: float = 192.8594812065348
DELTA_G_DEG: float = 27.12825118085622
L_NCP_DEG: float = 122.9319185680026

# Exact de Vaucouleurs Supergalactic pole in Galactic coordinates
SG_L_NORTH_DEG: float = 47.37
SG_B_NORTH_DEG: float = 6.32
SG_LON_ASC_NODE_DEG: float = 137.37

# Gravity Collaboration (2019) / Bennett & Bovy (2019) Galactocentric solar position
R_SUN_PC: float = 8178.0
Z_SUN_PC: float = 20.8

# Reference scale r_0 = 1e-11 pc (~308.6 km, Earth-orbit resolution) for bijective log-sphere
LOG_R0_PC: float = 1.0e-11


def _build_icrs_to_galactic_matrix() -> np.ndarray:
    """Build exact 3x3 orthogonal rotation matrix R_GAL mapping ICRS unit vectors -> Galactic."""
    ag = math.radians(ALPHA_G_DEG)
    dg = math.radians(DELTA_G_DEG)
    ln = math.radians(L_NCP_DEG)

    # Standard Euler decomposition: R_z(pi - l_NCP) * R_y(pi/2 - delta_G) * R_z(alpha_G)
    # Using exact row construction from Galactic North Pole (z_G), Galactic Center (x_G), and y_G = z_G x x_G
    z_g = np.array([math.cos(dg) * math.cos(ag), math.cos(dg) * math.sin(ag), math.sin(dg)], dtype=np.float64)
    z_icrs = np.array([0.0, 0.0, 1.0], dtype=np.float64)
    # Ascending node of Galactic plane on ICRS equator: n = z_icrs x z_g / ||...||
    # Vector toward l = l_NCP lies in plane spanned by z_g and z_icrs
    proj_ncp = z_icrs - np.dot(z_icrs, z_g) * z_g
    e_ncp = proj_ncp / np.linalg.norm(proj_ncp)
    e_perp = np.cross(z_g, e_ncp)
    # Galactic center (l=0) is rotated by -l_NCP around z_g from e_ncp
    x_g = math.cos(ln) * e_ncp - math.sin(ln) * e_perp
    y_g = np.cross(z_g, x_g)
    return np.vstack([x_g, y_g, z_g])


def _build_galactic_to_supergalactic_matrix() -> np.ndarray:
    """Build exact 3x3 orthogonal rotation matrix R_SGAL mapping Galactic -> Supergalactic."""
    ln = math.radians(SG_L_NORTH_DEG)
    bn = math.radians(SG_B_NORTH_DEG)
    z_sg = np.array([math.cos(bn) * math.cos(ln), math.cos(bn) * math.sin(ln), math.sin(bn)], dtype=np.float64)
    # Supergalactic X-axis (SGL=0, SGB=0) lies at ascending node l = l_N + 90 deg, b = 0
    l0 = math.radians(SG_LON_ASC_NODE_DEG)
    x_sg = np.array([math.cos(l0), math.sin(l0), 0.0], dtype=np.float64)
    # Orthogonalize x_sg against z_sg (already perpendicular by construction: cos(90)=0)
    x_sg = x_sg - np.dot(x_sg, z_sg) * z_sg
    x_sg /= np.linalg.norm(x_sg)
    y_sg = np.cross(z_sg, x_sg)
    return np.vstack([x_sg, y_sg, z_sg])


R_ICRS_TO_GAL: np.ndarray = _build_icrs_to_galactic_matrix()
R_GAL_TO_SGAL: np.ndarray = _build_galactic_to_supergalactic_matrix()
R_ICRS_TO_SGAL: np.ndarray = R_GAL_TO_SGAL @ R_ICRS_TO_GAL


def spherical_to_cartesian(
    ra_deg: np.ndarray | float,
    dec_deg: np.ndarray | float,
    dist_pc: np.ndarray | float,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Convert spherical (ra_deg, dec_deg, dist_pc) to ICRS Cartesian (x, y, z) in parsecs."""
    ra = np.radians(ra_deg)
    dec = np.radians(dec_deg)
    r = np.asarray(dist_pc, dtype=np.float64)
    cos_d = np.cos(dec)
    x = r * cos_d * np.cos(ra)
    y = r * cos_d * np.sin(ra)
    z = r * np.sin(dec)
    return x, y, z


def icrs_to_galactic_xyz(
    x: np.ndarray | float, y: np.ndarray | float, z: np.ndarray | float
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Rotate ICRS Cartesian coordinates into Heliocentric Galactic Cartesian (x -> GC, y -> rotation, z -> NGP)."""
    xa, ya, za = np.broadcast_arrays(np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64), np.asarray(z, dtype=np.float64))
    shape = xa.shape
    pts = np.vstack([xa.ravel(), ya.ravel(), za.ravel()])
    gal = R_ICRS_TO_GAL @ pts
    return gal[0].reshape(shape), gal[1].reshape(shape), gal[2].reshape(shape)


def icrs_to_galactic_lb(
    ra_deg: np.ndarray | float, dec_deg: np.ndarray | float
) -> Tuple[np.ndarray, np.ndarray]:
    """Convert ICRS (ra_deg, dec_deg) to Galactic longitude l in [0, 360) and latitude b in [-90, 90]."""
    ux, uy, uz = spherical_to_cartesian(ra_deg, dec_deg, 1.0)
    gx, gy, gz = icrs_to_galactic_xyz(ux, uy, uz)
    l_deg = np.degrees(np.arctan2(gy, gx)) % 360.0
    b_deg = np.degrees(np.arcsin(np.clip(gz, -1.0, 1.0)))
    return l_deg, b_deg


def galactic_to_supergalactic_xyz(
    gx: np.ndarray | float, gy: np.ndarray | float, gz: np.ndarray | float
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Rotate Galactic Cartesian coordinates into Supergalactic Cartesian."""
    xa, ya, za = np.broadcast_arrays(np.asarray(gx, dtype=np.float64), np.asarray(gy, dtype=np.float64), np.asarray(gz, dtype=np.float64))
    shape = xa.shape
    pts = np.vstack([xa.ravel(), ya.ravel(), za.ravel()])
    sg = R_GAL_TO_SGAL @ pts
    return sg[0].reshape(shape), sg[1].reshape(shape), sg[2].reshape(shape)


def galactic_to_galactocentric_xyz(
    gx: np.ndarray, gy: np.ndarray, gz: np.ndarray
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Translate Heliocentric Galactic Cartesian (pc) to Galactocentric Cartesian (pc).

    Origin at Sagittarius A* (Galactic Center), Sun at (-R_0, 0, +z_sun).
    """
    return gx - R_SUN_PC, gy, gz + Z_SUN_PC


def log_compress_xyz(
    x_pc: np.ndarray, y_pc: np.ndarray, z_pc: np.ndarray, r0_pc: float = LOG_R0_PC
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Bijective continuous logarithmic radial mapping preserving exact unit directions.

    u(r) = log10(1 + r / r_0)
    Maps r in [0, 1.4e10 pc] smoothly into u in [0, 21.15] with zero singularities at origin.
    """
    r = np.sqrt(x_pc * x_pc + y_pc * y_pc + z_pc * z_pc)
    u = np.log10(1.0 + r / r0_pc)
    scale = np.where(r > 0.0, u / np.where(r > 0.0, r, 1.0), 0.0)
    return x_pc * scale, y_pc * scale, z_pc * scale


def bp_rp_to_teff_k(bp_rp: float) -> float:
    """Estimate stellar effective temperature T_eff (K) from Gaia BP-RP color (Mucciarelli+ 2021)."""
    if not math.isfinite(bp_rp):
        return 5778.0
    c = max(-0.5, min(4.5, float(bp_rp)))
    # Approximate Gaia BP-RP -> Johnson B-V -> Ballesteros (2012) T_eff
    bv = 0.72 * c - 0.04
    bv = max(-0.4, min(2.0, bv))
    return 4600.0 * (1.0 / (0.92 * bv + 1.7) + 1.0 / (0.92 * bv + 0.62))


def bv_to_teff_k(bv: float) -> float:
    """Ballesteros (2012) formula mapping Johnson B-V color index to T_eff (K)."""
    if not math.isfinite(bv):
        return 5778.0
    c = max(-0.4, min(2.0, float(bv)))
    return 4600.0 * (1.0 / (0.92 * c + 1.7) + 1.0 / (0.92 * c + 0.62))


def teff_to_rgb(teff_k: float) -> Tuple[int, int, int]:
    """Convert blackbody effective temperature (1000 K .. 40000 K) to perceptual sRGB (0..255)."""
    t = max(1000.0, min(40000.0, float(teff_k))) / 100.0
    if t <= 66.0:
        r = 255.0
        g = 99.4708025861 * math.log(max(t, 1.0)) - 161.1195681661
        b = 0.0 if t <= 19.0 else 138.5177312231 * math.log(t - 10.0) - 305.0447927307
    else:
        r = 329.698727446 * ((t - 60.0) ** -0.1332047592)
        g = 288.1221695283 * ((t - 60.0) ** -0.0755148492)
        b = 255.0
    return (
        int(max(0, min(255, round(r)))),
        int(max(0, min(255, round(g)))),
        int(max(0, min(255, round(b)))),
    )
