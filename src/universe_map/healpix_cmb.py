"""Exact HEALPix projection for ESA Planck 2018 CMB FITS maps using astropy-healpix.

Reads ESA Planck PR3 SMICA FITS (RING or NESTED, NSIDE=2048, 50,331,648 pixels)
and projects temperature anisotropies (microKelvin) onto an equirectangular Galactic grid
with zero C-healpy build overhead.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict

import astropy.units as u
import numpy as np
from astropy.io import fits
from astropy_healpix import HEALPix
from PIL import Image


def project_planck_fits_to_equirect(
    fits_path: Path,
    out_png: Path,
    out_npy: Path,
    width: int = 1024,
    height: int = 512,
) -> Dict[str, Any]:
    """Read ESA Planck SMICA FITS (RING or NESTED) and project to equirectangular Galactic PNG + stats."""
    with fits.open(str(fits_path), memmap=True) as hdul:
        hdu = hdul[1]
        hdr = hdu.header
        nside = int(hdr.get("NSIDE", 2048))
        ordering = str(hdr.get("ORDERING", "RING")).strip().lower()
        order_key = "nested" if ordering.startswith("nest") else "ring"
        col_names = [c.name for c in hdu.columns]
        t_col = "I_STOKES" if "I_STOKES" in col_names else col_names[0]
        raw_t = np.asarray(hdu.data[t_col], dtype=np.float32).ravel()

    valid = raw_t[np.isfinite(raw_t) & (np.abs(raw_t) < 1e20)]
    rms_raw = float(np.std(valid[::97]))
    scale_to_uk = 1e6 if rms_raw < 0.01 else 1.0
    rms_uk = rms_raw * scale_to_uk

    hp = HEALPix(nside=nside, order=order_key)

    # Galactic equirectangular grid: l in [0, 360) deg, b in [+90, -90] deg
    u_lin = (np.arange(width, dtype=np.float64) + 0.5) / width
    v_lin = (np.arange(height, dtype=np.float64) + 0.5) / height
    l_deg = u_lin * 360.0
    b_deg = 90.0 - v_lin * 180.0
    ll, bb = np.meshgrid(l_deg, b_deg)

    pix = hp.lonlat_to_healpix(ll * u.deg, bb * u.deg)
    temp_uk = raw_t[pix].astype(np.float64) * scale_to_uk
    np.save(str(out_npy), temp_uk.astype(np.float32))

    # Perceptually calibrated Obsidian Optical Studio Planck colormap (+/- 300 uK)
    # Deep Blue (cold -300 uK) -> Midnight Slate (0 uK) -> Pink/Rose & Pearl-Gold (hot +300 uK)
    norm = np.clip((temp_uk + 300.0) / 600.0, 0.0, 1.0)
    stops_x = np.array([0.0, 0.25, 0.50, 0.75, 1.0])
    r_ch = np.interp(norm, stops_x, [6, 37, 18, 236, 252])
    g_ch = np.interp(norm, stops_x, [16, 99, 22, 72, 218])
    b_ch = np.interp(norm, stops_x, [56, 235, 34, 153, 210])
    rgb = np.stack([r_ch, g_ch, b_ch], axis=-1).astype(np.uint8)
    Image.fromarray(rgb, mode="RGB").save(str(out_png), optimize=True)

    return {
        "fits_file": fits_path.name,
        "nside": nside,
        "npix": int(len(raw_t)),
        "ordering": order_key.upper(),
        "column": t_col,
        "rms_uk": round(rms_uk, 3),
        "grid_width": width,
        "grid_height": height,
        "p05_uk": round(float(np.percentile(temp_uk, 5)), 2),
        "p95_uk": round(float(np.percentile(temp_uk, 95)), 2),
        "out_png": str(out_png),
        "out_npy": str(out_npy),
    }
