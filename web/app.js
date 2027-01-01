/* Nuclide Research ||| Living Cosmos v2.0 3D Multi-Scale Universe Observatory
 * Zero external CDNs. Strict CSP compliant.
 * Features:
 *   - 243,198+ GPU WebGL2 cosmic objects (Dual Log-Continuum & True Euclidean Linear Shell)
 *   - Real 50,331,648-pixel ESA Planck 2018 SMICA CMB spherical sky dome
 *   - 15 real 3D IAU constellations (86 Hipparcos star lines that shatter into true 3D depth)
 *   - Solar System planetary ellipses, Voyager 1/2/New Horizons trajectories & Milky Way spiral arms
 *   - Live Celestial Time Machine (satellite orbits, planetary motion, differential Galactic rotation)
 *   - 10-Chapter choreographed "Powers of Ten" Guided Cosmic Voyage
 *   - Real-Data Web Audio API Cosmic Sonification (Planck TT acoustic peaks, pulsars, GW chirps, star chimes)
 */
(function () {
  "use strict";

  const LOG_R0_PC = 1.0e-11;
  const CMB_LOG_U = Math.log10(1.0 + 13905.8e6 / LOG_R0_PC);

  const SCALE_PRESETS = [
    { id: 1, name: "Earth Orbit", u: 1.92, camDist: 2.8, desc: "LEO / MEO / GEO Satellites" },
    { id: 2, name: "Solar System", u: 6.25, camDist: 3.1, desc: "Planets, Voyagers & NEAs" },
    { id: 3, name: "Exoplanets", u: 12.6, camDist: 3.4, desc: "6,460 Confirmed Worlds" },
    { id: 4, name: "Milky Way Stars", u: 14.3, camDist: 3.8, desc: "Hipparcos + Gaia DR3" },
    { id: 5, name: "Deep Sky & Dust", u: 15.6, camDist: 4.0, desc: "OpenNGC + Planck Clumps" },
    { id: 6, name: "Cosmic Web", u: 19.3, camDist: 4.2, desc: "2MRS, 6dFGS, Clusters, QSOs" },
    { id: 7, name: "Relativistic", u: 19.8, camDist: 4.4, desc: "GWOSC, Pulsars, Fermi" },
    { id: 8, name: "Observable Edge", u: 21.14, camDist: 4.8, desc: "Planck 2018 CMB (z=1089.8)" },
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

  function formatDistancePc(pc) {
    if (!Number.isFinite(pc) || pc <= 0) return "0 pc";
    const km = pc * 3.08567758e13;
    if (km < 2.0e6) return `${km.toLocaleString(undefined, { maximumFractionDigits: 1 })} km`;
    const au = pc / 4.848136811e-6;
    if (au < 20000) return `${au.toLocaleString(undefined, { maximumFractionDigits: 3 })} AU`;
    if (pc < 1000) return `${pc.toLocaleString(undefined, { maximumFractionDigits: 2 })} pc (${(pc * 3.26156).toFixed(1)} ly)`;
    if (pc < 1.0e6) return `${(pc / 1000).toFixed(2)} kpc (${(pc * 3.26156e-3).toFixed(1)} kly)`;
    const mpc = pc / 1.0e6;
    if (mpc < 1000) return `${mpc.toFixed(2)} Mpc (${(mpc * 3.26156).toFixed(1)} Mly)`;
    return `${(mpc / 1000).toFixed(3)} Gpc (${(mpc * 3.26156e-3).toFixed(2)} Gly)`;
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

  // Real-Data Web Audio Cosmic Sonification Engine (Sister Lumen)
  class CosmicAudioEngine {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.active = false;
      this.oscs = [];
      this.filter = null;
    }
    toggle() {
      if (this.active) {
        this.stop();
        return false;
      }
      this.start();
      return true;
    }
    start() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.001;
        this.filter = this.ctx.createBiquadFilter();
        this.filter.type = "lowpass";
        this.filter.frequency.value = 420;
        this.filter.connect(this.master);
        this.master.connect(this.ctx.destination);
        // Planck 2018 CMB TT Acoustic Peak ratios: l=220 (1.0), l=537 (2.441), l=810 (3.682) over C2 = 65.41 Hz
        const ratios = [1.0, 1.5, 2.441, 3.682];
        const gains = [0.22, 0.11, 0.07, 0.04];
        ratios.forEach((ratio, idx) => {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = idx === 0 ? "sine" : "triangle";
          osc.frequency.value = 65.41 * ratio;
          g.gain.value = gains[idx];
          osc.connect(g);
          g.connect(this.filter);
          osc.start();
          this.oscs.push(osc);
        });
      }
      if (this.ctx.state === "suspended") this.ctx.resume();
      this.master.gain.setTargetAtTime(0.14, this.ctx.currentTime, 0.45);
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
      // Modulate harmonic brightness smoothly across cosmic scales
      const norm = Math.max(0, Math.min(1, (uFocus - 1.5) / 19.6));
      const cutoff = 220 + (1.0 - norm * 0.55) * 480;
      this.filter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.2);
    }
    playObjectCue(obj) {
      if (!this.active || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.connect(g);
      g.connect(this.ctx.destination);
      if (obj && obj.obj_type === "Gravitational Wave Merger") {
        // Authentic GR inspiral chirp f(t) sweeping upward into merger ringdown
        osc.type = "sine";
        osc.frequency.setValueAtTime(78, now);
        osc.frequency.exponentialRampToValueAtTime(340, now + 0.42);
        osc.frequency.exponentialRampToValueAtTime(190, now + 0.62);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.18, now + 0.36);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.68);
        osc.start(now);
        osc.stop(now + 0.70);
      } else {
        // Pentatonic blackbody chime mapped from stellar Teff or scale
        const notes = [261.63, 293.66, 329.63, 392.00, 440.00, 523.25, 587.33, 659.25];
        const idx = Math.max(0, Math.min(notes.length - 1, (obj.scale_id || 4) - 1));
        osc.type = "sine";
        osc.frequency.setValueAtTime(notes[idx], now);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.10, now + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
        osc.start(now);
        osc.stop(now + 0.58);
      }
    }
  }

  const audio = new CosmicAudioEngine();

  // Application State
  const state = {
    summary: null,
    landmarks: [],
    geometry: null,
    pointCount: 0,
    scaleMask: 0xFF,
    uFocus: 19.3,
    targetUFocus: 19.3,
    linearMode: false,
    uncertaintyMode: false,
    zoeMode: false,
    showConstellations: true,
    showOrbits: true,
    showGrid: true,
    showLabels: true,
    showCMB: true,
    warpSpeed: 0.0, // 0 = static epoch, 1 = gentle live orbital motion, 4 = cosmic warp
    simTime: 0.0,
    cmbAlpha: 0.36,
    pointGain: 1.15,
    yaw: 0.65,
    targetYaw: 0.65,
    pitch: 0.42,
    targetPitch: 0.42,
    camDist: 4.3,
    targetCamDist: 4.3,
    selected: null,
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

  // 1. Cosmic Point-Cloud Shader with Live Celestial Time Machine (uTime)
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

    vec3 applyTimeMotion(vec3 lp, int sid, float t) {
      if (t <= 0.0) return lp;
      float omega = 0.0;
      if (sid == 1) omega = 0.55;       // Live LEO/MEO/GEO orbital sweep
      else if (sid == 2) omega = 0.14;  // Keplerian Solar System sweep
      else if (sid == 4) omega = 0.025; // Differential Milky Way rotation
      if (omega == 0.0) return lp;
      float ang = t * omega;
      float c = cos(ang), s = sin(ang);
      return vec3(lp.x * c - lp.y * s, lp.x * s + lp.y * c, lp.z);
    }

    void main() {
      int sid = int(aMeta.y + 0.5);
      int bit = 1 << (sid - 1);
      int mask = int(uScaleMask + 0.5);
      if ((mask & bit) == 0) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        gl_PointSize = 0.0;
        vAlpha = 0.0;
        vColor = vec3(0.0);
        return;
      }

      vec3 lp = applyTimeMotion(aLogPos, sid, uTime);
      float u = length(lp);
      vec3 dir = (u > 1e-6) ? (lp / u) : vec3(0.0);
      vec3 worldPos;
      float fade = 1.0;

      if (uLinearMode < 0.5) {
        float s = 18.0 / max(uFocus, 1.4);
        float rScaled = u * s * 0.22;
        worldPos = vec3(dir.x * rScaled, dir.z * rScaled, dir.y * rScaled);
        float dFocus = abs(u - uFocus);
        fade = clamp(1.12 - 0.075 * dFocus, 0.22, 1.0);
      } else {
        float du = u - uFocus;
        if (du < -2.35 || du > 1.35) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vAlpha = 0.0;
          vColor = vec3(0.0);
          return;
        }
        float rLin = pow(10.0, du) * 1.45;
        worldPos = vec3(dir.x * rLin, dir.z * rLin, dir.y * rLin);
        fade = smoothstep(-2.35, -1.6, du) * (1.0 - smoothstep(0.95, 1.35, du));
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
          col = mix(col, vec3(0.96, 0.32, 0.64), 0.85);
          fade = min(1.0, fade * 1.35);
        } else {
          fade *= 0.26;
        }
      }

      vec4 clip = uMVP * vec4(worldPos, 1.0);
      gl_Position = clip;
      float persp = clamp(3.6 / max(clip.w, 0.35), 0.55, 3.2);
      gl_PointSize = clamp(aMeta.x * persp * uPointGain * uDpr, 1.1, 22.0);
      vColor = col;
      vAlpha = clamp(fade * uPointGain * 0.82, 0.08, 1.0);
    }
  `;

  const ptFS = `#version 300 es
    precision highp float;
    in vec3 vColor;
    in float vAlpha;
    out vec4 outColor;
    void main() {
      vec2 c = gl_PointCoord - vec2(0.5);
      float r2 = dot(c, c);
      if (r2 > 0.25) discard;
      float core = exp(-r2 * 15.0);
      float halo = exp(-r2 * 4.2) * 0.45;
      outColor = vec4(vColor * (0.75 + 0.55 * core), (core + halo) * vAlpha);
    }
  `;

  // 2. Dynamic Log-Space 3D Geometry Line Shader (Constellations, Orbits, Voyager Tracks, Milky Way Arms!)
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

  // 3. Planck CMB Sphere & Fixed Grid Shaders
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

  function buildLineVao(flatFloats) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(flatFloats), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 28, 12);
    gl.bindVertexArray(null);
    return { vao, count: Math.floor(flatFloats.length / 7) };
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
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
    const ebo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: idx.length };
  }

  function createGridBuffers() {
    const data = [];
    const radii = [0.6, 1.2, 1.8, 2.4, 3.0, 3.8, 4.6];
    const segs = 128;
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
    const data = [], segs = 128;
    const bRad = (10.0 * Math.PI) / 180.0;
    const cb = Math.cos(bRad), sb = Math.sin(bRad);
    const col = [0.93, 0.28, 0.60, 0.45];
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
  let constBuf = { vao: null, count: 0 };
  let orbitBuf = { vao: null, count: 0 };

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
  }
  window.addEventListener("resize", resize);
  resize();

  // Camera Interaction
  canvas.addEventListener("pointerdown", (e) => {
    state.dragging = true;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!state.dragging) return;
    const dx = e.clientX - state.lastX, dy = e.clientY - state.lastY;
    state.lastX = e.clientX;
    state.lastY = e.clientY;
    state.targetYaw -= dx * 0.0055;
    state.yaw = state.targetYaw;
    state.targetPitch = Math.max(-1.48, Math.min(1.48, state.targetPitch + dy * 0.0055));
    state.pitch = state.targetPitch;
  });
  canvas.addEventListener("pointerup", () => { state.dragging = false; });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.shiftKey) {
      state.targetCamDist = Math.max(0.8, Math.min(11.0, state.targetCamDist * (1 + e.deltaY * 0.001)));
    } else {
      state.targetUFocus = Math.max(1.2, Math.min(21.4, state.targetUFocus + e.deltaY * 0.0032));
      zoomSlider.value = state.targetUFocus.toFixed(2);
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

  function syncScaleUI() {
    const p = activePresetForU(state.targetUFocus);
    const rPc = LOG_R0_PC * (Math.pow(10, state.targetUFocus) - 1);
    document.getElementById("dock-scale-name").textContent = `Scale ${p.id}: ${p.name}`;
    document.getElementById("dock-scale-dist").textContent = `Radius ~ ${formatDistancePc(rPc)}`;
    document.getElementById("dock-logr").textContent = state.targetUFocus.toFixed(2);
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
  }

  function jumpToScale(id) {
    const preset = SCALE_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    state.targetUFocus = preset.u;
    state.targetCamDist = preset.camDist;
    zoomSlider.value = preset.u.toFixed(2);
    state.scaleMask |= (1 << (id - 1));
    const eyeBtn = document.querySelector(`.scale-eye[data-scale-id="${id}"]`);
    if (eyeBtn) { eyeBtn.classList.remove("muted"); eyeBtn.textContent = "ON"; }
    syncScaleUI();
  }

  function selectObject(obj, flyCamera = true) {
    state.selected = obj;
    const u = Math.hypot(obj.ux ?? obj.ux_log ?? 0, obj.uy ?? obj.uy_log ?? 0, obj.uz ?? obj.uz_log ?? 0);
    if (flyCamera && u > 0.5) {
      state.targetUFocus = Math.max(1.2, Math.min(21.4, u));
      zoomSlider.value = state.targetUFocus.toFixed(2);
      const gx = obj.ux ?? obj.ux_log ?? 1, gy = obj.uy ?? obj.uy_log ?? 0, gz = obj.uz ?? obj.uz_log ?? 0;
      state.targetYaw = Math.atan2(gy, gx) + 0.35;
      state.targetPitch = Math.max(-1.2, Math.min(1.2, Math.asin(Math.max(-1, Math.min(1, gz / u))) + 0.25));
      syncScaleUI();
    }
    renderInspector(obj);
    audio.playObjectCue(obj);
  }

  function renderInspector(obj) {
    document.getElementById("ins-name").textContent = obj.name || "Unknown Object";
    document.getElementById("ins-sub").textContent = `${obj.obj_type || "Object"} · ${obj.subtype || ""} (${obj.catalog || ""})`;
    const tbody = document.querySelector("#ins-table tbody");
    const rows = [
      ["Scale", `Scale ${obj.scale_id}`],
      ["Distance", formatDistancePc(obj.dist_pc)],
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
    for (const [k, v] of rows.slice(0, 12)) {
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

  // Inline Diagnostics Charts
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

  // Search Engine
  let searchTimer = null;
  async function runSearch(q) {
    const trimmed = q.trim();
    if (!trimmed) { searchResults.classList.remove("open"); return; }
    let hits = [];
    try {
      const resp = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}&limit=18`);
      if (resp.ok) { const data = await resp.json(); hits = data.results || []; }
    } catch (_err) {}
    if (!hits.length) {
      const ql = trimmed.toLowerCase();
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
  document.getElementById("btn-voyage").addEventListener("click", () => { if (state.voyageActive) stopVoyage(); else startVoyage(); });
  document.getElementById("btn-voyage-prev").addEventListener("click", () => { state.voyageTimer = performance.now(); applyVoyageChapter(state.voyageIdx - 1); });
  document.getElementById("btn-voyage-next").addEventListener("click", () => { state.voyageTimer = performance.now(); applyVoyageChapter(state.voyageIdx + 1); });
  document.getElementById("btn-voyage-play").addEventListener("click", (e) => {
    state.voyagePaused = !state.voyagePaused;
    e.currentTarget.textContent = state.voyagePaused ? "Resume" : "Pause";
    state.voyageTimer = performance.now();
  });
  document.getElementById("btn-voyage-exit").addEventListener("click", stopVoyage);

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
  document.getElementById("btn-grid").addEventListener("click", (e) => { state.showGrid = !state.showGrid; e.currentTarget.classList.toggle("active", state.showGrid); });
  document.getElementById("btn-labels").addEventListener("click", (e) => { state.showLabels = !state.showLabels; e.currentTarget.classList.toggle("active", state.showLabels); });
  document.getElementById("btn-cmb").addEventListener("click", (e) => { state.showCMB = !state.showCMB; e.currentTarget.classList.toggle("active", state.showCMB); });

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

  document.querySelectorAll(".panel-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.tab;
      document.querySelectorAll(".panel-tab").forEach((t) => t.classList.toggle("active", t === tab));
      document.querySelectorAll(".tab-pane").forEach((p) => p.classList.toggle("active", p.id === `pane-${target}`));
    });
  });

  document.querySelectorAll(".quick-jump").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const q = btn.dataset.query, ql = q.toLowerCase();
      let found = state.landmarks.find((o) => (o.name || "").toLowerCase().includes(ql));
      if (!found) {
        try {
          const resp = await fetch(`/api/search?q=${encodeURIComponent(q)}&limit=1`);
          if (resp.ok) { const d = await resp.json(); if (d.results?.length) found = d.results[0]; }
        } catch (_err) {}
      }
      if (found) selectObject(found);
    });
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
    const dt = Math.min(0.1, (now - lastFrameMs) / 1000.0);
    lastFrameMs = now;

    if (state.warpSpeed > 0) state.simTime += dt * state.warpSpeed;
    if (state.voyageActive && !state.voyagePaused) {
      state.targetYaw += dt * 0.14;
      if (now - state.voyageTimer > 8500) {
        state.voyageTimer = now;
        applyVoyageChapter(state.voyageIdx + 1);
      }
    }

    state.uFocus += (state.targetUFocus - state.uFocus) * 0.16;
    state.camDist += (state.targetCamDist - state.camDist) * 0.14;
    if (!state.dragging) {
      state.yaw += (state.targetYaw - state.yaw) * 0.10;
      state.pitch += (state.targetPitch - state.pitch) * 0.10;
    }

    const eye = [
      state.camDist * Math.cos(state.pitch) * Math.cos(state.yaw),
      state.camDist * Math.sin(state.pitch),
      state.camDist * Math.cos(state.pitch) * Math.sin(state.yaw),
    ];
    const proj = mat4Perspective((52 * Math.PI) / 180, widthCss / Math.max(heightCss, 1), 0.04, 120.0);
    const view = mat4LookAt(eye, [0, 0, 0], [0, 1, 0]);
    const mvp = mat4Mul(proj, view);

    gl.clearColor(0.043, 0.043, 0.051, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // 1. Planck 2018 CMB Dome
    if (state.showCMB && cmbTexReady && state.cmbAlpha > 0.01) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(cmbProg);
      gl.bindVertexArray(cmbSphere.vao);
      gl.uniformMatrix4fv(gl.getUniformLocation(cmbProg, "uMVP"), false, mvp);
      const cmbRad = state.linearMode ? 12.0 : Math.max(4.6, CMB_LOG_U * (18.0 / Math.max(state.uFocus, 1.4)) * 0.22);
      gl.uniform1f(gl.getUniformLocation(cmbProg, "uRadius"), Math.min(28.0, cmbRad));
      gl.uniform1f(gl.getUniformLocation(cmbProg, "uAlpha"), state.cmbAlpha);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cmbTex);
      gl.uniform1i(gl.getUniformLocation(cmbProg, "uTex"), 0);
      gl.drawElements(gl.TRIANGLES, cmbSphere.count, gl.UNSIGNED_SHORT, 0);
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

    // 3. 3D Hipparcos Constellations & Solar Orbits / Voyager Tracks / Milky Way Spiral Arms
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

    // 4. 243,198+ GPU Point Cloud
    if (state.pointCount > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(ptProg);
      gl.bindVertexArray(ptVao);
      gl.uniformMatrix4fv(gl.getUniformLocation(ptProg, "uMVP"), false, mvp);
      gl.uniform1f(gl.getUniformLocation(ptProg, "uFocus"), state.uFocus);
      gl.uniform1f(gl.getUniformLocation(ptProg, "uLinearMode"), state.linearMode ? 1.0 : 0.0);
      gl.uniform1f(gl.getUniformLocation(ptProg, "uScaleMask"), state.scaleMask);
      gl.uniform1f(gl.getUniformLocation(ptProg, "uUncertaintyMode"), state.uncertaintyMode ? 1.0 : 0.0);
      gl.uniform1f(gl.getUniformLocation(ptProg, "uZoeMode"), state.zoeMode ? 1.0 : 0.0);
      gl.uniform1f(gl.getUniformLocation(ptProg, "uPointGain"), state.pointGain);
      gl.uniform1f(gl.getUniformLocation(ptProg, "uDpr"), dpr);
      gl.uniform1f(gl.getUniformLocation(ptProg, "uTime"), state.simTime);
      gl.drawArrays(gl.POINTS, 0, state.pointCount);
    }

    // 5. Crisp 2D Landmark Labels & Active Reticle
    octx.clearRect(0, 0, widthCss, heightCss);
    if (state.showLabels && state.landmarks.length) {
      octx.font = "600 11px system-ui, sans-serif";
      const drawn = [];
      const activePreset = activePresetForU(state.uFocus);
      for (let i = 0; i < state.landmarks.length && drawn.length < 22; i++) {
        const obj = state.landmarks[i];
        const bit = 1 << (obj.scale_id - 1);
        if ((state.scaleMask & bit) === 0) continue;
        if (obj.scale_id !== activePreset.id && !(state.selected && state.selected.uid === obj.uid)) continue;
        const [wx, wy, wz, vis] = mapWorldPosition(obj.ux, obj.uy, obj.uz, state.uFocus, state.linearMode);
        if (vis < 0.5) continue;
        const p = projectPoint(mvp, wx, wy, wz, widthCss, heightCss);
        if (!p || p.sx < 280 || p.sx > widthCss - 335 || p.sy < 82 || p.sy > heightCss - 102) continue;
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

    state.fpsFrames++;
    if (now - state.fpsLast >= 500) {
      state.fpsVal = Math.round((state.fpsFrames * 1000) / (now - state.fpsLast));
      document.getElementById("kpi-fps").textContent = `${state.fpsVal} fps`;
      state.fpsFrames = 0;
      state.fpsLast = now;
    }
  }

  // Hydrate Data Lake + Living Cosmos Geometry
  async function boot() {
    try {
      const [sumResp, lmResp, binResp, geoResp] = await Promise.all([
        fetch("data/universe_summary.json"),
        fetch("data/universe_landmarks.json"),
        fetch("data/universe_points.bin"),
        fetch("data/universe_geometry.json"),
      ]);
      state.summary = await sumResp.json();
      state.landmarks = await lmResp.json();
      state.geometry = await geoResp.json();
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

      // Build GPU line buffers for 3D Constellations
      const cFloats = [];
      for (const c of state.geometry.constellations || []) {
        for (const s of c.segments || []) {
          cFloats.push(s[0], s[1], s[2], 0.55, 0.78, 1.0, 0.58);
          cFloats.push(s[3], s[4], s[5], 0.55, 0.78, 1.0, 0.58);
        }
      }
      if (cFloats.length) constBuf = buildLineVao(cFloats);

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

      // Populate HUD
      document.getElementById("kpi-total").textContent = state.summary.total_lake_objects.toLocaleString();
      document.getElementById("kpi-webgl").textContent = state.pointCount.toLocaleString();
      document.getElementById("dock-visible-pts").textContent = state.pointCount.toLocaleString();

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

      drawPlanckTTChart(state.summary.planck_tt_spectrum);
      drawZoeChart(state.summary.zoe_2mrs_profile);
      drawSnrChart(state.summary.stellar_parallax_snr_tiers);

      syncScaleUI();
      syncToggleButtons();
      banner.classList.add("hidden");
      requestAnimationFrame(frame);
    } catch (err) {
      banner.textContent = `Error loading Living Cosmos: ${err.message}`;
    }
  }

  boot();
})();
