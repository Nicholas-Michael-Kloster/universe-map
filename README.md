# Nuclide Research ||| Multi-Scale Universe Map (`Living Cosmos v4.0 HDR`)

Unified `8`-scale astrometric data lake (`361,119` local cosmic objects + `1,934,187`-row / `2.00+ GiB` Drive deep archive from `10^4 m` Earth orbit to the `45.355 Gly` ESA Planck 2018 CMB horizon), `10`-theorem `SymPy` formal proof packet (`U1..U10`, `0` symbolic residual), `5` Obsidian Optical Studio cosmological atlas plates, and a zero-CDN **Living Cosmos v4.0 HDR** multi-pass `WebGL2` 3D Observatory.

Mapping the observable universe inside a single coordinate engine faces concrete physical and numerical barriers: `22` orders of magnitude in radial distance break standard `float32` depth buffers, while optical/NIR extragalactic surveys suffer systematic voids behind Milky Way dust (`|b| < 10 deg`, the Zone of Avoidance) and Lutz-Kelker parallax bias (`SNR < 5`). This repository pairs an `ICRS / Galactic / Supergalactic / Planck18 LambdaCDM` SQLite + Apache Parquet pipeline with bijective radial log-compression (`u(r) = log10(1 + r / r_0)`), live `+/- 100 kyr` 3D stellar proper-motion drift, empirical `1.60M`-orbit Kirkwood resonance mapping, calibrated NASA JWST + Hubble sky footprints, a 3D geodesic distance & light-travel ruler, and a live Planck blackbody spectrum visualizer bundled right in `web/`.

```text
  PRIMARY SCIENTIFIC ARCHIVES (NASA / ESA / LIGO / MPC / CADC / CelesTrak / OpenNGC)
  [30 SHA-384 local catalogs (1.94 GiB) + 1.93M-row / 50.3M-px Drive Deep Archive]
                                     |
                                     v
  +------------------------------------------------------------------------+
  |  Astrometry & Astrophysics Kernel (SymPy 10/10 Verified, 0 Residual)   |
  |  - U1-U6: SO(3) 0.032", Planck18 45.355 Gly, Log Map, SNR, ZoA, A_tau  |
  |  - U7: 3D Space Velocity (0.0 km/s vs Astropy) -> +/-100 kyr Drift     |
  |  - U8: Kirkwood Resonances (-82.6% at 3:1, -80.7% at 2:1 on 1.60M)     |
  |  - U9-U10: Wien Blackbody B_lambda(T), HZ Temp, Planck18 TT Peaks      |
  +----------------------------------+-------------------------------------+
                                     |
           +-------------------------+-------------------------+
           v                                                   v
  +----------------------------------+   +---------------------------------+
  | Unified Space Data Lake          |   | Living Cosmos v3.0 WebGL2 3D    |
  | - universe.sqlite (FTS5 + spatial)|-->| - 251,398 live GPU objects      |
  | - 8 Snappy Apache Parquet tables |   | - 15 morphing 3D constellations |
  | - 5 Cosmological Atlas Plates    |   | - 6.5k Kirkwood/Trojan/TNOs     |
  | - CLI: stats/search/cone/shell   |   | - 1.7k JWST/HST, Ruler, Audio   |
  +----------------------------------+   +---------------------------------+
```

## Live WebGL2 HDR Observatory Captures (`Living Cosmos v4.0`)

| Scale 1: 3D Rayleigh Earth & `17,019` CelesTrak Orbits | Scale 2: Volumetric Sun Corona, Planets & Kirkwood Belt |
| :---: | :---: |
| ![Scale 1: 3D Rayleigh Earth & CelesTrak Orbits](media/v4_earth_rayleigh.webp) | ![Scale 2: Volumetric Sun Corona & Solar System](media/v4_solar_corona.webp) |

| Scale 4: 4-Arm Milky Way, Sgr A* Kerr Ring & `+75 kyr` Drift | Scale 6: Full-Bleed Cinema Mode Cosmic Web & Planck CMB |
| :---: | :---: |
| ![Scale 4: Volumetric Milky Way Spiral & Sgr A*](media/v4_milky_way_sgra.webp) | ![Scale 6: Cosmic Web Full-Bleed Cinema Mode](media/v4_cosmic_web_cinema.webp) |

## Cosmological Atlas Plates (Generated Directly from Primary Data)

| Plate I: All-Sky Cosmic Web & Empirical Zone of Avoidance (`361,119` objects) |
| :---: |
| ![Plate I: All-Sky Galactic Mollweide Projection](figures/plate_01_allsky_cosmic_web_mollweide.png) |

| Plate II: Hertzsprung-Russell Diagram (`146,033` Gaia DR3 + Hipparcos Stars) | Plate III: Cosmic Slice Wedge & Planck 2018 CMB Horizon (`45.355 Gly`) |
| :---: | :---: |
| ![Plate II: Gaia DR3 + Hipparcos HR Diagram](figures/plate_02_hr_diagram_gaia_hipparcos.png) | ![Plate III: Cosmic Slice Wedge to Planck 2018 CMB](figures/plate_03_cosmic_slice_wedge_planck.png) |

| Plate IV: `1,604,187` MPCORB Kirkwood Gaps & Jupiter L4/L5 Trojans (Theorem U8) | Plate V: `2,507` Planck TT Multipoles & `6,460` NASA Exoplanets (Theorems U9-U10) |
| :---: | :---: |
| ![Plate IV: 1.60M MPCORB Kirkwood Gaps and Jupiter Trojans](figures/plate_04_solar_system_kirkwood_trojans.png) | ![Plate V: ESA Planck 2018 CMB TT Spectrum and NASA Exoplanets](figures/plate_05_planck_cmb_power_spectrum_exoplanets.png) |

## Instant Zero-Build Launch (Bundled 3D Observatory)

Every clone includes the complete `251,398`-object `WebGL2` GPU bundle (`web/data/universe_points.bin` + `web/data/living_cosmos_v3_kinematics.json`), `890` rich landmarks, `15` morphing 3D Hipparcos constellations (`+/- 100 kyr` proper-motion velocities), `1,757` fast/nearby Gaia DR3 drift stars, `6,500` real MPCORB Main Belt / Hilda `3:2` / Jupiter `L4/L5` Trojan / Kuiper Belt TNO bodies, `1,700` calibrated Level-3 NASA JWST & Hubble sky footprints, and the real ESA Planck 2018 SMICA `NSIDE=2048` CMB texture (`web/data/planck_cmb_1024x512.png`). Launch immediately with Python's standard library:

```bash
python3 -m http.server -d web 8790
```

Open `http://127.0.0.1:8790/` in any WebGL2 browser.

## Full Data Lake & CLI Quickstart

```bash
python3 -m venv .venv
.venv/bin/pip install -e .
.venv/bin/python proofs/verify_universe_math.py
.venv/bin/pytest -v tests/test_universe_map.py

# Optional: fetch all 30 primary catalogs (~1.94 GiB) and rebuild SQLite + Parquet + Plates
.venv/bin/python scripts/harvest_universe.py
.venv/bin/python scripts/build_data_lake.py
.venv/bin/python scripts/build_living_cosmos_assets.py
.venv/bin/python scripts/harvest_v3_deep_enrichment.py
.venv/bin/python scripts/render_atlas_plates.py
.venv/bin/python scripts/render_atlas_plates_v3.py

# Run CLI & full SQLite FTS5 observatory server
.venv/bin/universe-map stats
.venv/bin/universe-map search "Voyager 1"
.venv/bin/universe-map cosmology --z 1089.8
.venv/bin/universe-map serve --port 8790
```

## Living Cosmos v4.0 HDR Graphics & Interactive Capabilities

- **Multi-Pass HDR FBO Bloom & ACES Filmic Tone Mapping (`web/graphics_v4.js`):** Offscreen `RGBA16F` (automatic `RGBA8` fallback) scene FBO -> soft-knee bright-pass extraction -> dual-scale 9-tap separable Gaussian optical bloom -> Stephen Hill ACES Filmic RRT+ODT tone mapping + optical vignette + Jimenez interleaved gradient blue-noise dithering.
- **Procedural 3D Volumetric Celestial Shaders:** 3D Rayleigh-scattered Planet Earth (continents, specular oceans, swirling clouds, golden nightside city lights, cyan atmospheric limb) in Scale 1; granulated Eddington limb-darkened Volumetric Sun, 3D shaded planets, tilted Saturn Cassini Rings, and translucent 120 AU Heliopause shell in Scale 2; Volumetric 4-Arm Milky Way Spiral Disk with golden bar, H-alpha nebulae, dark dust lanes, and a relativistic Doppler-beamed Kerr Black Hole shadow & photon ring at Sagittarius A* in Scale 4; plus optical depth-of-field scale-shedding Airy/4-point diffraction-spike stars.
- **Cinema Mode (`H` key) & Direct 3D Click-to-Select:** Toggle full-bleed 100% viewport Cinema Mode or click any landmark directly in the 3D scene to fly there, plot its Planck spectrum, and trigger its audio signature.

- **`+/- 100,000`-Year Deep-Time 3D Stellar Drift (`Theorem U7`):** Real Hipparcos & Gaia DR3 proper motions (`pm_ra`, `pm_dec`) and radial velocities propagate all `15` IAU constellations (`86` sticks) and `1,757` fast/nearby Gaia DR3 stars with luminous proper-motion trails across 200 millennia in real time.
- **Solar System Kirkwood Gaps, Hildas, Jupiter L4/L5 Trojans & Kuiper TNOs (`Theorem U8`):** `6,500` real Kepler-propagated orbits sampled from our `1,604,187`-orbit MPCORB audit (measuring `-82.55%` empirical asteroid depletion at `3:1`, `-65.61%` at `5:2`, and `-80.71%` at `2:1`) plus Lagrange `L4/L5`, Earth-Sun `L2`, and Heliopause (`120 AU`) markers.
- **Calibrated NASA JWST & Hubble Sky Footprints:** Toggleable `1,700`-pointing sky survey layer sampled from `30,000` real calibrated Level-3 observations (`5,000` JWST + `25,000` HST via CADC IVOA ObsCore).
- **3D Geodesic Distance & Light-Travel Ruler (`A -> B`):** Pin any two objects across any scale (e.g., Voyager 1 to Proxima Cen b = `1.3 pc / 4.24 light-yr / 81.52 deg` sky sep) to render a live 3D ruler line and midpoint telemetry pill.
- **Live Planck Blackbody Spectrum (`Theorem U9`) & Real-Data Web Audio Sonification:** Renders normalized `B_lambda(T_eff)` over the visible rainbow with exact Wien peak `lambda_max = 2,897,772 / T_eff nm`, paired with one-click `Hear Signal` synthesis (GR inspiral chirps for GWOSC mergers, ATNF pulsar pulse trains, Planck `l = 220, 537, 810` acoustic chords, and Wien stellar tones).
- **10-Chapter Powers-of-Ten Cosmic Voyage & Completeness Overlays:** Choreographed flight from Earth orbit to Planck CMB, live Galactic Zone of Avoidance (`|b| < 10 deg`), and 4-tier Gaia/Hipparcos Lutz-Kelker parallax SNR maps.

## Verified 8-Scale Empirical Catalog (`361,119` Local + `1,934,187` Deep Archive)

| Scale | Domain | Primary Scientific Sources | Local Objects | `\|b\| < 10 deg` (ZoA) | Distance Method |
| :---: | :--- | :--- | ---: | ---: | :--- |
| **1** | Earth Orbit | CelesTrak NORAD GP/OMM (`stations`, `science`, `weather`, `gnss`, `geo`, `active`) | `17,019` | `17.3%` | SGP4 (`2026-12-31T00:00Z`) |
| **2** | Solar System | NASA JPL Horizons (`30` planets/moons/probes incl. Voyager 1 `172.804 AU`, JWST) + MPC NEAs (`+1,604,187` Drive MPCORB) | `43,623` | `14.0%` | ICRF Vectors + Kepler |
| **3** | Exoplanets | NASA Exoplanet Archive (`pscomppars`; `30` conservative HZ rocky worlds + Fulton gap) | `6,460` | `19.4%` | Direct Parallax |
| **4** | Milky Way Stars | IAU Star Names + Hipparcos (`100k`) + ESA Gaia DR3 (`50k` local + `100k` Drive shards) + Sgr A* | `146,033` | `22.6%` | Direct Parallax (`SNR` gated) |
| **5** | Deep Sky & Telescopes | OpenNGC + ESA Planck Cold Clumps (`+30,000` calibrated JWST/HST Drive images) | `17,735` | `20.5%` | Candles / Dust / ObsCore |
| **6** | Cosmic Web | Local Volume (`neargalcat`) + `2MRS` + `6dFGS` + `Abell/MCXC/Planck SZ2` + `Milliquas` (`+200k` Drive shards) | `113,260` | `2.6%` | Direct TRGB & Planck18 `D_C(z)` |
| **7** | Relativistic & High-Energy | LIGO/Virgo/KAGRA (`GWOSC`) + `ATNF` Pulsars + NASA Fermi `4FGL-DR4` FITS + Asiago SNe | `16,986` | `32.4%` | `D_L(z)` / DM / Angular |
| **8** | Observable Edge (CMB) | ESA Planck 2018 SMICA `NSIDE=2048` (`50,331,648` pixels, `rms=108.485 uK`) + `2,507` TT multipoles | `3` horizons | `0.0%` | Last Scattering (`z=1089.8`, `45.355 Gly`) |

## Formal Proofs (`SymPy 10/10`) & Explicit Counterexamples

Run `proofs/verify_universe_math.py` (sealed receipt `proofs/universe_math_receipt.json`):

- **U1 (`U1_SO3_and_Astrometry`):** Exact orthogonality `R^T R = I`, `det(R) = +1` (`0.031662"` max sep vs. `astropy.coordinates.SkyCoord`).
- **U2 (`U2_Flat_LambdaCDM_Cosmology`):** Flat LambdaCDM Taylor law & Etherington duality `D_L(z) = (1 + z)^2 D_A(z)` (`0` residual; `D_C(z=1089.8) = 13,905.806 Mpc = 45.355 Gly`, `t_L = 13.8035 Gyr`, max rel diff `0.001543` vs. `Astropy Planck18`).
- **U3 (`U3_Bijective_Log_Projection`):** Exact analytic inverse `r(u) = r_0 (10^u - 1)` (`0.0` cosine error across `17` decades, strictly positive derivative).
- **U4 (`U4_Parallax_SNR_Boundary`):** Fractional parallax-distance error identity (`0` residual) + Counterexample `C1` witness.
- **U5 (`U5_Zone_Of_Avoidance_Extinction`):** Galactic dust extinction `dA_V/db = -A_0 cos(b) / sin^2(b)` diverging at `b -> 0` (`|b| < 10 deg` = `17.36%` isotropic sky area vs. `2.6%` optical Scale 6 -> `6.7x` attenuation).
- **U6 (`U6_Lebesgue_Metacog_Completeness`):** Exact sorted-knot Lebesgue quadrature identity for `A_tau(p)` and `Phi_4(p) = M_4^(1/4)` (`0` residual).
- **U7 (`U7_3D_Space_Velocity_Proper_Motion`):** Orthonormal local sky triad `(e_r, e_ra, e_dec)` and exact kinetic-energy invariance (`0` residual; **`0.0 km/s`** max 3D velocity discrepancy vs. `Astropy SkyCoord` across Barnard's Star `142.7 km/s`, Sirius, Alpha Centauri, Arcturus, and Vega).
- **U8 (`U8_Kirkwood_Mean_Motion_Resonances`):** Kepler Third Law `a_res = a_J (q/p)^(2/3)` & equilateral `L4/L5` Trojan triangle identity (`0` residual; verified against `1,604,187` MPCORB orbits: `3:1 = 2.502 AU` `-82.55%`, `5:2 = 2.825 AU` `-65.61%`, `2:1 = 3.279 AU` `-80.71%`).
- **U9 (`U9_Wien_Blackbody_and_Habitable_Zone`):** Exact Lambert-W Wien displacement root `x* = 5 + W_0(-5 e^{-5}) = 4.9651142317`, `b = 2,897,771.955 nm*K`, & Stefan-Boltzmann radiative equilibrium (`0` residual; Earth `T_eq = 254.59 K`).
- **U10 (`U10_Planck_CMB_Acoustic_Peaks`):** Flat-sky acoustic spacing `Delta l = pi D_M / r_s = 302.5` (`100 theta_* = 1.0386`, `0` residual), cross-checked against all `2,507` real Planck 2018 TT multipoles.

Honest failure boundaries logged in `proofs/universe_math_receipt.json`:
1. **Counterexample C1 (Lutz-Kelker Parallax Bias):** `54,871` stars below `SNR = 5` are explicitly flagged (`NOISY_LUTZ_KELKER_BIAS` / `UNRELIABLE_PRIOR_DOMINATED`).
2. **Counterexample C2 (Local Peculiar Velocity vs. Hubble Flow):** Inside `~15 Mpc` (e.g., Andromeda M31 at `-300 km/s`), direct TRGB/Cepheid distances override Hubble-flow distances.
3. **Counterexample C3 (Linear Proper-Motion Horizon):** Linear 3D space-velocity extrapolation `r(t) = r_0 + v_0 dt` holds within `< 0.1%` curvature error across `+/- 100 kyr` (`0.043%` of a `~230 Myr` Galactic orbit), but breaks down beyond `~10 Myr` where the Milky Way gravitational potential curves orbits.

## Integrity Verification & Constitutional Scope

```bash
sha384sum -c SHA384SUMS.txt
```

Released under **GNU General Public License v3.0** (`LICENSE`). Open computational astrophysics research and personal visualization software only (`advisory_only=True`, `clinical_action_authorized=False`, `cure_claim=False`, `wet_lab_validation_required=True`, `sentience_claimed=False`, `zoe_clone_claimed=False`, `l5_agi_qualified=False`). Axiom: `measurement != evidence != belief update != action`. Zero external CDNs, strict Content-Security-Policy, and zero `U+2014` em dashes.
