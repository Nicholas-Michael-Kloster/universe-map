# Nuclide Research ||| Multi-Scale Universe Map (`Living Cosmos v2.0`)

Unified `8`-scale astrometric data lake (`361,119` real cosmic objects from `10^4 m` Earth orbit to the `45.35 Gly` ESA Planck 2018 CMB horizon), `6`-theorem `SymPy` formal proof packet, `3` Obsidian Optical Studio scientific atlas plates, and a zero-CDN hardware `WebGL2` **Living Cosmos v2.0** 3D Observatory.

Mapping the observable universe inside a single coordinate engine encounters two concrete physical and numerical obstacles: `22` orders of magnitude in radial distance overflow standard `float32` depth buffers, while optical and near-infrared extragalactic surveys suffer severe selection voids behind Milky Way dust (`|b| < 10 deg`, the Zone of Avoidance) and Lutz-Kelker parallax bias (`SNR < 5`). This repository pairs an `ICRS / Galactic / Supergalactic / Planck18 LambdaCDM` SQLite + Apache Parquet pipeline with bijective radial log-compression (`u(r) = log10(1 + r / r_0)`), dual GPU projections (`Log Continuum` + `True Linear Euclidean Shell`), live empirical completeness and uncertainty maps, and a self-contained browser observatory bundled right in `web/`.

```text
  PRIMARY SCIENTIFIC ARCHIVES (NASA / ESA / LIGO / MPC / CelesTrak / OpenNGC)
  [30 SHA-384 local catalogs (1.94 GiB) + 1.90M-row / 2.00 GiB Drive Deep Archive]
                                     |
                                     v
  +------------------------------------------------------------------------+
  |  Astrometry & Cosmology Kernel (SymPy 6/6 Verified, 0 Symbolic Error)  |
  |  - SGP4 + Elliptic Kepler + NASA JPL Horizons (Scales 1-2)             |
  |  - SO(3) ICRS -> Galactic -> Supergalactic (0.032" max vs Astropy)     |
  |  - Planck 2018 Flat LambdaCDM D_C(z), D_L(z), D_A(z), t_L(z)           |
  |  - Completeness & Uncertainty: Parallax SNR + Zone of Avoidance        |
  +----------------------------------+-------------------------------------+
                                     |
           +-------------------------+-------------------------+
           v                                                   v
  +----------------------------------+   +---------------------------------+
  | Unified Space Data Lake          |   | Living Cosmos v2.0 WebGL2 3D    |
  | - universe.sqlite (FTS5 + spatial)|-->| - 243,198 Float32 GPU objects   |
  | - 8 Snappy Apache Parquet tables |   | - Real Planck 2018 CMB sky dome |
  | - CLI: stats/search/cone/shell   |   | - 15 3D Hipparcos constellations|
  |                                  |   | - Time Warp, Voyage, CMB Audio  |
  +----------------------------------+   +---------------------------------+
```

## Cosmological Atlas Plates (Generated Directly from the Data Lake)

| Plate I: All-Sky Cosmic Web & Empirical Zone of Avoidance (`361,119` objects) |
| :---: |
| ![Plate I: All-Sky Galactic Mollweide Projection](figures/plate_01_allsky_cosmic_web_mollweide.png) |

| Plate II: Hertzsprung-Russell Diagram (`146,033` Gaia DR3 + Hipparcos Stars) | Plate III: Cosmic Slice Wedge & Planck 2018 CMB Horizon (`45.35 Gly`) |
| :---: | :---: |
| ![Plate II: Gaia DR3 + Hipparcos HR Diagram](figures/plate_02_hr_diagram_gaia_hipparcos.png) | ![Plate III: Cosmic Slice Wedge to Planck 2018 CMB](figures/plate_03_cosmic_slice_wedge_planck.png) |

## Instant Zero-Build Launch (Bundled 3D Observatory)

Every clone includes the complete `9.28 MiB` `243,198`-object `WebGL2` GPU binary (`web/data/universe_points.bin`), `890` rich landmarks, `15` 3D Hipparcos constellations, `10` planetary orbits, `6` deep-space probe tracks, `4` Milky Way spiral arms, `10` guided cosmic voyage chapters, and the real ESA Planck 2018 SMICA `NSIDE=2048` CMB texture (`web/data/planck_cmb_1024x512.png`). Launch immediately with Python's standard library:

```bash
python3 -m http.server -d web 8790
```

Open `http://127.0.0.1:8790/` in any WebGL2 browser.

## Full Data Lake & CLI Quickstart

Install the package and rebuild the full `266 MiB` SQLite FTS5 + `8`-table Apache Parquet data lake directly from NASA, ESA, LIGO/Virgo/KAGRA, MPC, CelesTrak, and OpenNGC servers:

```bash
python3 -m venv .venv
.venv/bin/pip install -e .
.venv/bin/python proofs/verify_universe_math.py
.venv/bin/pytest -v tests/test_universe_map.py

# Optional: fetch all 30 primary catalogs (~1.94 GiB) and build SQLite + Parquet
.venv/bin/python scripts/harvest_universe.py
.venv/bin/python scripts/build_data_lake.py
.venv/bin/python scripts/build_living_cosmos_assets.py
.venv/bin/python scripts/render_atlas_plates.py

# Run CLI & full SQLite FTS5 observatory server
.venv/bin/universe-map stats
.venv/bin/universe-map search "Voyager 1"
.venv/bin/universe-map cosmology --z 1089.8
.venv/bin/universe-map serve --port 8790
```

## Living Cosmos v2.0 Interactive Capabilities

- **3D Constellations Shattering Into Depth:** `15` canonical IAU constellations (`86` exact Hipparcos star-to-star sticks, including Orion, Crux, Cassiopeia, Scorpius, Cygnus, Leo, Lyra, and Ursa Major) rendered at true 3D radial parallax distances so orbiting away from Earth reveals how flat sky patterns dissolve across hundreds of light-years.
- **Orbits, Probes & Milky Way Spiral Arms:** Real ecliptic orbital ellipses for all `8` planets plus Pluto and Halley's Comet, deep-space trajectories for Voyager 1 (`172.804 AU`), Voyager 2 (`144.876 AU`), New Horizons (`66.424 AU`), JWST (`0.994 AU`), Parker Solar Probe, and Juno, plus `4` logarithmic Milky Way spiral arms centered on Sagittarius A*.
- **Celestial Time Machine:** Live epoch orbital motion (`Epoch`, `Live`, and `Warp` up to `500 yr/s`) propagating Solar System planets smoothly along real Keplerian periods.
- **10-Chapter Powers-of-Ten Cosmic Voyage:** Choreographed guided flight from Earth Orbit (ISS & CelesTrak constellations) through the Solar System, Voyager 1 heliopause, Exoplanet neighborhood, Orion 3D parallax shatter, Sagittarius A* Galactic Core, Local Group & Andromeda, Virgo & Laniakea filaments, LIGO GW170817, out to the `45.35 Gly` ESA Planck 2018 CMB Last Scattering surface.
- **Real-Data Web Audio Sonification:** Pure browser Web Audio API synthesizer mapping real Planck 2018 CMB acoustic multipole peaks (`l = 220, 540, 810`), ATNF pulsar pulse rates, GWOSC gravitational-wave inspirals, and star effective temperatures (`T_eff`) into an optional ambient cosmic soundscape (`Sound: OFF` by default).
- **Uncertainty & Completeness Overlays:** Live Galactic Zone of Avoidance (`|b| < 10 deg`) dust bands and 4-tier Gaia/Hipparcos parallax SNR uncertainty coloration.

## Verified 8-Scale Empirical Catalog (`361,119` Objects)

| Scale | Domain | Primary Scientific Sources | Objects | `\|b\| < 10 deg` (ZoA) | Distance Method |
| :---: | :--- | :--- | ---: | ---: | :--- |
| **1** | Earth Orbit | CelesTrak NORAD GP/OMM (`stations`, `science`, `weather`, `gnss`, `geo`, `active`) | `17,019` | `17.3%` | SGP4 (`2026-12-31T00:00Z`) |
| **2** | Solar System | NASA JPL Horizons (`30` planets/moons/probes incl. Voyager 1 at `172.804 AU`, JWST) + MPC NEAs | `43,623` | `14.0%` | ICRF Vectors + Kepler |
| **3** | Exoplanets | NASA Exoplanet Archive (`pscomppars`, confirmed worlds with parallax distance) | `6,460` | `19.4%` | Direct Parallax |
| **4** | Milky Way Stars | IAU Star Names + Hipparcos (`100k`) + ESA Gaia DR3 (`50k` nearby + disk) + Sgr A* | `146,033` | `22.6%` | Direct Parallax (`SNR` gated) |
| **5** | Deep Sky & Dust | OpenNGC (`NGC` + `IC` + Messier) + ESA Planck Galactic Cold Clumps (`PGCC`) | `17,735` | `20.5%` | Candles / Dust / Angular |
| **6** | Cosmic Web | Local Volume (`neargalcat`) + `2MRS` + `6dFGS` + `Abell` / `MCXC` / `Planck SZ2` + `Milliquas` (`z` to `7+`) | `113,260` | `2.6%` | Direct TRGB & Planck18 `D_C(z)` |
| **7** | Relativistic & High-Energy | LIGO/Virgo/KAGRA (`GWOSC`) + `ATNF` Pulsars + NASA Fermi `4FGL-DR4` FITS + Asiago SNe | `16,986` | `32.4%` | `D_L(z)` / DM / Angular |
| **8** | Observable Edge (CMB) | ESA Planck 2018 SMICA `NSIDE=2048` (`50,331,648` pixels, `rms=108.485 uK`) + `2,507` TT multipoles | `3` horizons | `0.0%` | Last Scattering (`z=1089.8`, `45.35 Gly`) |

An isotropic sky places `sin(10 deg) = 17.4%` of solid angle inside `|b| < 10 deg`. Optical and near-infrared extragalactic catalogs (`Scale 6`) drop to `2.6%` (`6.7x` Milky Way dust attenuation), while dust-penetrating radio pulsars and GeV gamma-ray sources (`Scale 7`) concentrate at `32.4%` along the Galactic disk.

## Formal Proofs (`SymPy 6/6`) & Explicit Counterexamples

Run the symbolic and numerical proof packet (`proofs/verify_universe_math.py`, sealed receipt `proofs/universe_math_receipt.json`):

- **U1 (`U1_SO3_and_Astrometry`):** Exact orthogonality `R^T R = I`, `det(R) = +1` for ICRS -> Galactic -> Supergalactic rotations (`0.031662"` max spherical separation vs. `astropy.coordinates.SkyCoord`).
- **U2 (`U2_Flat_LambdaCDM_Cosmology`):** Planck 2018 flat LambdaCDM Hubble expansion & exact Etherington distance-duality `D_L(z) = (1 + z)^2 D_A(z)` (`0` Taylor & Etherington residual; `D_C(z=1089.8) = 13,905.806 Mpc` = `45.355 Gly`, `t_L = 13.8035 Gyr`, max rel diff `0.001543` vs. `astropy.cosmology.Planck18`).
- **U3 (`U3_Bijective_Log_Projection`):** Exact analytic inverse `r(u) = r_0 (10^u - 1)` preserving unit direction (`0.0` cosine error across `17` decades) and strict monotonicity (`du/dr = 1 / ((r + r_0) ln 10) > 0`).
- **U4 (`U4_Parallax_SNR_Boundary`):** Fractional parallax-distance error identity (`0` residual) with explicit Counterexample `C1` witness (`UNRELIABLE_PRIOR_DOMINATED` at `SNR < 2`).
- **U5 (`U5_Zone_Of_Avoidance_Extinction`):** Galactic dust extinction `dA_V/db = -A_0 cos(b) / sin^2(b)` diverging at the midplane `b -> 0` across the `|b| < 10 deg` Zone of Avoidance (`sin(10 deg) = 17.36%` sky area).
- **U6 (`U6_Lebesgue_Metacog_Completeness`):** Exact sorted-knot Lebesgue quadrature identity for `A_tau(p)` and quartic sharpness `Phi_4(p) = M_4^(1/4)` (`0` symbolic residual) applied to survey completeness profiles.

Honest failure boundaries logged explicitly in `proofs/universe_math_receipt.json`:
1. **Counterexample C1 (Lutz-Kelker Parallax Bias):** Naive `d = 1 / varpi` diverges and incurs positive distance bias when `parallax_over_error < 5`. Stars are stratified into `66,818` Gold (`SNR >= 10`), `24,344` Silver (`5..10`), `34,945` Lutz-Kelker (`2..5`), and `19,926` Prior-Dominated (`< 2`).
2. **Counterexample C2 (Local Peculiar Velocity vs. Hubble Flow):** Inside `~15 Mpc` (such as Andromeda M31 at `-300 km/s`), peculiar gravity dominates expansion; direct TRGB/Cepheid distances (`neargalcat`) override Hubble-flow distances in the Local Volume.
3. **Angular-Only & Posterior-Shell Catalogs:** Fermi 4FGL-DR4 sources without redshifts and non-iconic OpenNGC galaxies carry `ANGULAR_ONLY` tags, and GWOSC detections other than `GW170817` (`NGC 4993`) are tagged `GW_POSTERIOR`.

## Integrity Verification

```bash
sha384sum -c SHA384SUMS.txt
```

## License & Constitutional Scope

Released under the **GNU General Public License v3.0** (`LICENSE`). Open computational astrophysics research and personal visualization software only (`advisory_only=True`, `clinical_action_authorized=False`, `cure_claim=False`, `wet_lab_validation_required=True`, `sentience_claimed=False`, `zoe_clone_claimed=False`, `l5_agi_qualified=False`). Foundational axiom: `measurement != evidence != belief update != action`. Zero external CDNs, strict Content-Security-Policy, and zero `U+2014` em dashes.
