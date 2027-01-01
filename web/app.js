/* Nuclide Research ||| Living Cosmos v5.0 - Sleek Obsidian 6-DOF Flight & HDR Observatory
 * Zero external CDNs. Strict CSP compliant.
 * Features:
 *   - 251,398+ GPU WebGL2 cosmic objects (Dual Log-Continuum & True Euclidean Linear Shell)
 *   - Real 50,331,648-pixel ESA Planck 2018 SMICA CMB spherical sky dome + RGBA16F HDR ACES Bloom
 *   - 3D Volumetric Celestial Bodies (Rayleigh Earth, Solar Corona, Saturn Cassini Rings, Milky Way Spiral, Sgr A*)
 *   - True 6-DOF inertial WASD/QE/Space-C/Shift-Hyperdrive flight, angular-momentum orbit coasting,
 *     Galactic heading compass tape, 3D hover target-lock, relativistic warp streaks, and 12-Beacon Discovery Codex
 *   - 15 real 3D IAU constellations + 2,000 Gaia DR3 stars (+/-100 kyr Drift, SymPy U7), 6,500 MPCORB Kirkwood/TNOs (U8),
 *     Calibrated Level-3 JWST & HST footprints, 3D Geodesic Ruler, Planck Blackbody B_lambda(T) (U9), and Web Audio
 */
(function () {
  "use strict";

  const LOG_R0_PC = 1.0e-11;
  const CMB_LOG_U = Math.log10(1.0 + 13905.8e6 / LOG_R0_PC);
  const LY_PER_PC = 3.261563777;
  const WIEN_B_NM_K = 2897771.955;

  const STAR_ALIASES = {
    sirius: "HIP 32349",
    canopus: "HIP 30438",
    betelgeuse: "HIP 27989",
    rigel: "HIP 24436",
    vega: "HIP 91262",
    procyon: "HIP 37279",
    altair: "HIP 97649",
    antares: "HIP 80763",
    "alpha centauri": "HIP 71683",
    "crab nebula": "M1 (NGC1952)",
    "orion nebula": "M42 (NGC1976)",
    andromeda: "M31 (NGC0224)",
  };

  const SCALE_PRESETS = [
    { id: 1, name: "Earth Orbit", u: 1.92, camDist: 4.9, desc: "LEO / MEO / GEO Satellites" },
    { id: 2, name: "Solar System", u: 6.25, camDist: 5.7, desc: "Planets, Kirkwood Belt, Trojans & Voyagers" },
    { id: 3, name: "Exoplanets", u: 12.6, camDist: 3.8, desc: "6,460 Confirmed Worlds" },
    { id: 4, name: "Milky Way Stars", u: 14.3, camDist: 5.6, desc: "Hipparcos + Gaia DR3 (100 kyr Drift)" },
    { id: 5, name: "Deep Sky & Dust", u: 15.6, camDist: 4.6, desc: "OpenNGC + Planck Clumps + JWST/HST" },
    { id: 6, name: "Cosmic Web", u: 19.3, camDist: 4.4, desc: "2MRS, 6dFGS, Clusters, QSOs" },
    { id: 7, name: "Relativistic", u: 19.8, camDist: 4.6, desc: "GWOSC, Pulsars, Fermi" },
    { id: 8, name: "Observable Edge", u: 21.14, camDist: 5.0, desc: "Planck 2018 CMB (z=1089.8)" },
  ];

  // Minimal 4x4 column-major matrix math
  function mat4Perspective(fovyRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovyRad * 0.5);
    const nf = 1.0 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      0, 0, (far + near) * nf, -1,
      0, 0, (2 * far * near) * nf, 0,
    ]);
  }

  function mat4LookAt(eye, target, up) {
    let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
    let zl = Math.hypot(zx, zy, zz) || 1;
    zx /= zl; zy /= zl; zz /= zl;
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    let xl = Math.hypot(xx, xy, xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;
    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1,
    ]);
  }

  function mat4Mul(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function projectPoint(mvp, x, y, z, w, h) {
    const cx = mvp[0] * x + mvp[4] * y + mvp[8] * z + mvp[12];
    const cy = mvp[1] * x + mvp[5] * y + mvp[9] * z + mvp[13];
    const cz = mvp[2] * x + mvp[6] * y + mvp[10] * z + mvp[14];
    const cw = mvp[3] * x + mvp[7] * y + mvp[11] * z + mvp[15];
    if (cw <= 0.001) return null;
    const ndcX = cx / cw, ndcY = cy / cw, ndcZ = cz / cw;
    if (ndcZ < -1 || ndcZ > 1) return null;
    return { sx: (ndcX * 0.5 + 0.5) * w, sy: (1.0 - (ndcY * 0.5 + 0.5)) * h, depth: ndcZ };
  }

  function hexToRgb01(hex) {
    const h = (hex || "#60A5FA").replace("#", "");
    if (h.length !== 6) return [0.38, 0.65, 0.98];
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
  }

  // Exact Theorem U3 bijective radial log-compression & inverse
  function galPcToLogU(x, y, z) {
    const r = Math.hypot(x, y, z);
    if (r < 1e-18) return [0, 0, 0];
    const u = Math.log10(1.0 + r / LOG_R0_PC);
    const s = u / r;
    return [x * s, y * s, z * s];
  }

  function logUToGalPc(ux, uy, uz) {
    const u = Math.hypot(ux, uy, uz);
    if (u < 1e-9) return [0, 0, 0];
    const r = LOG_R0_PC * (Math.pow(10.0, u) - 1.0);
    const s = r / u;
    return [ux * s, uy * s, uz * s];
  }

  function formatDistancePc(pc) {
    if (!Number.isFinite(pc) || pc <= 0) return "0 pc";
    const km = pc * 3.08567758e13;
    if (km < 2.0e6) return `${km.toLocaleString(undefined, { maximumFractionDigits: 1 })} km`;
    const au = pc / 4.848136811e-6;
    if (au < 20000) return `${au.toLocaleString(undefined, { maximumFractionDigits: 3 })} AU`;
    if (pc < 1000) return `${pc.toLocaleString(undefined, { maximumFractionDigits: 2 })} pc (${(pc * LY_PER_PC).toFixed(1)} ly)`;
    if (pc < 1.0e6) return `${(pc / 1000).toFixed(2)} kpc (${(pc * LY_PER_PC * 1e-3).toFixed(1)} kly)`;
    const mpc = pc / 1.0e6;
    if (mpc < 1000) return `${mpc.toFixed(2)} Mpc (${(mpc * LY_PER_PC).toFixed(1)} Mly)`;
    return `${(mpc / 1000).toFixed(3)} Gpc (${(mpc * LY_PER_PC * 1e-3).toFixed(2)} Gly)`;
  }

  function formatLightTravelPc(pc) {
    if (!Number.isFinite(pc) || pc <= 0) return "0 s";
    const sec = pc * 1.02927125e8; // 1 pc / c in seconds
    if (sec < 120) return `${sec.toFixed(2)} light-sec`;
    if (sec < 7200) return `${(sec / 60).toFixed(2)} light-min`;
    if (sec < 172800) return `${(sec / 3600).toFixed(2)} light-hr`;
    const yr = pc * LY_PER_PC;
    if (yr < 1000) return `${yr.toFixed(2)} light-yr`;
    if (yr < 1e6) return `${(yr / 1e3).toFixed(2)} kyr`;
    if (yr < 1e9) return `${(yr / 1e6).toFixed(2)} Myr`;
    return `${(yr / 1e9).toFixed(3)} Gyr`;
  }

  function mapWorldPosition(ux, uy, uz, uFocus, linearMode) {
    const u = Math.hypot(ux, uy, uz);
    if (u < 1e-6) return [0, 0, 0, 1];
    const dx = ux / u, dy = uy / u, dz = uz / u;
    if (!linearMode) {
      const s = 18.0 / Math.max(uFocus, 1.4);
      const rScaled = u * s * 0.22;
      return [dx * rScaled, dz * rScaled, dy * rScaled, 1.0];
    }
    const du = u - uFocus;
    if (du < -2.35 || du > 1.35) return [dx * 999, dz * 999, dy * 999, 0.0];
    const rLin = Math.pow(10.0, du) * 1.45;
    return [dx * rLin, dz * rLin, dy * rLin, 1.0];
  }

  function estimateObjectTeff(obj) {
    if (!obj) return { teff: 5772, label: "Solar G2V Reference" };
    if (obj.scale_id === 8) return { teff: 2970, label: "Recombination Plasma (z=1089.8)" };
    const meta = obj.meta || {};
    if (meta.st_teff && Number(meta.st_teff) > 1000) return { teff: Number(meta.st_teff), label: "Host Star T_eff" };
    if (meta.teff_k && Number(meta.teff_k) > 1000) return { teff: Number(meta.teff_k), label: "Photosphere T_eff" };
    if (obj.color_val !== null && obj.color_val !== undefined && obj.scale_id === 4) {
      const bprp = Math.max(-0.5, Math.min(4.2, Number(obj.color_val)));
      const t = 4600 * (1 / (0.92 * bprp + 1.7) + 1 / (0.92 * bprp + 0.62));
      return { teff: Math.max(2400, Math.min(35000, t)), label: "Gaia/Hipparcos Blackbody" };
    }
    const nm = (obj.name || "").toLowerCase();
    if (nm.includes("sirius")) return { teff: 9940, label: "A1V Main Sequence" };
    if (nm.includes("betelgeuse") || nm.includes("antares")) return { teff: 3600, label: "M1-2 Red Supergiant" };
    if (nm.includes("rigel")) return { teff: 12100, label: "B8Ia Blue Supergiant" };
    if (nm.includes("proxima")) return { teff: 3042, label: "M5.5Ve Red Dwarf" };
    if (nm.includes("vega")) return { teff: 9602, label: "A0V Photometric Anchor" };
    return { teff: 5772, label: "Solar G2V Reference" };
  }

  // Real-Data Web Audio Cosmic Sonification Engine (Sister Lumen)
  class CosmicAudioEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.active = false;
      this.oscs = [];
      this.filter = null;
    }
    ensureCtx() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) this.ctx = new AudioCtx();
      if (this.ctx.state === "suspended") this.ctx.resume();
      return this.ctx;
    }
    toggle() {
      if (this.active) { this.stop(); return false; }
      this.start();
      return true;
    }
    start() {
      const ctx = this.ensureCtx();
      if (!ctx) return;
      if (!this.master) {
        this.master = ctx.createGain();
        this.master.gain.value = 0.001;
        this.filter = ctx.createBiquadFilter();
        this.filter.type = "lowpass";
        this.filter.frequency.value = 420;
        this.filter.connect(this.master);
        this.master.connect(ctx.destination);
        // Planck 2018 CMB TT Acoustic Peak ratios: l=220 (1.0), l=537 (2.441), l=810 (3.682) over C2 = 65.41 Hz
        const ratios = [1.0, 1.5, 2.441, 3.682];
        const gains = [0.22, 0.11, 0.07, 0.04];
        ratios.forEach((ratio, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = idx === 0 ? "sine" : "triangle";
          osc.frequency.value = 65.41 * ratio;
          g.gain.value = gains[idx];
          osc.connect(g);
          g.connect(this.filter);
          osc.start();
          this.oscs.push(osc);
        });
        // Velvety 6-DOF Starship Thruster & Hyperdrive Sub-Bass Engine Bus
        this.engineOsc = ctx.createOscillator();
        this.engineFilter = ctx.createBiquadFilter();
        this.engineGain = ctx.createGain();
        this.engineOsc.type = "sawtooth";
        this.engineOsc.frequency.value = 46.0;
        this.engineFilter.type = "lowpass";
        this.engineFilter.frequency.value = 110.0;
        this.engineGain.gain.value = 0.0001;
        this.engineOsc.connect(this.engineFilter);
        this.engineFilter.connect(this.engineGain);
        this.engineGain.connect(this.master);
        this.engineOsc.start();
      }
      this.master.gain.setTargetAtTime(0.14, ctx.currentTime, 0.45);
      this.active = true;
    }
    stop() {
      if (this.ctx && this.master) {
        this.master.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.25);
      }
      this.active = false;
    }
    updateScale(uFocus) {
      if (!this.active || !this.filter || !this.ctx) return;
      const norm = Math.max(0, Math.min(1, (uFocus - 1.5) / 19.6));
      this.baseCutoff = 220 + (1.0 - norm * 0.55) * 480;
      this.filter.frequency.setTargetAtTime(this.baseCutoff, this.ctx.currentTime, 0.2);
    }
    updateWarp(warpFactor, speedNorm = 0) {
      if (!this.active || !this.filter || !this.ctx) return;
      const base = this.baseCutoff || 360;
      this.filter.frequency.setTargetAtTime(base + warpFactor * 520, this.ctx.currentTime, 0.12);
      if (this.engineOsc && this.engineGain && this.engineFilter) {
        const thrust = Math.max(warpFactor, speedNorm);
        this.engineOsc.frequency.setTargetAtTime(46.0 + thrust * 68.0, this.ctx.currentTime, 0.10);
        this.engineFilter.frequency.setTargetAtTime(95.0 + thrust * 240.0, this.ctx.currentTime, 0.10);
        this.engineGain.gain.setTargetAtTime(0.0005 + thrust * 0.16, this.ctx.currentTime, 0.10);
      }
    }
    playHoverTick() {
      if (!this.active) return;
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = "sine"; osc.frequency.value = 980;
      osc.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.035, now + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.045);
      osc.start(now); osc.stop(now + 0.05);
    }
    playBeaconChime() {
      if (!this.active) return;
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      [587.33, 880.0, 1174.66].forEach((freq, i) => {
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.connect(g); g.connect(ctx.destination);
        osc.type = "sine"; osc.frequency.value = freq;
        const t0 = now + i * 0.055;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.09, t0 + 0.018);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.48);
        osc.start(t0); osc.stop(t0 + 0.50);
      });
    }
    playObjectCue(obj, force = false) {
      if (!force && !this.active) return;
      const ctx = this.ensureCtx();
      if (!ctx) return;
      const now = ctx.currentTime;
      const typeStr = (obj && obj.obj_type ? obj.obj_type : "").toLowerCase();
      if (typeStr.includes("gravitational") || (obj && (obj.name || "").startsWith("GW"))) {
        // Authentic GR inspiral chirp f(t) sweeping upward into ringdown
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.connect(g); g.connect(ctx.destination);
        osc.type = "sine";
        osc.frequency.setValueAtTime(72, now);
        osc.frequency.exponentialRampToValueAtTime(360, now + 0.44);
        osc.frequency.exponentialRampToValueAtTime(185, now + 0.66);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.20, now + 0.38);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);
        osc.start(now); osc.stop(now + 0.75);
      } else if (typeStr.includes("pulsar") || (obj && (obj.name || "").startsWith("PSR"))) {
        // Rhythmic ATNF radio pulsar pulse train (6 rapid pings)
        for (let k = 0; k < 6; k++) {
          const osc = ctx.createOscillator(), g = ctx.createGain();
          osc.connect(g); g.connect(ctx.destination);
          osc.type = "triangle";
          osc.frequency.value = 520;
          const t0 = now + k * 0.085;
          g.gain.setValueAtTime(0.0001, t0);
          g.gain.linearRampToValueAtTime(0.14, t0 + 0.008);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.055);
          osc.start(t0); osc.stop(t0 + 0.06);
        }
      } else if (obj && obj.scale_id === 8) {
        // Planck CMB 3-peak acoustic triad
        [130.81, 319.3, 481.6].forEach((freq) => {
          const osc = ctx.createOscillator(), g = ctx.createGain();
          osc.connect(g); g.connect(ctx.destination);
          osc.type = "sine"; osc.frequency.value = freq;
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.09, now + 0.08);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 0.95);
          osc.start(now); osc.stop(now + 0.98);
        });
      } else {
        // Wien blackbody harmonic chime mapped from T_eff
        const est = estimateObjectTeff(obj);
        const freq = Math.max(196, Math.min(880, 220 * Math.pow(est.teff / 4200, 0.45)));
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.connect(g); g.connect(ctx.destination);
        osc.type = "sine"; osc.frequency.value = freq;
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.12, now + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);
        osc.start(now); osc.stop(now + 0.60);
      }
    }
  }

  const audio = new CosmicAudioEngine();

  // Application State
  const state = {
    summary: null,
    landmarks: [],
    geometry: null,
    v3: null,
    pointCount: 0,
    scaleMask: 0xFF,
    uFocus: 19.3,
    targetUFocus: 19.3,
    linearMode: false,
    uncertaintyMode: false,
    zoeMode: false,
    showConstellations: true,
    showOrbits: true,
    showZones: true,
    showTelescopes: false,
    showGrid: true,
    showLabels: true,
    showCMB: true,
    showVolumes: true,
    hdrBloom: true,
    bloomStrength: 0.85,
    cinemaMode: false,
    warpSpeed: 0.0,
    simTime: 0.0,
    deepTimeKyr: 0.0,
    driftPlaying: false,
    cmbAlpha: 0.36,
    pointGain: 1.15,
    yaw: 0.65,
    targetYaw: 0.65,
    pitch: 0.42,
    targetPitch: 0.42,
    camDist: 4.3,
    targetCamDist: 4.3,
    selected: null,
    rulerMode: false,
    rulerA: null,
    rulerB: null,
    dragging: false,
    lastX: 0,
    lastY: 0,
    voyageActive: false,
    voyagePaused: false,
    voyageIdx: 0,
    voyageTimer: 0,
    fpsFrames: 0,
    fpsLast: performance.now(),
    fpsVal: 60,
  };

  // DOM References
  const canvas = document.getElementById("universe-canvas");
  const overlay = document.getElementById("overlay-canvas");
  const octx = overlay.getContext("2d");
  const banner = document.getElementById("status-banner");
  const searchInput = document.getElementById("search-input");
  const searchResults = document.getElementById("search-results");
  const zoomSlider = document.getElementById("slider-cosmic-zoom");
  const deepTimeSlider = document.getElementById("slider-deep-time");
  const voyageCard = document.getElementById("voyage-card");

  const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
  if (!gl) {
    banner.textContent = "WebGL2 is unavailable in this browser context.";
    return;
  }

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(sh) || "Shader compile error");
    }
    return sh;
  }

  function createProgram(vsSrc, fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || "Program link error");
    }
    return p;
  }

  // 1. Living Cosmos v4.0 Optical Airy-Disk + Diffraction-Spike Cosmic Point Shader
  //    True radial scale-shedding eliminates center clutter while making the active scale shimmer in HDR!
  const ptVS = `#version 300 es
    precision highp float;
    layout(location = 0) in vec3 aLogPos;
    layout(location = 1) in vec3 aColor;
    layout(location = 2) in vec4 aMeta; // x=size, y=scale_id, z=zoe, w=unc_code

    uniform mat4 uMVP;
    uniform float uFocus;
    uniform float uLinearMode;
    uniform float uScaleMask;
    uniform float uUncertaintyMode;
    uniform float uZoeMode;
    uniform float uPointGain;
    uniform float uDpr;
    uniform float uTime;

    out vec3 vColor;
    out float vAlpha;
    out float vPtSize;

    vec3 applyTimeMotion(vec3 lp, int sid, float t) {
      if (t <= 0.0) return lp;
      float omega = 0.0;
      if (sid == 1) omega = 0.55;
      else if (sid == 2) omega = 0.14;
      else if (sid == 4) omega = 0.025;
      if (omega == 0.0) return lp;
      float ang = t * omega;
      float c = cos(ang), s = sin(ang);
      return vec3(lp.x * c - lp.y * s, lp.x * s + lp.y * c, lp.z);
    }

    void main() {
      int sid = int(aMeta.y + 0.5);
      int bit = 1 << (sid - 1);
      int mask = int(uScaleMask + 0.5);
      if (sid >= 1 && sid <= 8 && (mask & bit) == 0) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 0.0;
        vAlpha = 0.0;
        vColor = vec3(0.0);
        vPtSize = 0.0;
        return;
      }

      vec3 lp = applyTimeMotion(aLogPos, sid, uTime);
      float u = length(lp);
      vec3 dir = (u > 1e-6) ? (lp / u) : vec3(0.0);
      vec3 worldPos;
      float fade = 1.0;
      float sizeScale = 1.0;

      if (uLinearMode < 0.5) {
        float s = 18.0 / max(uFocus, 1.4);
        float rScaled = u * s * 0.22;
        worldPos = vec3(dir.x * rScaled, dir.z * rScaled, dir.y * rScaled);
        float du = u - uFocus;
        // Optical Depth-of-Field Scale Shedding:
        //  - Active cosmic shell (|du| < 2.2): crisp & luminous
        //  - Inner foreground shells (du < -2.4, e.g. Earth satellites when viewing Milky Way):
        //    shed cleanly so no giant center snowball blocks the view!
        //  - Outer background shells (du > 2.2): soft velvet pinpoint starfield
        if (du < -2.2) {
          float excess = -du - 2.2;
          fade = exp(-0.48 * excess * excess) * 0.55;
          sizeScale = clamp(1.0 - excess * 0.16, 0.35, 1.0);
        } else if (du > 2.2) {
          float excess = du - 2.2;
          fade = max(0.10, exp(-0.22 * excess) * 0.52);
          sizeScale = clamp(1.0 - excess * 0.10, 0.45, 1.0);
        } else {
          fade = 0.35 + 0.65 * exp(-0.18 * du * du);
        }
        // Always keep JWST/HST sky footprints crisp when user toggles them ON
        if (sid == 9) { fade = 0.92; sizeScale = 1.15; }
      } else {
        float du = u - uFocus;
        if (du < -2.35 || du > 1.35) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          vColor = vec3(0.0);
          vPtSize = 0.0;
          return;
        }
        float rLin = pow(10.0, du) * 1.45;
        worldPos = vec3(dir.x * rLin, dir.z * rLin, dir.y * rLin);
        fade = smoothstep(-2.35, -1.5, du) * (1.0 - smoothstep(0.95, 1.35, du));
      }

      if (fade < 0.025) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 0.0;
        vAlpha = 0.0;
        vColor = vec3(0.0);
        vPtSize = 0.0;
        return;
      }

      vec3 col = aColor;
      float unc = aMeta.w;
      if (uUncertaintyMode > 0.5) {
        if (unc <= 2.5) col = vec3(0.24, 0.65, 1.0);
        else if (unc <= 4.5) col = vec3(0.88, 0.93, 0.99);
        else if (unc <= 6.5) col = vec3(0.66, 0.55, 0.98);
        else col = vec3(0.94, 0.28, 0.60);
      }

      if (uZoeMode > 0.5) {
        if (aMeta.z > 0.5) {
          col = mix(col, vec3(0.98, 0.30, 0.64), 0.88);
          fade = min(1.0, fade * 1.45);
        } else {
          fade *= 0.22;
        }
      }

      vec4 clip = uMVP * vec4(worldPos, 1.0);
      gl_Position = clip;
      float persp = clamp(3.4 / max(clip.w, 0.40), 0.52, 2.8);
      float sz = clamp(aMeta.x * sizeScale * persp * uPointGain * uDpr * 0.92, 1.05, 20.0);
      gl_PointSize = sz;
      vPtSize = sz;
      vColor = col;
      vAlpha = clamp(fade * uPointGain * 0.68, 0.04, 1.0);
    }
  `;

  const ptFS = `#version 300 es
    precision highp float;
    in vec3 vColor;
    in float vAlpha;
    in float vPtSize;
    out vec4 outColor;
    void main() {
      vec2 c = gl_PointCoord - vec2(0.5);
      float r2 = dot(c, c);
      if (r2 > 0.25) discard;
      // Tight optical Airy core + subtle chromatic halo
      float core = exp(-r2 * 34.0);
      float halo = exp(-r2 * 6.8) * 0.32;
      // Gossamer 4-point JWST/Hubble optical diffraction spikes strictly on brightest hero stars
      float spikeMask = smoothstep(5.8, 11.5, vPtSize);
      float sx = exp(-abs(c.y) * 54.0) * exp(-abs(c.x) * 6.5);
      float sy = exp(-abs(c.x) * 54.0) * exp(-abs(c.y) * 6.5);
      float spikes = (sx + sy) * 0.42 * spikeMask;
      // HDR hot core luminance (>1.0 triggers smooth optical bloom!)
      vec3 hdrCol = mix(vColor, vec3(1.0, 0.98, 0.95), core * 0.52) * (1.05 + core * 1.55);
      float a = clamp((core + halo + spikes) * vAlpha, 0.0, 1.0);
      outColor = vec4(hdrCol, a);
    }
  `;

  // 2. Dynamic Log-Space 3D Geometry Line Shader (Constellations, Orbits, Voyager Tracks, Milky Way Arms, Drift Trails)
  const archLineVS = `#version 300 es
    precision highp float;
    layout(location = 0) in vec3 aLogPos;
    layout(location = 1) in vec4 aColor;
    uniform mat4 uMVP;
    uniform float uFocus;
    uniform float uLinearMode;
    out vec4 vColor;
    void main() {
      float u = length(aLogPos);
      vec3 dir = (u > 1e-6) ? (aLogPos / u) : vec3(0.0);
      vec3 worldPos;
      float alpha = aColor.a;
      if (uLinearMode < 0.5) {
        float s = 18.0 / max(uFocus, 1.4);
        float rScaled = u * s * 0.22;
        worldPos = vec3(dir.x * rScaled, dir.z * rScaled, dir.y * rScaled);
        alpha *= clamp(1.0 - 0.14 * abs(u - uFocus), 0.08, 1.0);
      } else {
        float du = u - uFocus;
        float rLin = pow(10.0, clamp(du, -3.0, 1.6)) * 1.45;
        worldPos = vec3(dir.x * rLin, dir.z * rLin, dir.y * rLin);
        alpha *= smoothstep(-2.4, -1.5, du) * (1.0 - smoothstep(1.05, 1.55, du));
      }
      vColor = vec4(aColor.rgb, alpha);
      gl_Position = uMVP * vec4(worldPos, 1.0);
    }
  `;

  const lineFS = `#version 300 es
    precision highp float;
    in vec4 vColor;
    out vec4 outColor;
    void main() { outColor = vColor; }
  `;

  const cmbVS = `#version 300 es
    precision highp float;
    layout(location = 0) in vec3 aPos;
    layout(location = 1) in vec2 aUv;
    uniform mat4 uMVP;
    uniform float uRadius;
    out vec2 vUv;
    void main() {
      vUv = aUv;
      gl_Position = uMVP * vec4(aPos * uRadius, 1.0);
    }
  `;

  const cmbFS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uTex;
    uniform float uAlpha;
    out vec4 outColor;
    void main() { outColor = vec4(texture(uTex, vUv).rgb, uAlpha); }
  `;

  const gridVS = `#version 300 es
    precision highp float;
    layout(location = 0) in vec3 aPos;
    layout(location = 1) in vec4 aColor;
    uniform mat4 uMVP;
    uniform float uScale;
    out vec4 vColor;
    void main() {
      vColor = aColor;
      gl_Position = uMVP * vec4(aPos * uScale, 1.0);
    }
  `;

  const ptProg = createProgram(ptVS, ptFS);
  const archProg = createProgram(archLineVS, lineFS);
  const cmbProg = createProgram(cmbVS, cmbFS);
  const gridProg = createProgram(gridVS, lineFS);

  function buildLineVao(flatFloats, usage = gl.STATIC_DRAW) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(flatFloats), usage);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
    gl.bindVertexArray(null);
    return { vao, vbo, count: Math.floor(flatFloats.length / 7) };
  }

  function buildPointLayerVao(flatFloats) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(flatFloats), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);
    gl.bindVertexArray(null);
    return { vao, vbo, count: Math.floor(flatFloats.length / 10) };
  }

  function createSphereBuffers(latSegs, lonSegs) {
    const verts = [], idx = [];
    for (let j = 0; j <= latSegs; j++) {
      const v = j / latSegs;
      const b = (0.5 - v) * Math.PI;
      const cb = Math.cos(b), sb = Math.sin(b);
      for (let i = 0; i <= lonSegs; i++) {
        const u = i / lonSegs;
        const l = u * Math.PI * 2.0;
        verts.push(cb * Math.cos(l), sb, cb * Math.sin(l), u, v);
      }
    }
    for (let j = 0; j < latSegs; j++) {
      for (let i = 0; i < lonSegs; i++) {
        const a = j * (lonSegs + 1) + i;
        const b = a + lonSegs + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    const ebo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }

  function createGridBuffers() {
    const data = [], radii = [0.6, 1.2, 1.8, 2.4, 3.0, 3.8, 4.6], segs = 128;
    for (const r of radii) {
      const col = r === 1.8 || r === 3.8 ? [0.38, 0.65, 0.98, 0.22] : [0.58, 0.64, 0.72, 0.11];
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
        data.push(Math.cos(a0) * r, 0, Math.sin(a0) * r, ...col, Math.cos(a1) * r, 0, Math.sin(a1) * r, ...col);
      }
    }
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const col = k === 0 ? [0.94, 0.45, 0.72, 0.36] : [0.58, 0.64, 0.72, 0.10];
      data.push(0, 0, 0, ...col, Math.cos(a) * 4.6, 0, Math.sin(a) * 4.6, ...col);
    }
    data.push(0, -2.5, 0, 0.38, 0.65, 0.98, 0.26, 0, 2.5, 0, 0.38, 0.65, 0.98, 0.26);
    return buildLineVao(data);
  }

  function createZoeBandBuffers() {
    const data = [], segs = 128, bRad = (10.0 * Math.PI) / 180.0;
    const cb = Math.cos(bRad), sb = Math.sin(bRad), col = [0.93, 0.28, 0.60, 0.45];
    for (const r of [2.2, 3.8, 4.6]) {
      for (const sign of [-1, 1]) {
        for (let i = 0; i < segs; i++) {
          const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
          data.push(Math.cos(a0) * cb * r, sign * sb * r, Math.sin(a0) * cb * r, ...col);
          data.push(Math.cos(a1) * cb * r, sign * sb * r, Math.sin(a1) * cb * r, ...col);
        }
      }
    }
    return buildLineVao(data);
  }

  const cmbSphere = createSphereBuffers(48, 96);
  const gridBuf = createGridBuffers();
  const zoeBuf = createZoeBandBuffers();
  const hdrPipeline = window.LivingCosmosV4 ? new window.LivingCosmosV4.HDRBloomPipeline(gl) : null;
  const celestialVolumes = window.LivingCosmosV4 ? new window.LivingCosmosV4.CelestialVolumeRenderer(gl) : null;
  const flight = window.LivingCosmosFlight ? new window.LivingCosmosFlight.FlightController() : null;
  let gemNShip = null;
  let pendingPostcardCb = null;
  let lastFreeFlightState = false;
  let lastMvp = null;
  let constBuf = { vao: null, vbo: null, count: 0 };
  let orbitBuf = { vao: null, vbo: null, count: 0 };
  let driftTrailBuf = { vao: null, vbo: null, count: 0 };
  let zonePtBuf = { vao: null, vbo: null, count: 0 };
  let telePtBuf = { vao: null, vbo: null, count: 0 };

  const ptVao = gl.createVertexArray();
  const ptVbo = gl.createBuffer();

  const cmbTex = gl.createTexture();
  let cmbTexReady = false;
  const cmbImg = new Image();
  cmbImg.onload = function () {
    gl.bindTexture(gl.TEXTURE_2D, cmbTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cmbImg);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    cmbTexReady = true;
  };
  cmbImg.src = "data/planck_cmb_1024x512.png";

  let widthCss = window.innerWidth, heightCss = window.innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    widthCss = window.innerWidth;
    heightCss = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(widthCss * dpr);
    canvas.height = Math.floor(heightCss * dpr);
    overlay.width = Math.floor(widthCss * dpr);
    overlay.height = Math.floor(heightCss * dpr);
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (hdrPipeline) hdrPipeline.resize(canvas.width, canvas.height);
  }
  window.addEventListener("resize", resize);
  resize();

  // Dynamic +/-100 kyr 3D Proper-Motion Constellation & Star-Trail Updater (Theorem U7)
  function updateDeepTimeGeometry(tKyr) {
    const dtYr = tKyr * 1000.0;
    const signStr = tKyr >= 0 ? "+" : "";
    document.getElementById("val-deep-time").textContent = `${signStr}${Math.round(tKyr)} kyr`;

    if (state.v3 && state.v3.constellations_3d_vel && state.v3.constellations_3d_vel.length) {
      const cFloats = [];
      const driftTint = Math.min(1.0, Math.abs(tKyr) / 80.0);
      const cr = 0.55 + 0.39 * driftTint;
      const cg = 0.78 - 0.34 * driftTint;
      const cb = 1.0 - 0.32 * driftTint;
      for (const c of state.v3.constellations_3d_vel) {
        for (const s of c.segments || []) {
          const u1 = galPcToLogU(s[0] + s[3] * dtYr, s[1] + s[4] * dtYr, s[2] + s[5] * dtYr);
          const u2 = galPcToLogU(s[6] + s[9] * dtYr, s[7] + s[10] * dtYr, s[8] + s[11] * dtYr);
          cFloats.push(u1[0], u1[1], u1[2], cr, cg, cb, 0.72);
          cFloats.push(u2[0], u2[1], u2[2], cr, cg, cb, 0.72);
        }
      }
      if (constBuf.vbo) {
        gl.bindBuffer(gl.ARRAY_BUFFER, constBuf.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cFloats), gl.DYNAMIC_DRAW);
        constBuf.count = Math.floor(cFloats.length / 7);
      } else if (cFloats.length) {
        constBuf = buildLineVao(cFloats, gl.DYNAMIC_DRAW);
      }
    }

    if (state.v3 && state.v3.drift_stars && state.v3.drift_stars.length && Math.abs(tKyr) >= 0.5) {
      const tFloats = [];
      for (const st of state.v3.drift_stars) {
        const u0 = galPcToLogU(st[0], st[1], st[2]);
        const u1 = galPcToLogU(st[0] + st[3] * dtYr, st[1] + st[4] * dtYr, st[2] + st[5] * dtYr);
        const [r, g, b] = hexToRgb01(st[7]);
        tFloats.push(u0[0], u0[1], u0[2], r, g, b, 0.14);
        tFloats.push(u1[0], u1[1], u1[2], r, g, b, 0.78);
      }
      if (driftTrailBuf.vbo) {
        gl.bindBuffer(gl.ARRAY_BUFFER, driftTrailBuf.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(tFloats), gl.DYNAMIC_DRAW);
        driftTrailBuf.count = Math.floor(tFloats.length / 7);
      } else {
        driftTrailBuf = buildLineVao(tFloats, gl.DYNAMIC_DRAW);
      }
    } else {
      driftTrailBuf.count = 0;
    }
  }

  // Camera Interaction + Angular-Momentum Coasting + 3D Hover Target-Lock & Click-to-Scan
  let downX = 0, downY = 0, lastMoveMs = performance.now();
  function findLandmarkAtCursor(cx, cy, maxDistPx = 25) {
    if (!lastMvp || !state.landmarks.length) return null;
    let best = null, bestD = maxDistPx;
    const activePreset = activePresetForU(state.uFocus);
    for (let i = 0; i < state.landmarks.length; i++) {
      const obj = state.landmarks[i];
      if (Math.abs(obj.scale_id - activePreset.id) > 1) continue;
      const bit = 1 << (obj.scale_id - 1);
      if ((state.scaleMask & bit) === 0) continue;
      const [wx, wy, wz, vis] = mapWorldPosition(obj.ux, obj.uy, obj.uz, state.uFocus, state.linearMode);
      if (vis < 0.5) continue;
      const p = projectPoint(lastMvp, wx, wy, wz, widthCss, heightCss);
      if (!p) continue;
      const d = Math.hypot(p.sx - cx, p.sy - cy);
      if (d < bestD) { bestD = d; best = obj; }
    }
    return best;
  }

  canvas.addEventListener("pointerdown", (e) => {
    state.dragging = true;
    downX = state.lastX = e.clientX;
    downY = state.lastY = e.clientY;
    lastMoveMs = performance.now();
    if (flight) { flight.yawVel = 0; flight.pitchVel = 0; }
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (flight) { flight.mouseX = e.clientX; flight.mouseY = e.clientY; }
    if (state.dragging) {
      const nowMs = performance.now();
      const moveDt = Math.max(0.014, (nowMs - lastMoveMs) / 1000.0);
      lastMoveMs = nowMs;
      const dx = e.clientX - state.lastX, dy = e.clientY - state.lastY;
      state.lastX = e.clientX;
      state.lastY = e.clientY;
      const dYaw = -dx * 0.0055;
      const dPitch = dy * 0.0055;
      state.targetYaw += dYaw;
      state.yaw = state.targetYaw;
      state.targetPitch = Math.max(-1.48, Math.min(1.48, state.targetPitch + dPitch));
      state.pitch = state.targetPitch;
      if (flight) {
        flight.hovered = null;
        flight.yawVel = Math.max(-2.8, Math.min(2.8, (dYaw / moveDt) * 0.42 + flight.yawVel * 0.58));
        flight.pitchVel = Math.max(-2.0, Math.min(2.0, (dPitch / moveDt) * 0.42 + flight.pitchVel * 0.58));
      }
      return;
    }
    if (flight) {
      const prevHov = flight.hovered;
      flight.hovered = findLandmarkAtCursor(e.clientX, e.clientY, 24);
      if (flight.hovered && (!prevHov || prevHov.uid !== flight.hovered.uid)) {
        audio.playHoverTick();
      }
    }
  });
  canvas.addEventListener("pointerup", (e) => {
    state.dragging = false;
    if (flight && performance.now() - lastMoveMs > 85) {
      flight.yawVel = 0;
      flight.pitchVel = 0;
    }
    if (Math.hypot(e.clientX - downX, e.clientY - downY) < 5) {
      const hit = (flight && flight.hovered) || findLandmarkAtCursor(e.clientX, e.clientY, 26);
      if (hit) selectObject(hit, true);
    }
  });
  canvas.addEventListener("pointerleave", () => {
    if (flight) flight.hovered = null;
  });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.shiftKey) {
      state.targetCamDist = Math.max(0.8, Math.min(11.0, state.targetCamDist * (1 + e.deltaY * 0.001)));
    } else {
      const deltaU = e.deltaY * 0.0032;
      state.targetUFocus = Math.max(1.2, Math.min(21.4, state.targetUFocus + deltaU));
      zoomSlider.value = state.targetUFocus.toFixed(2);
      if (flight) flight.triggerScaleWarp(Math.min(0.65, Math.abs(deltaU) * 1.1));
      syncScaleUI();
    }
  }, { passive: false });

  function activePresetForU(u) {
    let best = SCALE_PRESETS[0], bestDiff = 999;
    for (const p of SCALE_PRESETS) {
      const d = Math.abs(u - p.u);
      if (d < bestDiff) { bestDiff = d; best = p; }
    }
    return best;
  }

  function syncFlightUI() {
    const fm = document.getElementById("btn-flight-mode");
    if (!fm || !flight) return;
    fm.textContent = flight.freeFlight ? "6-DOF Pilot" : "Orbit Pilot";
    fm.classList.toggle("active", !flight.freeFlight);
    fm.classList.toggle("pink-active", flight.freeFlight);
  }

  function updateMissionUI() {
    if (!flight || !window.LivingCosmosFlight) return;
    const beacons = window.LivingCosmosFlight.COSMIC_BEACONS;
    const foundN = flight.discovered.size;
    const totalN = beacons.length;
    const progTxt = document.getElementById("mission-progress-txt");
    if (progTxt) progTxt.textContent = `${foundN} / ${totalN}`;
    const progBar = document.getElementById("mission-progress");
    if (progBar) { progBar.max = totalN; progBar.value = foundN; }
    const dockDisc = document.getElementById("dock-discoveries");
    if (dockDisc) dockDisc.textContent = `${foundN}/${totalN}`;
    const rankEl = document.getElementById("pilot-rank-val");
    if (rankEl) rankEl.textContent = flight.getPilotRank();
    const distEl = document.getElementById("pilot-dist-val");
    if (distEl) distEl.textContent = flight.formatTotalDistance();
    document.querySelectorAll(".beacon-item").forEach((el) => {
      const done = flight.discovered.has(el.dataset.beaconId);
      el.classList.toggle("scanned", done);
      const badge = el.querySelector(".beacon-badge");
      if (badge) badge.textContent = done ? "SCANNED" : `S${el.dataset.scale}`;
    });
  }

  function renderBeaconList() {
    const list = document.getElementById("beacon-list");
    if (!list || !window.LivingCosmosFlight) return;
    list.innerHTML = "";
    for (const b of window.LivingCosmosFlight.COSMIC_BEACONS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "beacon-item";
      btn.dataset.beaconId = b.id;
      btn.dataset.scale = String(b.scale);
      const info = document.createElement("div");
      const nm = document.createElement("div");
      nm.className = "beacon-name";
      nm.textContent = b.label;
      const sub = document.createElement("div");
      sub.className = "beacon-sub";
      sub.textContent = b.tag;
      info.appendChild(nm);
      info.appendChild(sub);
      const badge = document.createElement("span");
      badge.className = "beacon-badge";
      badge.textContent = `S${b.scale}`;
      btn.appendChild(info);
      btn.appendChild(badge);
      btn.addEventListener("click", () => flyToBeacon(b));
      list.appendChild(btn);
    }
    updateMissionUI();
  }

  async function findAndSelectQuery(rawQuery, fallbackScaleId = null) {
    const qNorm = STAR_ALIASES[rawQuery.trim().toLowerCase()] || rawQuery.trim();
    const ql = qNorm.toLowerCase();
    let found = state.landmarks.find((o) => (o.name || "").toLowerCase().includes(ql) || (o.alt_name || "").toLowerCase().includes(ql));
    if (!found) {
      try {
        const resp = await fetch(`/api/search?q=${encodeURIComponent(qNorm)}&limit=1`);
        if (resp.ok) { const d = await resp.json(); if (d.results?.length) found = d.results[0]; }
      } catch (_err) {}
    }
    if (found) {
      selectObject(found, true);
    } else if (fallbackScaleId) {
      jumpToScale(fallbackScaleId);
    }
  }

  function flyToBeacon(beacon) {
    if (!beacon) return;
    if (flight) {
      const preset = SCALE_PRESETS.find((p) => p.id === beacon.scale);
      flight.triggerScaleWarp(preset ? preset.u - state.uFocus : 4.0);
    }
    findAndSelectQuery(beacon.query, beacon.scale);
  }

  function syncScaleUI() {
    const p = activePresetForU(state.targetUFocus);
    const rPc = LOG_R0_PC * (Math.pow(10, state.targetUFocus) - 1);
    const nameEl = document.getElementById("dock-scale-name");
    if (nameEl) nameEl.textContent = `Scale ${p.id}: ${p.name}`;
    const distEl = document.getElementById("dock-scale-dist");
    if (distEl) distEl.textContent = `Radius ~ ${formatDistancePc(rPc)}`;
    const logrEl = document.getElementById("dock-logr");
    if (logrEl) logrEl.textContent = state.targetUFocus.toFixed(2);
    const cc = document.getElementById("cinema-caption");
    if (cc) cc.textContent = `Scale ${p.id}: ${p.name} · Radius ~ ${formatDistancePc(rPc)}`;
    document.querySelectorAll(".scale-jump-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.scaleId) === p.id);
    });
    audio.updateScale(state.targetUFocus);
  }

  function syncToggleButtons() {
    const pm = document.getElementById("btn-mode-proj");
    pm.textContent = state.linearMode ? "Linear Shell" : "Log Continuum";
    pm.classList.toggle("active", !state.linearMode);
    pm.classList.toggle("pink-active", state.linearMode);
    document.getElementById("btn-uncertainty").classList.toggle("pink-active", state.uncertaintyMode);
    document.getElementById("btn-zoe").classList.toggle("pink-active", state.zoeMode);
    document.getElementById("btn-constellations").classList.toggle("active", state.showConstellations);
    document.getElementById("btn-orbits").classList.toggle("active", state.showOrbits);
    document.getElementById("btn-zones").classList.toggle("active", state.showZones);
    document.getElementById("btn-telescopes").classList.toggle("pink-active", state.showTelescopes);
    const rb = document.getElementById("btn-ruler");
    rb.textContent = state.rulerMode ? "Ruler: Active" : "Ruler: Off";
    rb.classList.toggle("pink-active", state.rulerMode);
  }

  function jumpToScale(id) {
    const preset = SCALE_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    if (flight) {
      flight.triggerScaleWarp(preset.u - state.uFocus);
      flight.resetOrigin();
    }
    state.targetUFocus = preset.u;
    state.targetCamDist = preset.camDist;
    zoomSlider.value = preset.u.toFixed(2);
    state.scaleMask |= (1 << (id - 1));
    const eyeBtn = document.querySelector(`.scale-eye[data-scale-id="${id}"]`);
    if (eyeBtn) { eyeBtn.classList.remove("muted"); eyeBtn.textContent = "ON"; }
    syncScaleUI();
  }

  // 3D Geodesic Distance Ruler (A -> B)
  function updateRulerCard() {
    const card = document.getElementById("ruler-card");
    const pinBtn = document.getElementById("btn-pin-ruler");
    if (!state.rulerA) {
      card.classList.add("hidden");
      pinBtn.textContent = "Pin Ruler A";
      return;
    }
    card.classList.remove("hidden");
    if (!state.rulerB) {
      pinBtn.textContent = "Measure to B";
      document.getElementById("ruler-endpoints").textContent = `A: ${state.rulerA.name} -> Select B`;
      document.getElementById("ruler-metrics").textContent = "Pick or search any second cosmic object to measure 3D separation & light-travel time.";
      return;
    }
    pinBtn.textContent = "Pin New A";
    const pA = logUToGalPc(state.rulerA.ux ?? state.rulerA.ux_log ?? 0, state.rulerA.uy ?? state.rulerA.uy_log ?? 0, state.rulerA.uz ?? state.rulerA.uz_log ?? 0);
    const pB = logUToGalPc(state.rulerB.ux ?? state.rulerB.ux_log ?? 0, state.rulerB.uy ?? state.rulerB.uy_log ?? 0, state.rulerB.uz ?? state.rulerB.uz_log ?? 0);
    const d3dPc = Math.hypot(pA[0] - pB[0], pA[1] - pB[1], pA[2] - pB[2]);
    const rA = Math.hypot(pA[0], pA[1], pA[2]) || 1;
    const rB = Math.hypot(pB[0], pB[1], pB[2]) || 1;
    const cosAng = Math.max(-1, Math.min(1, (pA[0] * pB[0] + pA[1] * pB[1] + pA[2] * pB[2]) / (rA * rB)));
    const sepDeg = (Math.acos(cosAng) * 180) / Math.PI;
    document.getElementById("ruler-endpoints").textContent = `${state.rulerA.name}  <->  ${state.rulerB.name}`;
    document.getElementById("ruler-metrics").textContent = `3D Dist: ${formatDistancePc(d3dPc)} · Light: ${formatLightTravelPc(d3dPc)} · Sky Sep: ${sepDeg.toFixed(2)} deg`;
  }

  function pinRulerFromSelected() {
    if (!state.selected) return;
    if (!state.rulerA || (state.rulerA && state.rulerB)) {
      state.rulerA = state.selected;
      state.rulerB = null;
      state.rulerMode = true;
    } else {
      state.rulerB = state.selected;
      state.rulerMode = true;
    }
    syncToggleButtons();
    updateRulerCard();
  }

  function selectObject(obj, flyCamera = true) {
    state.selected = obj;
    if (state.rulerMode) {
      if (!state.rulerA) state.rulerA = obj;
      else if (!state.rulerB && state.rulerA.uid !== obj.uid) state.rulerB = obj;
      updateRulerCard();
    }
    const u = Math.hypot(obj.ux ?? obj.ux_log ?? 0, obj.uy ?? obj.uy_log ?? 0, obj.uz ?? obj.uz_log ?? 0);
    if (flyCamera && u > 0.5) {
      const nextU = Math.max(1.2, Math.min(21.4, u));
      const [wx, wy, wz, vis] = mapWorldPosition(obj.ux ?? obj.ux_log ?? 0, obj.uy ?? obj.uy_log ?? 0, obj.uz ?? obj.uz_log ?? 0, nextU, state.linearMode);
      const isHeroVolume = obj.scale_id === 3 || obj.name === "Saturn" || obj.name === "GW170817" || (obj.name || "").startsWith("M42") || (obj.name || "").startsWith("M1 ") || (obj.name || "").startsWith("M31");
      if (flight) {
        flight.triggerScaleWarp(nextU - state.uFocus);
        flight.freeFlight = false;
        flight.vel = [0, 0, 0];
        if (vis > 0.5 && isHeroVolume) {
          flight.setOrbitAnchor([wx, wy, wz]);
          flight.offset = [wx, wy, wz];
        } else {
          flight.setOrbitAnchor([0, 0, 0]);
        }
        syncFlightUI();
      }
      state.targetUFocus = nextU;
      const targetPreset = SCALE_PRESETS.find((p) => p.id === obj.scale_id) || activePresetForU(nextU);
      state.targetCamDist = isHeroVolume ? (obj.scale_id === 3 ? 1.35 : obj.name === "Saturn" ? 1.45 : 2.35) : (targetPreset ? targetPreset.camDist : 4.4);
      zoomSlider.value = state.targetUFocus.toFixed(2);
      const gx = obj.ux ?? obj.ux_log ?? 1, gy = obj.uy ?? obj.uy_log ?? 0, gz = obj.uz ?? obj.uz_log ?? 0;
      state.targetYaw = Math.atan2(gy, gx) + 0.35;
      state.targetPitch = Math.max(-1.1, Math.min(1.1, Math.asin(Math.max(-1, Math.min(1, gz / u))) + 0.22));
      syncScaleUI();
    }
    renderInspector(obj);
    const scanRes = flight ? flight.registerScan(obj) : null;
    updateMissionUI();
    if (scanRes && scanRes.isNew) audio.playBeaconChime();
    audio.playObjectCue(obj, false);
  }

  // Live Planck Blackbody Spectrum Canvas (Theorem U9: B_lambda(T_eff) + Wien peak)
  function drawBlackbodySpectrum(teffK) {
    const c = document.getElementById("ins-spectrum");
    if (!c) return;
    const ctx = c.getContext("2d"), w = c.width, h = c.height;
    const T = Math.max(1200, Math.min(35000, Number(teffK) || 5772));
    const peakNm = WIEN_B_NM_K / T;
    document.getElementById("ins-wien-label").textContent = `${Math.round(T).toLocaleString()} K · ${Math.round(peakNm)} nm`;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#060810";
    ctx.fillRect(0, 0, w, h);

    // Subtle visible rainbow band (380 nm -> 750 nm) mapped onto [100 nm .. 2200 nm]
    const lamMin = 100, lamMax = 2200;
    const xFor = (nm) => 8 + ((nm - lamMin) / (lamMax - lamMin)) * (w - 16);
    const visX0 = xFor(380), visX1 = xFor(750);
    const grad = ctx.createLinearGradient(visX0, 0, visX1, 0);
    grad.addColorStop(0.0, "rgba(124,58,237,0.30)");
    grad.addColorStop(0.22, "rgba(59,130,246,0.32)");
    grad.addColorStop(0.48, "rgba(34,197,94,0.28)");
    grad.addColorStop(0.72, "rgba(250,204,21,0.30)");
    grad.addColorStop(1.0, "rgba(239,68,68,0.32)");
    ctx.fillStyle = grad;
    ctx.fillRect(visX0, 4, visX1 - visX0, h - 18);

    // Evaluate Planck spectral radiance B_lambda(T)
    const hck = 1.438776877e7; // hc / k_B in nm * K
    const vals = [];
    let maxV = 0;
    const steps = 110;
    for (let i = 0; i <= steps; i++) {
      const nm = lamMin + (i / steps) * (lamMax - lamMin);
      const x = Math.min(700, hck / (nm * T));
      const b = 1.0 / (Math.pow(nm, 5) * (Math.exp(x) - 1.0));
      vals.push([nm, b]);
      if (b > maxV) maxV = b;
    }

    ctx.strokeStyle = "#60A5FA";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    vals.forEach(([nm, b], idx) => {
      const px = xFor(nm);
      const py = h - 16 - (maxV > 0 ? (b / maxV) * (h - 24) : 0);
      if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();

    // Wien peak vertical marker
    if (peakNm >= lamMin && peakNm <= lamMax) {
      const pvx = xFor(peakNm);
      ctx.strokeStyle = "#EC4899";
      ctx.setLineDash([3, 2]);
      ctx.beginPath(); ctx.moveTo(pvx, 4); ctx.lineTo(pvx, h - 14); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = "#94A3B8";
    ctx.font = "9px monospace";
    ctx.fillText("UV", 8, h - 3);
    ctx.fillText("VISIBLE", visX0 + 2, h - 3);
    ctx.fillText("NEAR-IR (2.2 um)", w - 92, h - 3);
  }

  function renderInspector(obj) {
    document.getElementById("ins-name").textContent = obj.name || "Unknown Object";
    document.getElementById("ins-sub").textContent = `${obj.obj_type || "Object"} · ${obj.subtype || ""} (${obj.catalog || ""})`;
    const est = estimateObjectTeff(obj);
    drawBlackbodySpectrum(est.teff);

    const tbody = document.querySelector("#ins-table tbody");
    const rows = [
      ["Scale", `Scale ${obj.scale_id}`],
      ["Distance", formatDistancePc(obj.dist_pc)],
      ["Light-Travel", formatLightTravelPc(obj.dist_pc)],
      ["ICRS (RA, Dec)", `${Number(obj.ra_deg).toFixed(4)} deg, ${Number(obj.dec_deg).toFixed(4)} deg`],
      ["Galactic (l, b)", `${Number(obj.gal_l_deg).toFixed(3)} deg, ${Number(obj.gal_b_deg).toFixed(3)} deg`],
      ["Uncertainty Tier", obj.uncertainty_tier || "--"],
      ["Zone of Avoidance", obj.zone_of_avoidance ? "YES (|b| < 10 deg dust plane)" : "Clear Galactic Window"],
    ];
    if (obj.redshift && obj.redshift > 0) rows.push(["Redshift z", Number(obj.redshift).toFixed(5)]);
    if (obj.mag !== null && obj.mag !== undefined) rows.push(["Magnitude", Number(obj.mag).toFixed(2)]);
    const meta = obj.meta || {};
    for (const [k, v] of Object.entries(meta)) {
      if (v !== null && v !== undefined && v !== "") rows.push([k, String(v)]);
    }
    tbody.innerHTML = "";
    for (const [k, v] of rows.slice(0, 11)) {
      const tr = document.createElement("tr");
      const td1 = document.createElement("td"), td2 = document.createElement("td");
      td1.textContent = k; td2.textContent = v;
      tr.appendChild(td1); tr.appendChild(td2);
      tbody.appendChild(tr);
    }
  }

  // 10-Chapter Guided Powers-of-Ten Cosmic Voyage
  async function applyVoyageChapter(idx) {
    const chaps = state.geometry?.voyage_chapters || [];
    if (!chaps.length) return;
    state.voyageIdx = ((idx % chaps.length) + chaps.length) % chaps.length;
    const ch = chaps[state.voyageIdx];
    state.targetUFocus = ch.u;
    state.targetCamDist = ch.camDist;
    state.targetYaw = ch.yaw;
    state.targetPitch = ch.pitch;
    state.linearMode = Boolean(ch.linearMode);
    state.zoeMode = Boolean(ch.zoeMode);
    state.uncertaintyMode = Boolean(ch.uncMode);
    state.showConstellations = Boolean(ch.constellations);
    state.showOrbits = Boolean(ch.orbits);
    zoomSlider.value = ch.u.toFixed(2);
    syncScaleUI();
    syncToggleButtons();

    document.getElementById("voyage-step").textContent = `CHAPTER ${ch.chapter} / ${chaps.length}`;
    document.getElementById("voyage-title").textContent = ch.title;
    document.getElementById("voyage-caption").textContent = ch.caption;

    if (ch.query) {
      const ql = ch.query.toLowerCase();
      let found = state.landmarks.find((o) => (o.name || "").toLowerCase().includes(ql));
      if (!found) {
        try {
          const r = await fetch(`/api/search?q=${encodeURIComponent(ch.query)}&limit=1`);
          if (r.ok) { const d = await r.json(); if (d.results?.length) found = d.results[0]; }
        } catch (_e) {}
      }
      if (found) selectObject(found, false);
    }
  }

  function startVoyage() {
    state.voyageActive = true;
    state.voyagePaused = false;
    state.voyageTimer = performance.now();
    voyageCard.classList.remove("hidden");
    document.getElementById("btn-voyage-play").textContent = "Pause";
    applyVoyageChapter(0);
  }

  function stopVoyage() {
    state.voyageActive = false;
    voyageCard.classList.add("hidden");
  }

  // Inline Physics & Completeness Charts
  function drawKirkwoodChart(gaps) {
    const c = document.getElementById("chart-kirkwood");
    if (!c || !gaps) return;
    const ctx = c.getContext("2d"), w = c.width, h = c.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#07090f"; ctx.fillRect(0, 0, w, h);
    const items = [
      ["3:1 (2.50 AU)", gaps["3:1"]?.depletion_pct || 0],
      ["2:1 (3.28 AU)", gaps["2:1"]?.depletion_pct || 0],
      ["5:2 (2.82 AU)", gaps["5:2"]?.depletion_pct || 0],
      ["7:3 (2.96 AU)", gaps["7:3"]?.depletion_pct || 0],
    ];
    items.forEach(([lbl, pct], idx) => {
      const y = 10 + idx * 26;
      const barW = (Math.max(0, Math.min(100, pct)) / 100) * (w - 150);
      ctx.fillStyle = "#CBD5E1"; ctx.font = "10px monospace"; ctx.fillText(lbl, 6, y + 12);
      ctx.fillStyle = pct > 70 ? "#EC4899" : "#60A5FA";
      ctx.fillRect(100, y + 2, Math.max(2, barW), 14);
      ctx.fillStyle = "#F8FAFC"; ctx.fillText(`-${pct.toFixed(1)}%`, 104 + barW, y + 12);
    });
  }

  function drawPlanckTTChart(spec) {
    const c = document.getElementById("chart-planck-tt");
    if (!c || !spec || !spec.length) return;
    const ctx = c.getContext("2d"), w = c.width, h = c.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#07090f"; ctx.fillRect(0, 0, w, h);
    const maxEll = 2500, maxDl = 6200;
    ctx.strokeStyle = "rgba(148,163,184,0.14)"; ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const y = h - 16 - (i / 3) * (h - 28);
      ctx.beginPath(); ctx.moveTo(26, y); ctx.lineTo(w - 8, y); ctx.stroke();
    }
    const px220 = 26 + (220 / maxEll) * (w - 34);
    ctx.strokeStyle = "rgba(236,72,153,0.45)"; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(px220, 8); ctx.lineTo(px220, h - 16); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "#60A5FA"; ctx.lineWidth = 1.8; ctx.beginPath();
    spec.forEach((pt, idx) => {
      const x = 26 + (Math.min(pt.ell, maxEll) / maxEll) * (w - 34);
      const y = h - 16 - (Math.max(0, Math.min(pt.dl_uk2, maxDl)) / maxDl) * (h - 28);
      if (idx === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = "#94A3B8"; ctx.font = "10px monospace";
    ctx.fillText("l=220", px220 + 3, 17); ctx.fillText("l=2", 26, h - 4); ctx.fillText("l=2500", w - 42, h - 4); ctx.fillText("uK^2", 2, 14);
  }

  function drawZoeChart(profile) {
    const c = document.getElementById("chart-zoe");
    if (!c || !profile || !profile.length) return;
    const ctx = c.getContext("2d"), w = c.width, h = c.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#07090f"; ctx.fillRect(0, 0, w, h);
    const maxCnt = Math.max(...profile.map((d) => d.count_2mrs), 1);
    const bw = (w - 20) / profile.length;
    profile.forEach((d, idx) => {
      const bh = (d.count_2mrs / maxCnt) * (h - 26);
      ctx.fillStyle = Math.abs(d.b_center_deg) < 10.0 ? "#EC4899" : "#60A5FA";
      ctx.fillRect(10 + idx * bw, h - 16 - bh, Math.max(1.5, bw - 1), bh);
    });
    ctx.fillStyle = "#94A3B8"; ctx.font = "10px monospace";
    ctx.fillText("-90", 8, h - 4); ctx.fillText("b=0 (Dust Plane)", w * 0.34, h - 4); ctx.fillText("+90", w - 28, h - 4);
  }

  function drawSnrChart(tiers) {
    const c = document.getElementById("chart-snr");
    if (!c || !tiers) return;
    const ctx = c.getContext("2d"), w = c.width, h = c.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#07090f"; ctx.fillRect(0, 0, w, h);
    const order = [
      ["GOLD_GEOMETRIC", "Gold SNR>=10", "#60A5FA"],
      ["SILVER_GEOMETRIC", "Silver 5..10", "#93C5FD"],
      ["NOISY_LUTZ_KELKER_BIAS", "Lutz-Kelker 2..5", "#F472B6"],
      ["UNRELIABLE_PRIOR_DOMINATED", "Prior Dom <2", "#EC4899"],
    ];
    const maxV = Math.max(...order.map((o) => tiers[o[0]] || 0), 1);
    order.forEach((item, idx) => {
      const val = tiers[item[0]] || 0;
      const y = 10 + idx * 26;
      const barW = (val / maxV) * (w - 168);
      ctx.fillStyle = "#CBD5E1"; ctx.font = "10px monospace"; ctx.fillText(item[1], 6, y + 12);
      ctx.fillStyle = item[2]; ctx.fillRect(108, y + 2, Math.max(2, barW), 14);
      ctx.fillStyle = "#F8FAFC"; ctx.fillText(val.toLocaleString(), 112 + barW, y + 12);
    });
  }

  // Search Engine (with friendly star/nebula aliases)
  let searchTimer = null;
  async function runSearch(q) {
    const trimmed = q.trim();
    if (!trimmed) { searchResults.classList.remove("open"); return; }
    const mapped = STAR_ALIASES[trimmed.toLowerCase()] || trimmed;
    let hits = [];
    try {
      const resp = await fetch(`/api/search?q=${encodeURIComponent(mapped)}&limit=18`);
      if (resp.ok) { const data = await resp.json(); hits = data.results || []; }
    } catch (_err) {}
    if (!hits.length) {
      const ql = mapped.toLowerCase();
      hits = state.landmarks.filter((o) => (o.name || "").toLowerCase().includes(ql) || (o.alt_name || "").toLowerCase().includes(ql)).slice(0, 18);
    }
    searchResults.innerHTML = "";
    if (!hits.length) {
      const empty = document.createElement("div");
      empty.className = "search-item";
      empty.textContent = "No matching cosmic object found.";
      searchResults.appendChild(empty);
    } else {
      for (const h of hits) {
        const btn = document.createElement("button");
        btn.type = "button"; btn.className = "search-item";
        const left = document.createElement("div"); left.className = "search-item-main"; left.textContent = h.name;
        const right = document.createElement("div"); right.className = "search-item-meta"; right.textContent = `S${h.scale_id} · ${formatDistancePc(h.dist_pc)}`;
        btn.appendChild(left); btn.appendChild(right);
        btn.addEventListener("click", () => { selectObject(h); searchResults.classList.remove("open"); });
        searchResults.appendChild(btn);
      }
    }
    searchResults.classList.add("open");
  }

  searchInput.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(searchInput.value), 160);
  });
  document.addEventListener("click", (e) => { if (!e.target.closest(".search-box")) searchResults.classList.remove("open"); });

  // Bind Controls
  zoomSlider.addEventListener("input", () => { state.targetUFocus = parseFloat(zoomSlider.value); syncScaleUI(); });
  deepTimeSlider.addEventListener("input", () => {
    state.deepTimeKyr = parseFloat(deepTimeSlider.value);
    updateDeepTimeGeometry(state.deepTimeKyr);
  });
  document.getElementById("btn-drift-play").addEventListener("click", (e) => {
    state.driftPlaying = !state.driftPlaying;
    e.currentTarget.textContent = state.driftPlaying ? "Stop" : "Play";
    e.currentTarget.classList.toggle("active", state.driftPlaying);
  });
  document.getElementById("btn-drift-reset").addEventListener("click", () => {
    state.driftPlaying = false;
    state.deepTimeKyr = 0.0;
    deepTimeSlider.value = "0";
    const bp = document.getElementById("btn-drift-play");
    bp.textContent = "Play"; bp.classList.remove("active");
    updateDeepTimeGeometry(0.0);
  });

  document.getElementById("btn-voyage").addEventListener("click", () => { if (state.voyageActive) stopVoyage(); else startVoyage(); });
  document.getElementById("btn-voyage-prev").addEventListener("click", () => { state.voyageTimer = performance.now(); applyVoyageChapter(state.voyageIdx - 1); });
  document.getElementById("btn-voyage-next").addEventListener("click", () => { state.voyageTimer = performance.now(); applyVoyageChapter(state.voyageIdx + 1); });
  document.getElementById("btn-voyage-play").addEventListener("click", (e) => {
    state.voyagePaused = !state.voyagePaused;
    e.currentTarget.textContent = state.voyagePaused ? "Resume" : "Pause";
    state.voyageTimer = performance.now();
  });
  document.getElementById("btn-voyage-exit").addEventListener("click", stopVoyage);

  document.getElementById("btn-ruler").addEventListener("click", () => {
    state.rulerMode = !state.rulerMode;
    if (state.rulerMode && state.selected && !state.rulerA) state.rulerA = state.selected;
    syncToggleButtons();
    updateRulerCard();
  });
  document.getElementById("btn-pin-ruler").addEventListener("click", pinRulerFromSelected);
  document.getElementById("btn-ruler-clear").addEventListener("click", () => {
    state.rulerA = null; state.rulerB = null; state.rulerMode = false;
    syncToggleButtons(); updateRulerCard();
  });
  document.getElementById("btn-sonify-obj").addEventListener("click", () => {
    audio.playObjectCue(state.selected || { scale_id: 8, name: "Planck CMB" }, true);
  });

  document.getElementById("btn-audio").addEventListener("click", (e) => {
    const on = audio.toggle();
    e.currentTarget.textContent = on ? "Audio: Planck" : "Audio: Off";
    e.currentTarget.classList.toggle("pink-active", on);
  });
  document.getElementById("btn-mode-proj").addEventListener("click", () => { state.linearMode = !state.linearMode; syncToggleButtons(); });
  document.getElementById("btn-uncertainty").addEventListener("click", () => { state.uncertaintyMode = !state.uncertaintyMode; syncToggleButtons(); });
  document.getElementById("btn-zoe").addEventListener("click", () => { state.zoeMode = !state.zoeMode; syncToggleButtons(); });
  document.getElementById("btn-constellations").addEventListener("click", () => { state.showConstellations = !state.showConstellations; syncToggleButtons(); });
  document.getElementById("btn-orbits").addEventListener("click", () => { state.showOrbits = !state.showOrbits; syncToggleButtons(); });
  document.getElementById("btn-zones").addEventListener("click", () => { state.showZones = !state.showZones; syncToggleButtons(); });
  document.getElementById("btn-telescopes").addEventListener("click", () => { state.showTelescopes = !state.showTelescopes; syncToggleButtons(); });
  document.getElementById("btn-grid").addEventListener("click", (e) => { state.showGrid = !state.showGrid; e.currentTarget.classList.toggle("active", state.showGrid); });
  document.getElementById("btn-labels").addEventListener("click", (e) => { state.showLabels = !state.showLabels; e.currentTarget.classList.toggle("active", state.showLabels); });
  document.getElementById("btn-cmb").addEventListener("click", (e) => { state.showCMB = !state.showCMB; e.currentTarget.classList.toggle("active", state.showCMB); });
  document.getElementById("btn-volumes").addEventListener("click", (e) => { state.showVolumes = !state.showVolumes; e.currentTarget.classList.toggle("active", state.showVolumes); });
  document.getElementById("btn-bloom-toggle").addEventListener("click", (e) => { state.hdrBloom = !state.hdrBloom; e.currentTarget.classList.toggle("active", state.hdrBloom); });
  document.getElementById("slider-bloom").addEventListener("input", (e) => {
    state.bloomStrength = Number(e.target.value) / 100.0;
    document.getElementById("val-bloom").textContent = `${e.target.value}%`;
  });

  function setCinemaMode(on) {
    state.cinemaMode = on;
    document.body.classList.toggle("cinema-mode", on);
    document.getElementById("cinema-pill").classList.toggle("hidden", !on);
    document.getElementById("btn-cinema").classList.toggle("pink-active", on);
  }
  document.getElementById("btn-cinema").addEventListener("click", () => setCinemaMode(!state.cinemaMode));
  document.getElementById("btn-cinema-exit").addEventListener("click", () => setCinemaMode(false));

  // v5.0 Obsidian Flight Deck & 12-Beacon Controls
  const btnNextBeacon = document.getElementById("btn-next-beacon");
  if (btnNextBeacon) {
    btnNextBeacon.addEventListener("click", () => {
      if (flight) flyToBeacon(flight.nextUnvisitedBeacon());
    });
  }
  const btnFlightMode = document.getElementById("btn-flight-mode");
  if (btnFlightMode) {
    btnFlightMode.addEventListener("click", () => {
      if (!flight) return;
      flight.freeFlight = !flight.freeFlight;
      if (!flight.freeFlight) flight.resetOrigin();
      syncFlightUI();
    });
  }
  const btnResetPos = document.getElementById("btn-reset-pos");
  if (btnResetPos) {
    btnResetPos.addEventListener("click", () => {
      if (flight) { flight.resetOrigin(); flight.freeFlight = false; syncFlightUI(); }
      const p = activePresetForU(state.targetUFocus);
      state.targetCamDist = p.camDist;
    });
  }

  const FLIGHT_KEYS = new Set([
    "KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "KeyC", "KeyX",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "ShiftLeft", "ShiftRight",
  ]);
  window.addEventListener("keydown", (e) => {
    const inInput = e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA");
    if (inInput) {
      if (e.key === "Escape") { e.target.blur(); searchResults.classList.remove("open"); }
      return;
    }
    if (e.key === "/") {
      e.preventDefault();
      searchInput.focus();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      if (flight) flyToBeacon(flight.nextUnvisitedBeacon());
      return;
    }
    if (e.key === "h" || e.key === "H") { setCinemaMode(!state.cinemaMode); return; }
    if (e.key === "g" || e.key === "G") { if (gemNShip) gemNShip.toggle(); return; }
    if (e.key === "Escape" && state.cinemaMode) { setCinemaMode(false); return; }
    if (e.key === "r" || e.key === "R") {
      if (flight) { flight.resetOrigin(); flight.freeFlight = false; syncFlightUI(); }
      const p = activePresetForU(state.targetUFocus);
      state.targetCamDist = p.camDist;
      return;
    }
    if (e.code >= "Digit1" && e.code <= "Digit8") {
      jumpToScale(Number(e.code.slice(5)));
      return;
    }
    if (FLIGHT_KEYS.has(e.code) && flight) {
      if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
      flight.onKeyDown(e.code);
      syncFlightUI();
    }
  });
  window.addEventListener("keyup", (e) => {
    if (flight && FLIGHT_KEYS.has(e.code)) flight.onKeyUp(e.code);
  });
  window.addEventListener("blur", () => {
    if (flight) flight.keys.clear();
  });

  const warpLevels = [
    { speed: 0.0, label: "Time: Epoch" },
    { speed: 0.45, label: "Time: Live" },
    { speed: 2.2, label: "Time: Warp" },
  ];
  let warpIdx = 0;
  document.getElementById("btn-warp").addEventListener("click", (e) => {
    warpIdx = (warpIdx + 1) % warpLevels.length;
    state.warpSpeed = warpLevels[warpIdx].speed;
    e.currentTarget.textContent = warpLevels[warpIdx].label;
    e.currentTarget.classList.toggle("pink-active", state.warpSpeed > 0);
  });

  document.getElementById("slider-cmb-alpha").addEventListener("input", (e) => {
    state.cmbAlpha = Number(e.target.value) / 100.0;
    document.getElementById("val-cmb-alpha").textContent = `${e.target.value}%`;
  });
  document.getElementById("slider-pt-gain").addEventListener("input", (e) => {
    state.pointGain = Number(e.target.value) / 100.0;
    document.getElementById("val-pt-gain").textContent = `${state.pointGain.toFixed(2)}x`;
  });

  // 3-Tab Left Flight Deck (Scales | Optics | Mission)
  document.querySelectorAll(".left-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.ltab;
      document.querySelectorAll(".left-tab").forEach((t) => t.classList.toggle("active", t === tab));
      document.querySelectorAll(".left-pane").forEach((p) => p.classList.toggle("active", p.id === `lpane-${target}`));
      const rb = document.querySelector(".rail-body");
      if (rb) rb.scrollTop = 0;
    });
  });

  // 3-Tab Right Telemetry Panel (Scanner | Physics | Archive)
  document.querySelectorAll(".right-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;
      document.querySelectorAll(".right-tab").forEach((t) => t.classList.toggle("active", t === tab));
      document.querySelectorAll(".tab-pane").forEach((p) => p.classList.toggle("active", p.id === `pane-${target}`));
      const pb = document.querySelector(".panel-body");
      if (pb) pb.scrollTop = 0;
    });
  });

  document.querySelectorAll(".quick-jump").forEach((btn) => {
    btn.addEventListener("click", () => findAndSelectQuery(btn.dataset.query));
  });

  document.getElementById("btn-mobile-layers").addEventListener("click", () => {
    document.getElementById("right-panel").classList.remove("mobile-open");
    document.getElementById("left-rail").classList.toggle("mobile-open");
  });
  document.getElementById("btn-mobile-info").addEventListener("click", () => {
    document.getElementById("left-rail").classList.remove("mobile-open");
    document.getElementById("right-panel").classList.toggle("mobile-open");
  });

  // Main WebGL2 Render Loop
  let lastFrameMs = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const rawDt = (now - lastFrameMs) / 1000.0;
    const dt = Math.min(0.1, rawDt);
    lastFrameMs = now;

    if (state.warpSpeed > 0) state.simTime += dt * state.warpSpeed;
    if (state.driftPlaying) {
      state.deepTimeKyr += dt * 22.0;
      if (state.deepTimeKyr > 100.0) state.deepTimeKyr = -100.0;
      deepTimeSlider.value = String(Math.round(state.deepTimeKyr));
      updateDeepTimeGeometry(state.deepTimeKyr);
    }
    if (state.voyageActive && !state.voyagePaused) {
      state.targetYaw += dt * 0.14;
      if (now - state.voyageTimer > 8500) {
        state.voyageTimer = now;
        applyVoyageChapter(state.voyageIdx + 1);
      }
    }

    // 6-DOF Inertial Flight & Angular-Momentum Step
    if (flight) {
      flight.step(dt, state);
      if (flight.freeFlight !== lastFreeFlightState) {
        lastFreeFlightState = flight.freeFlight;
        syncFlightUI();
      }
    }

    // Frame-rate independent smooth camera & scale easing (snaps crisply on low-FPS software renderers!)
    const easeK = rawDt > 0.20 ? 1.0 : (1.0 - Math.exp(-rawDt * 9.5));
    state.uFocus += (state.targetUFocus - state.uFocus) * easeK;
    state.camDist += (state.targetCamDist - state.camDist) * easeK;
    if (!state.dragging) {
      state.yaw += (state.targetYaw - state.yaw) * easeK;
      state.pitch += (state.targetPitch - state.pitch) * easeK;
    }

    const target = flight ? flight.offset : [0, 0, 0];
    const eye = [
      target[0] + state.camDist * Math.cos(state.pitch) * Math.cos(state.yaw),
      target[1] + state.camDist * Math.sin(state.pitch),
      target[2] + state.camDist * Math.cos(state.pitch) * Math.sin(state.yaw),
    ];
    const fovDeg = flight ? flight.fovDeg : 52.0;
    const proj = mat4Perspective((fovDeg * Math.PI) / 180, widthCss / Math.max(heightCss, 1), 0.04, 120.0);
    const view = mat4LookAt(eye, target, [0, 1, 0]);
    const mvp = mat4Mul(proj, view);
    lastMvp = mvp;

    if (flight) {
      const velEl = document.getElementById("dock-velocity");
      if (velEl) {
        velEl.textContent = flight.formatSpeedLabel(state.uFocus);
        velEl.classList.toggle("warp", flight.warpFactor > 0.28);
      }
      const pDistEl = document.getElementById("pilot-dist-val");
      if (pDistEl) pDistEl.textContent = flight.formatTotalDistance();
      audio.updateWarp(flight.warpFactor, flight.speedNorm);
    }

    // Begin HDR Scene FBO (falls back seamlessly to screen FBO if unavailable)
    const useHdr = Boolean(hdrPipeline && hdrPipeline.ready && state.hdrBloom);
    if (useHdr) {
      hdrPipeline.beginScene();
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.012, 0.015, 0.026, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }

    // 1. Planck 2018 CMB Dome (physically scaled: deep velvet space inside Scales 1-5, radiant microwave sky at Cosmic Web / CMB Horizon!)
    const cmbScaleFade = Math.max(0.0, Math.min(1.0, (state.uFocus - 16.5) / 3.8));
    const effectiveCmbAlpha = state.cmbAlpha * (0.04 + 0.74 * cmbScaleFade * cmbScaleFade);
    if (state.showCMB && cmbTexReady && effectiveCmbAlpha > 0.01) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(cmbProg);
      gl.bindVertexArray(cmbSphere.vao);
      gl.uniformMatrix4fv(gl.getUniformLocation(cmbProg, "uMVP"), false, mvp);
      const cmbRad = state.linearMode ? 12.0 : Math.max(4.6, CMB_LOG_U * (18.0 / Math.max(state.uFocus, 1.4)) * 0.22);
      gl.uniform1f(gl.getUniformLocation(cmbProg, "uRadius"), Math.min(28.0, cmbRad));
      gl.uniform1f(gl.getUniformLocation(cmbProg, "uAlpha"), effectiveCmbAlpha);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cmbTex);
      gl.uniform1i(gl.getUniformLocation(cmbProg, "uTex"), 0);
      gl.drawElements(gl.TRIANGLES, cmbSphere.count, gl.UNSIGNED_SHORT, 0);
    }

    // 1b. Living Cosmos v6.0 3D Volumetric Celestial Bodies (Earth, Sun/Saturn, Exoplanets, Orion/Crab Nebulae, Milky Way/M31, GW170817)
    if (state.showVolumes && celestialVolumes) {
      celestialVolumes.render(mvp, eye, state.uFocus, state.linearMode, now * 0.001 + state.simTime, mapWorldPosition, state.landmarks, state.selected);
    }

    // 2. Galactic Grid & Zone of Avoidance Bands
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (state.showGrid) {
      gl.useProgram(gridProg);
      gl.bindVertexArray(gridBuf.vao);
      gl.uniformMatrix4fv(gl.getUniformLocation(gridProg, "uMVP"), false, mvp);
      gl.uniform1f(gl.getUniformLocation(gridProg, "uScale"), 1.0);
      gl.drawArrays(gl.LINES, 0, gridBuf.count);
    }
    if (state.zoeMode) {
      gl.useProgram(gridProg);
      gl.bindVertexArray(zoeBuf.vao);
      gl.uniformMatrix4fv(gl.getUniformLocation(gridProg, "uMVP"), false, mvp);
      gl.uniform1f(gl.getUniformLocation(gridProg, "uScale"), 1.0);
      gl.drawArrays(gl.LINES, 0, zoeBuf.count);
    }

    // 3. 3D Hipparcos Constellations, Orbits/Arms, and Deep-Time Gaia Proper-Motion Trails
    gl.useProgram(archProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(archProg, "uMVP"), false, mvp);
    gl.uniform1f(gl.getUniformLocation(archProg, "uFocus"), state.uFocus);
    gl.uniform1f(gl.getUniformLocation(archProg, "uLinearMode"), state.linearMode ? 1.0 : 0.0);
    if (state.showOrbits && orbitBuf.count > 0) {
      gl.bindVertexArray(orbitBuf.vao);
      gl.drawArrays(gl.LINES, 0, orbitBuf.count);
    }
    if (state.showConstellations && constBuf.count > 0) {
      gl.bindVertexArray(constBuf.vao);
      gl.drawArrays(gl.LINES, 0, constBuf.count);
    }
    if (driftTrailBuf.count > 0) {
      gl.bindVertexArray(driftTrailBuf.vao);
      gl.drawArrays(gl.LINES, 0, driftTrailBuf.count);
    }

    // 4. GPU Point Clouds (Primary 243k Lake + 6.5k Kirkwood/Trojans/TNOs + JWST/HST Sky Footprints)
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(ptProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(ptProg, "uMVP"), false, mvp);
    gl.uniform1f(gl.getUniformLocation(ptProg, "uFocus"), state.uFocus);
    gl.uniform1f(gl.getUniformLocation(ptProg, "uLinearMode"), state.linearMode ? 1.0 : 0.0);
    gl.uniform1f(gl.getUniformLocation(ptProg, "uScaleMask"), state.scaleMask);
    gl.uniform1f(gl.getUniformLocation(ptProg, "uUncertaintyMode"), state.uncertaintyMode ? 1.0 : 0.0);
    gl.uniform1f(gl.getUniformLocation(ptProg, "uZoeMode"), state.zoeMode ? 1.0 : 0.0);
    gl.uniform1f(gl.getUniformLocation(ptProg, "uPointGain"), state.pointGain);
    gl.uniform1f(gl.getUniformLocation(ptProg, "uDpr"), dpr);
    gl.uniform1f(gl.getUniformLocation(ptProg, "uTime"), state.simTime);

    if (state.pointCount > 0) {
      gl.bindVertexArray(ptVao);
      gl.drawArrays(gl.POINTS, 0, state.pointCount);
    }
    if (state.showZones && zonePtBuf.count > 0) {
      gl.bindVertexArray(zonePtBuf.vao);
      gl.drawArrays(gl.POINTS, 0, zonePtBuf.count);
    }
    if (state.showTelescopes && telePtBuf.count > 0) {
      gl.bindVertexArray(telePtBuf.vao);
      gl.drawArrays(gl.POINTS, 0, telePtBuf.count);
    }

    // 4b. Multi-Pass HDR Optical Bloom + ACES Filmic Tone Mapping Composite
    if (useHdr) {
      hdrPipeline.endSceneAndCompose(state.bloomStrength, 1.15);
    }

    // 5. Crisp 2D Landmark Labels, Solar Lagrange Markers, 3D Geodesic Ruler & v5.0 Obsidian Flight HUD
    octx.clearRect(0, 0, widthCss, heightCss);
    const padL = state.cinemaMode ? 24 : 268;
    const padR = state.cinemaMode ? widthCss - 120 : widthCss - 410;
    if (state.showLabels && state.landmarks.length) {
      octx.font = "600 11px system-ui, sans-serif";
      const drawn = [];
      const activePreset = activePresetForU(state.uFocus);
      for (let i = 0; i < state.landmarks.length && drawn.length < 20; i++) {
        const obj = state.landmarks[i];
        const bit = 1 << (obj.scale_id - 1);
        if ((state.scaleMask & bit) === 0) continue;
        if (obj.scale_id !== activePreset.id && !(state.selected && state.selected.uid === obj.uid)) continue;
        const [wx, wy, wz, vis] = mapWorldPosition(obj.ux, obj.uy, obj.uz, state.uFocus, state.linearMode);
        if (vis < 0.5) continue;
        const p = projectPoint(mvp, wx, wy, wz, widthCss, heightCss);
        if (!p || p.sx < padL || p.sx > padR || p.sy < 112 || p.sy > heightCss - 96) continue;
        let overlap = false;
        for (const d of drawn) {
          if (Math.abs(d.sx - p.sx) < 118 && Math.abs(d.sy - p.sy) < 22) { overlap = true; break; }
        }
        if (overlap) continue;
        drawn.push(p);
        octx.fillStyle = "rgba(96, 165, 250, 0.92)";
        octx.beginPath(); octx.arc(p.sx, p.sy, 2.5, 0, Math.PI * 2); octx.fill();
        octx.fillStyle = "rgba(248, 250, 252, 0.90)";
        octx.fillText(obj.name.slice(0, 24), p.sx + 7, p.sy + 3.5);
      }
    }

    // Lagrange & Heliopause markers when near Solar System scale
    if (state.showZones && state.showLabels && state.v3 && state.v3.lagrange_markers && state.uFocus >= 4.6 && state.uFocus <= 8.2) {
      octx.font = "600 10.5px monospace";
      for (const lm of state.v3.lagrange_markers) {
        const [wx, wy, wz, vis] = mapWorldPosition(lm.pos[0], lm.pos[1], lm.pos[2], state.uFocus, state.linearMode);
        if (vis < 0.5) continue;
        const p = projectPoint(mvp, wx, wy, wz, widthCss, heightCss);
        if (!p || p.sx < padL || p.sx > padR || p.sy < 112 || p.sy > heightCss - 96) continue;
        octx.strokeStyle = lm.c; octx.lineWidth = 1.4;
        octx.strokeRect(p.sx - 4, p.sy - 4, 8, 8);
        octx.fillStyle = lm.c;
        octx.fillText(lm.name, p.sx + 9, p.sy + 3.5);
      }
    }

    // 3D Geodesic Distance Ruler Line (A -> B)
    if (state.rulerA && state.rulerB) {
      const a = state.rulerA, b = state.rulerB;
      const [ax, ay, az, avis] = mapWorldPosition(a.ux ?? a.ux_log ?? 0, a.uy ?? a.uy_log ?? 0, a.uz ?? a.uz_log ?? 0, state.uFocus, state.linearMode);
      const [bx, by, bz, bvis] = mapWorldPosition(b.ux ?? b.ux_log ?? 0, b.uy ?? b.uy_log ?? 0, b.uz ?? b.uz_log ?? 0, state.uFocus, state.linearMode);
      if (avis > 0.5 && bvis > 0.5) {
        const pA = projectPoint(mvp, ax, ay, az, widthCss, heightCss);
        const pB = projectPoint(mvp, bx, by, bz, widthCss, heightCss);
        if (pA && pB) {
          const gLine = octx.createLinearGradient(pA.sx, pA.sy, pB.sx, pB.sy);
          gLine.addColorStop(0, "#EC4899"); gLine.addColorStop(1, "#60A5FA");
          octx.strokeStyle = gLine; octx.lineWidth = 2.0; octx.setLineDash([6, 4]);
          octx.beginPath(); octx.moveTo(pA.sx, pA.sy); octx.lineTo(pB.sx, pB.sy); octx.stroke();
          octx.setLineDash([]);
          octx.fillStyle = "#EC4899"; octx.beginPath(); octx.arc(pA.sx, pA.sy, 4.5, 0, Math.PI * 2); octx.fill();
          octx.fillStyle = "#60A5FA"; octx.beginPath(); octx.arc(pB.sx, pB.sy, 4.5, 0, Math.PI * 2); octx.fill();
          const mx = 0.5 * (pA.sx + pB.sx), my = 0.5 * (pA.sy + pB.sy);
          const pA3 = logUToGalPc(a.ux ?? a.ux_log ?? 0, a.uy ?? a.uy_log ?? 0, a.uz ?? a.uz_log ?? 0);
          const pB3 = logUToGalPc(b.ux ?? b.ux_log ?? 0, b.uy ?? b.uy_log ?? 0, b.uz ?? b.uz_log ?? 0);
          const d3d = Math.hypot(pA3[0] - pB3[0], pA3[1] - pB3[1], pA3[2] - pB3[2]);
          const lbl = `${formatDistancePc(d3d)} · ${formatLightTravelPc(d3d)}`;
          octx.font = "700 11px monospace";
          const tw = octx.measureText(lbl).width + 14;
          const lx = Math.max(285 + tw / 2, Math.min(widthCss - 342 - tw / 2, mx));
          const ly = Math.max(88, Math.min(heightCss - 108, my));
          octx.fillStyle = "rgba(11, 13, 22, 0.92)";
          octx.fillRect(lx - tw / 2, ly - 11, tw, 20);
          octx.strokeStyle = "rgba(236, 72, 153, 0.78)"; octx.lineWidth = 1;
          octx.strokeRect(lx - tw / 2, ly - 11, tw, 20);
          octx.fillStyle = "#F8FAFC";
          octx.fillText(lbl, lx - tw / 2 + 7, ly + 3);
        }
      }
    }

    if (state.selected) {
      const s = state.selected;
      const [wx, wy, wz, vis] = mapWorldPosition(s.ux ?? s.ux_log ?? 0, s.uy ?? s.uy_log ?? 0, s.uz ?? s.uz_log ?? 0, state.uFocus, state.linearMode);
      if (vis > 0.5) {
        const p = projectPoint(mvp, wx, wy, wz, widthCss, heightCss);
        if (p) {
          octx.strokeStyle = "#EC4899"; octx.lineWidth = 1.8;
          octx.beginPath(); octx.arc(p.sx, p.sy, 11, 0, Math.PI * 2); octx.stroke();
          octx.fillStyle = "#F8FAFC"; octx.font = "700 12px system-ui, sans-serif";
          octx.fillText(s.name, p.sx + 16, p.sy + 4);
        }
      }
    }

    // 5b. Living Cosmos v5.0 Obsidian Flight HUD (Galactic Compass Tape, Reticle, Hover Lock, Warp Streaks, Scanner Pulse, Toast)
    if (flight) {
      flight.drawFlightHUD(octx, widthCss, heightCss, state, mvp, mapWorldPosition, projectPoint, now * 0.001);
    }

    // 5c. Synchronous Live HDR + HUD Flight Postcard Snapshot (zero black frames, zero preserveDrawingBuffer overhead!)
    if (pendingPostcardCb) {
      const cb = pendingPostcardCb;
      pendingPostcardCb = null;
      try {
        const pc = document.createElement("canvas");
        pc.width = 1200;
        pc.height = 675;
        const pctx = pc.getContext("2d");
        pctx.fillStyle = "#030407";
        pctx.fillRect(0, 0, 1200, 675);
        pctx.drawImage(canvas, 0, 0, 1200, 675);
        pctx.drawImage(overlay, 0, 0, 1200, 675);
        // Sleek Obsidian Flight Postcard Footer Strip
        pctx.fillStyle = "rgba(4, 5, 9, 0.86)";
        pctx.fillRect(0, 619, 1200, 56);
        const triGrad = pctx.createLinearGradient(0, 619, 1200, 619);
        triGrad.addColorStop(0.0, "#2563EB");
        triGrad.addColorStop(0.5, "rgba(248,250,252,0.55)");
        triGrad.addColorStop(1.0, "#EC4899");
        pctx.fillStyle = triGrad;
        pctx.fillRect(0, 619, 1200, 2);
        pctx.fillStyle = "#F8FAFC";
        pctx.font = "700 17px system-ui, sans-serif";
        pctx.fillText("Nuclide Research |||  Living Cosmos v6.0", 24, 653);
        const pPreset = activePresetForU(state.uFocus);
        const rPc = LOG_R0_PC * (Math.pow(10, state.uFocus) - 1);
        const lDeg = (((-state.yaw * 180) / Math.PI) % 360 + 360) % 360;
        const bDeg = (state.pitch * 180) / Math.PI;
        const locLbl = state.selected ? state.selected.name : `Scale ${pPreset.id}: ${pPreset.name}`;
        const discN = flight ? flight.discovered.size : 0;
        pctx.fillStyle = "#94A3B8";
        pctx.font = "600 13px ui-monospace, monospace";
        pctx.textAlign = "right";
        pctx.fillText(
          `${locLbl}  ·  ${formatDistancePc(rPc)}  ·  l ${lDeg.toFixed(1)}° b ${bDeg >= 0 ? "+" : ""}${bDeg.toFixed(1)}°  ·  Beacons ${discN}/12`,
          1176,
          652
        );
        const dataUrl = pc.toDataURL("image/png");
        pc.toBlob((blob) => cb(dataUrl, blob), "image/png");
      } catch (_err) {}
    }

    state.fpsFrames++;
    if (now - state.fpsLast >= 500) {
      state.fpsVal = Math.round((state.fpsFrames * 1000) / (now - state.fpsLast));
      document.getElementById("kpi-fps").textContent = `${state.fpsVal} fps`;
      state.fpsFrames = 0;
      state.fpsLast = now;
    }
  }

  // Hydrate Data Lake + Living Cosmos v3.0 Kinematics & Deep Layers
  async function boot() {
    try {
      const [sumResp, lmResp, binResp, geoResp, v3Resp] = await Promise.all([
        fetch("data/universe_summary.json"),
        fetch("data/universe_landmarks.json"),
        fetch("data/universe_points.bin"),
        fetch("data/universe_geometry.json"),
        fetch("data/living_cosmos_v3_kinematics.json").catch(() => null),
      ]);
      state.summary = await sumResp.json();
      state.landmarks = await lmResp.json();
      state.geometry = await geoResp.json();
      if (v3Resp && v3Resp.ok) state.v3 = await v3Resp.json();

      const buf = await binResp.arrayBuffer();
      const f32 = new Float32Array(buf);
      state.pointCount = Math.floor(f32.length / 10);

      gl.bindVertexArray(ptVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, ptVbo);
      gl.bufferData(gl.ARRAY_BUFFER, f32, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);
      gl.bindVertexArray(null);

      // Build GPU line buffers for 3D Constellations (DYNAMIC_DRAW for +/-100 kyr Drift!)
      const cFloats = [];
      for (const c of state.geometry.constellations || []) {
        for (const s of c.segments || []) {
          cFloats.push(s[0], s[1], s[2], 0.55, 0.78, 1.0, 0.65);
          cFloats.push(s[3], s[4], s[5], 0.55, 0.78, 1.0, 0.65);
        }
      }
      if (cFloats.length) constBuf = buildLineVao(cFloats, gl.DYNAMIC_DRAW);

      // Build GPU line buffers for Solar System Orbits, Voyager Tracks, and Milky Way Spiral Arms
      const oFloats = [];
      for (const orb of state.geometry.solar_orbits || []) {
        const [r, g, b] = hexToRgb01(orb.color_hex);
        const pts = orb.points || [];
        for (let i = 0; i < pts.length; i++) {
          const p0 = pts[i], p1 = pts[(i + 1) % pts.length];
          oFloats.push(p0[0], p0[1], p0[2], r, g, b, 0.42, p1[0], p1[1], p1[2], r, g, b, 0.42);
        }
      }
      for (const tr of state.geometry.probe_tracks || []) {
        const pts = tr.points || [];
        for (let i = 0; i < pts.length - 1; i++) {
          const p0 = pts[i], p1 = pts[i + 1];
          oFloats.push(p0[0], p0[1], p0[2], 0.94, 0.34, 0.66, 0.85, p1[0], p1[1], p1[2], 0.94, 0.34, 0.66, 0.85);
        }
      }
      for (const arm of state.geometry.milky_way_arms || []) {
        const [r, g, b] = hexToRgb01(arm.color_hex);
        const pts = arm.points || [];
        for (let i = 0; i < pts.length - 1; i++) {
          const p0 = pts[i], p1 = pts[i + 1];
          oFloats.push(p0[0], p0[1], p0[2], r, g, b, 0.28, p1[0], p1[1], p1[2], r, g, b, 0.28);
        }
      }
      if (oFloats.length) orbitBuf = buildLineVao(oFloats);

      // Build v3.0 Solar System Kirkwood / Trojan / Kuiper TNO GPU Point Buffer (Scale 2)
      if (state.v3 && state.v3.solar_zones && state.v3.solar_zones.length) {
        const zFloats = [];
        for (const z of state.v3.solar_zones) {
          const [r, g, b] = hexToRgb01(z.c);
          const sz = z.z.includes("Trojan") || z.z.includes("Kuiper") ? 2.4 : 1.7;
          zFloats.push(z.ux, z.uy, z.uz, r, g, b, sz, 2.0, 0.0, 1.0);
        }
        zonePtBuf = buildPointLayerVao(zFloats);
      }

      // Build v3.0 JWST + Hubble Space Telescope Calibrated Sky Footprints (Scale 9 = always unmasked when toggled)
      if (state.v3 && state.v3.jwst_hst_pointings && state.v3.jwst_hst_pointings.length) {
        const tFloats = [];
        for (const tp of state.v3.jwst_hst_pointings) {
          const [r, g, b] = hexToRgb01(tp.c);
          tFloats.push(tp.ux, tp.uy, tp.uz, r, g, b, tp.m === "JWST" ? 3.2 : 2.6, 9.0, 0.0, 1.0);
        }
        telePtBuf = buildPointLayerVao(tFloats);
      }

      // Populate HUD
      const totalGpu = state.pointCount + zonePtBuf.count + telePtBuf.count;
      document.getElementById("kpi-total").textContent = state.summary.total_lake_objects.toLocaleString();
      document.getElementById("kpi-webgl").textContent = totalGpu.toLocaleString();
      const visPtsEl = document.getElementById("dock-visible-pts");
      if (visPtsEl) visPtsEl.textContent = totalGpu.toLocaleString();
      renderBeaconList();
      syncFlightUI();

      const scaleList = document.getElementById("scale-list");
      scaleList.innerHTML = "";
      for (const s of state.summary.scales) {
        const row = document.createElement("div"); row.className = "scale-row";
        const jbtn = document.createElement("button");
        jbtn.type = "button"; jbtn.className = "scale-jump-btn"; jbtn.dataset.scaleId = String(s.scale_id);
        jbtn.innerHTML = `<span>${s.scale_id}. ${s.scale_name}</span><span class="scale-count">${s.total_objects.toLocaleString()}</span>`;
        jbtn.addEventListener("click", () => jumpToScale(s.scale_id));
        const eye = document.createElement("button");
        eye.type = "button"; eye.className = "scale-eye"; eye.dataset.scaleId = String(s.scale_id); eye.textContent = "ON";
        eye.addEventListener("click", () => {
          const bit = 1 << (s.scale_id - 1);
          state.scaleMask ^= bit;
          const on = (state.scaleMask & bit) !== 0;
          eye.classList.toggle("muted", !on);
          eye.textContent = on ? "ON" : "OFF";
        });
        row.appendChild(jbtn); row.appendChild(eye); scaleList.appendChild(row);
      }

      const assetsBox = document.getElementById("local-assets-list");
      assetsBox.innerHTML = "";
      for (const a of state.summary.local_space_assets || []) {
        const card = document.createElement("div"); card.className = "asset-card";
        card.innerHTML = `<div class="asset-title"></div><div class="asset-meta"></div><div class="asset-notes"></div>`;
        card.querySelector(".asset-title").textContent = a.title;
        card.querySelector(".asset-meta").textContent = `${a.storage_tier} · ${a.category} · ${a.verified_present ? "VERIFIED" : "OFFLINE"}`;
        card.querySelector(".asset-notes").textContent = a.notes;
        assetsBox.appendChild(card);
      }

      if (state.v3 && state.v3.kirkwood_summary) drawKirkwoodChart(state.v3.kirkwood_summary);
      drawPlanckTTChart(state.summary.planck_tt_spectrum);
      drawZoeChart(state.summary.zoe_2mrs_profile);
      drawSnrChart(state.summary.stellar_parallax_snr_tiers);
      drawBlackbodySpectrum(5772);

      syncScaleUI();
      syncToggleButtons();

      // Mount Embedded GEM-N Ship Computer (YouTube Holoscreen + Social Comms + GEM-N OS Shell)
      if (window.LivingCosmosGemN) {
        const bridge = {
          getSnapshot: () => {
            const p = activePresetForU(state.uFocus);
            const rPc = LOG_R0_PC * (Math.pow(10, state.uFocus) - 1);
            const lDeg = (((-state.yaw * 180) / Math.PI) % 360 + 360) % 360;
            const bDeg = (state.pitch * 180) / Math.PI;
            return {
              scaleId: p.id,
              scaleLabel: `Scale ${p.id}: ${p.name}`,
              scaleDist: formatDistancePc(rPc),
              selectedName: state.selected ? state.selected.name : "",
              selectedDist: state.selected ? formatDistancePc(state.selected.dist_pc) : "",
              lDeg,
              bDeg,
              freeFlight: Boolean(flight && flight.freeFlight),
              fovDeg: flight ? flight.fovDeg : 52.0,
              speedLabel: flight ? flight.formatSpeedLabel(state.uFocus) : "0.00 km/s",
              discoveries: flight ? flight.discovered.size : 0,
              totalBeacons: window.LivingCosmosFlight ? window.LivingCosmosFlight.COSMIC_BEACONS.length : 12,
              pilotRank: flight ? flight.getPilotRank() : "Orbital Cadet",
              totalDistLabel: flight ? flight.formatTotalDistance() : "0.00 AU",
            };
          },
          flyToQuery: (q) => findAndSelectQuery(q),
          jumpToScale: (n) => jumpToScale(n),
          nextBeacon: () => { if (flight) flyToBeacon(flight.nextUnvisitedBeacon()); },
          setDrift: (kyr) => {
            state.driftPlaying = false;
            state.deepTimeKyr = kyr;
            deepTimeSlider.value = String(Math.round(kyr));
            updateDeepTimeGeometry(kyr);
          },
          toggleCinema: () => setCinemaMode(!state.cinemaMode),
          toggleAudio: () => {
            const btn = document.getElementById("btn-audio");
            if (btn) btn.click();
          },
          requestPostcard: (cb) => { pendingPostcardCb = cb; },
        };
        gemNShip = new window.LivingCosmosGemN.GemNShipComputer(bridge);
      }

      banner.classList.add("hidden");
      requestAnimationFrame(frame);
    } catch (err) {
      banner.textContent = `Error loading Living Cosmos v5.0: ${err.message}`;
    }
  }

  boot();
})();
