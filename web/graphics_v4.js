/* Nuclide Research ||| Living Cosmos v4.0 Cinematic Optical GPU Pipeline
 * Zero external CDNs. Strict CSP compliant. Pure WebGL2 / GLSL 300 ES.
 *
 * Modules exported on window.LivingCosmosV4:
 *   1. HDRBloomPipeline: Offscreen RGBA16F (auto RGBA8 fallback) scene FBO,
 *      soft-knee bright extraction, 2-level separable 9-tap Gaussian bloom,
 *      Stephen Hill ACES Filmic RRT+ODT tone mapping, optical vignette & blue-noise dither.
 *   2. CelestialVolumeRenderer:
 *      - Scale 1: 3D Rayleigh-scattered Planet Earth (continents, clouds, terminator, night lights, limb halo)
 *      - Scale 2: Volumetric Solar Corona + 3D Shaded Planets + Saturn Cassini Rings + Heliopause 120 AU shell
 *      - Scale 4-6: Volumetric 3D 4-Arm Milky Way Spiral Disk & Golden Bar centered on Sgr A* (8.178 kpc)
 *      - Galactic Core: Relativistic Kerr Black Hole Shadow & Doppler-Beamed Accretion Ring at Sgr A*
 */
(function () {
  "use strict";

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(`v4 shader error: ${gl.getShaderInfoLog(sh) || "unknown"}`);
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, compileShader(gl, gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(`v4 link error: ${gl.getProgramInfoLog(p) || "unknown"}`);
    }
    return p;
  }

  // Fullscreen triangle vertex shader (3 vertices, zero VBO required)
  const FS_TRI_VS = `#version 300 es
    precision highp float;
    out vec2 vUv;
    void main() {
      vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
      vUv = p * 0.5 + 0.5;
      gl_Position = vec4(p, 0.0, 1.0);
    }
  `;

  // Soft-knee HDR bright-pass extraction
  const BRIGHT_FS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uScene;
    uniform float uThreshold;
    out vec4 outColor;
    void main() {
      vec3 c = texture(uScene, vUv).rgb;
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float knee = 0.35;
      float soft = clamp((lum - uThreshold + knee) / (2.0 * knee), 0.0, 1.0);
      soft = soft * soft * knee;
      float contrib = max(lum - uThreshold, soft) / max(lum, 1e-4);
      outColor = vec4(c * clamp(contrib, 0.0, 2.2), 1.0);
    }
  `;

  // 9-tap separable Gaussian blur
  const BLUR_FS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uTex;
    uniform vec2 uDir;
    out vec4 outColor;
    void main() {
      vec3 sum = texture(uTex, vUv).rgb * 0.227027;
      sum += (texture(uTex, vUv + uDir * 1.384615).rgb + texture(uTex, vUv - uDir * 1.384615).rgb) * 0.316216;
      sum += (texture(uTex, vUv + uDir * 3.230769).rgb + texture(uTex, vUv - uDir * 3.230769).rgb) * 0.070270;
      outColor = vec4(sum, 1.0);
    }
  `;

  // Final ACES Filmic Composite + Subtle Optical Vignette + Blue-Noise Dither
  const COMPOSITE_FS = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uScene;
    uniform sampler2D uBloomA;
    uniform sampler2D uBloomB;
    uniform float uBloomStrength;
    uniform float uExposure;
    out vec4 outColor;

    vec3 acesFilmic(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    // Interleaved gradient noise (Jimenez 2014) for band-free dark gradients
    float ign(vec2 p) {
      return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
    }

    void main() {
      vec3 scene = texture(uScene, vUv).rgb;
      vec3 bloom = texture(uBloomA, vUv).rgb * 0.45 + texture(uBloomB, vUv).rgb * 0.55;
      vec3 hdr = (scene + bloom * uBloomStrength * 0.78) * uExposure;
      // Subtle telescope optical vignette (deepens peripheral velvet space)
      vec2 d = (vUv - 0.5) * vec2(1.18, 1.0);
      float vig = 1.0 - 0.20 * dot(d, d);
      vec3 col = acesFilmic(hdr * vig);
      // Preserve ultra-deep velvet obsidian blacks (#030407)
      col = pow(col, vec3(1.02));
      float dither = (ign(gl_FragCoord.xy) - 0.5) / 255.0;
      outColor = vec4(clamp(col + dither, 0.0, 1.0), 1.0);
    }
  `;

  // =========================================================================
  // 1. MULTI-PASS HDR + DUAL-SCALE BLOOM + ACES FILMIC PIPELINE
  // =========================================================================
  class HDRBloomPipeline {
    constructor(gl) {
      this.gl = gl;
      this.useFloat = Boolean(gl.getExtension("EXT_color_buffer_float") && gl.getExtension("OES_texture_float_linear"));
      this.emptyVao = gl.createVertexArray();
      this.brightProg = createProgram(gl, FS_TRI_VS, BRIGHT_FS);
      this.blurProg = createProgram(gl, FS_TRI_VS, BLUR_FS);
      this.compProg = createProgram(gl, FS_TRI_VS, COMPOSITE_FS);
      this.w = 0;
      this.h = 0;
      this.ready = false;
      this.sceneFbo = null;
      this.sceneTex = null;
      this.sceneDepth = null;
      this.b1Fbo = [null, null];
      this.b1Tex = [null, null];
      this.b2Fbo = [null, null];
      this.b2Tex = [null, null];
    }

    _makeTex(w, h) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      if (this.useFloat) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tex;
    }

    _makeFbo(tex, withDepth, w, h) {
      const gl = this.gl;
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      let depth = null;
      if (withDepth) {
        depth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      }
      const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { fbo, depth, ok };
    }

    resize(w, h) {
      w = Math.max(4, w | 0);
      h = Math.max(4, h | 0);
      if (w === this.w && h === this.h && this.ready) return;
      const gl = this.gl;
      this._dispose();
      this.w = w;
      this.h = h;
      this.bw1 = Math.max(2, w >> 1);
      this.bh1 = Math.max(2, h >> 1);
      this.bw2 = Math.max(2, w >> 2);
      this.bh2 = Math.max(2, h >> 2);

      this.sceneTex = this._makeTex(w, h);
      const sc = this._makeFbo(this.sceneTex, true, w, h);
      this.sceneFbo = sc.fbo;
      this.sceneDepth = sc.depth;

      let ok = sc.ok;
      for (let i = 0; i < 2; i++) {
        this.b1Tex[i] = this._makeTex(this.bw1, this.bh1);
        const r1 = this._makeFbo(this.b1Tex[i], false, this.bw1, this.bh1);
        this.b1Fbo[i] = r1.fbo;
        ok = ok && r1.ok;

        this.b2Tex[i] = this._makeTex(this.bw2, this.bh2);
        const r2 = this._makeFbo(this.b2Tex[i], false, this.bw2, this.bh2);
        this.b2Fbo[i] = r2.fbo;
        ok = ok && r2.ok;
      }

      if (!ok && this.useFloat) {
        this.useFloat = false;
        this.ready = false;
        this.resize(w, h);
        return;
      }
      this.ready = ok;
    }

    _dispose() {
      const gl = this.gl;
      if (this.sceneFbo) gl.deleteFramebuffer(this.sceneFbo);
      if (this.sceneTex) gl.deleteTexture(this.sceneTex);
      if (this.sceneDepth) gl.deleteRenderbuffer(this.sceneDepth);
      for (let i = 0; i < 2; i++) {
        if (this.b1Fbo[i]) gl.deleteFramebuffer(this.b1Fbo[i]);
        if (this.b1Tex[i]) gl.deleteTexture(this.b1Tex[i]);
        if (this.b2Fbo[i]) gl.deleteFramebuffer(this.b2Fbo[i]);
        if (this.b2Tex[i]) gl.deleteTexture(this.b2Tex[i]);
      }
      this.sceneFbo = null;
      this.ready = false;
    }

    beginScene() {
      const gl = this.gl;
      if (this.ready) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      gl.viewport(0, 0, this.w, this.h);
      // Velvet Obsidian Space Void (#030407)
      gl.clearColor(0.012, 0.015, 0.026, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    }

    endSceneAndCompose(bloomStrength, exposure) {
      const gl = this.gl;
      if (!this.ready) return;

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(this.emptyVao);

      // 1. Bright extract -> b1Fbo[0] (half res)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.b1Fbo[0]);
      gl.viewport(0, 0, this.bw1, this.bh1);
      gl.useProgram(this.brightProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
      gl.uniform1i(gl.getUniformLocation(this.brightProg, "uScene"), 0);
      gl.uniform1f(gl.getUniformLocation(this.brightProg, "uThreshold"), this.useFloat ? 0.88 : 0.78);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 2. Separable blur level 1 (1/2 res)
      gl.useProgram(this.blurProg);
      gl.uniform1i(gl.getUniformLocation(this.blurProg, "uTex"), 0);
      const uDir = gl.getUniformLocation(this.blurProg, "uDir");

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.b1Fbo[1]);
      gl.bindTexture(gl.TEXTURE_2D, this.b1Tex[0]);
      gl.uniform2f(uDir, 1.4 / this.bw1, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.b1Fbo[0]);
      gl.bindTexture(gl.TEXTURE_2D, this.b1Tex[1]);
      gl.uniform2f(uDir, 0.0, 1.4 / this.bh1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 3. Separable wide blur level 2 (1/4 res)
      gl.viewport(0, 0, this.bw2, this.bh2);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.b2Fbo[1]);
      gl.bindTexture(gl.TEXTURE_2D, this.b1Tex[0]);
      gl.uniform2f(uDir, 2.2 / this.bw2, 0.0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.b2Fbo[0]);
      gl.bindTexture(gl.TEXTURE_2D, this.b2Tex[1]);
      gl.uniform2f(uDir, 0.0, 2.2 / this.bh2);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // 4. Final ACES Filmic Composite to default screen framebuffer
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.w, this.h);
      gl.useProgram(this.compProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
      gl.uniform1i(gl.getUniformLocation(this.compProg, "uScene"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.b1Tex[0]);
      gl.uniform1i(gl.getUniformLocation(this.compProg, "uBloomA"), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.b2Tex[0]);
      gl.uniform1i(gl.getUniformLocation(this.compProg, "uBloomB"), 2);
      gl.uniform1f(gl.getUniformLocation(this.compProg, "uBloomStrength"), bloomStrength);
      gl.uniform1f(gl.getUniformLocation(this.compProg, "uExposure"), exposure);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    }
  }

  // =========================================================================
  // 2. PROCEDURAL 3D CELESTIAL VOLUMES & PLANETARY SHADERS
  // =========================================================================

  // 3D Procedural Sphere Vertex Shader (Earth, Sun, Planets, Heliopause)
  const BODY_VS = `#version 300 es
    precision highp float;
    layout(location = 0) in vec3 aPos;
    layout(location = 1) in vec2 aUv;
    uniform mat4 uMVP;
    uniform vec3 uCenter;
    uniform float uRadius;
    uniform float uSpin;
    out vec3 vNormal;
    out vec3 vLocal;
    out vec3 vWorld;
    void main() {
      float cs = cos(uSpin), sn = sin(uSpin);
      vec3 rot = vec3(aPos.x * cs - aPos.z * sn, aPos.y, aPos.x * sn + aPos.z * cs);
      vLocal = rot;
      vNormal = normalize(aPos);
      vWorld = uCenter + aPos * uRadius;
      gl_Position = uMVP * vec4(vWorld, 1.0);
    }
  `;

  // 3D Procedural Planet / Rayleigh Earth / Volumetric Sun Fragment Shader
  // uBodyType: 0 = Rayleigh Earth, 1 = Volumetric Sun, 2 = Gas Giant (Jupiter/Saturn), 3 = Rocky/Ice Planet, 4 = Heliopause Shell
  const BODY_FS = `#version 300 es
    precision highp float;
    in vec3 vNormal;
    in vec3 vLocal;
    in vec3 vWorld;
    uniform vec3 uEye;
    uniform vec3 uSunDir;
    uniform vec3 uBaseColor;
    uniform vec3 uBandColor;
    uniform float uBodyType;
    uniform float uAlpha;
    uniform float uTime;
    out vec4 outColor;

    float hash3(vec3 p) {
      p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
      p *= 17.0;
      return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
    }

    float noise3(vec3 x) {
      vec3 i = floor(x), f = fract(x);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
            mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
        mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
            mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z
      );
    }

    float fbm(vec3 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 4; i++) {
        v += a * noise3(p);
        p = p * 2.07 + vec3(1.7, 9.2, 3.1);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec3 N = normalize(vNormal);
      vec3 V = normalize(uEye - vWorld);
      vec3 L = normalize(uSunDir);
      float ndl = dot(N, L);
      float ndv = max(dot(N, V), 0.0);
      float fres = pow(1.0 - ndv, 3.4);

      if (uBodyType < 0.5) {
        // --- 3D RAYLEIGH EARTH ---
        float cont = fbm(vLocal * 2.6 + vec3(0.4, 0.1, 0.2));
        float detail = fbm(vLocal * 7.2);
        float clouds = smoothstep(0.49, 0.72, fbm(vLocal * 4.1 + vec3(uTime * 0.03, 0.0, -uTime * 0.02)));
        float landMask = smoothstep(0.50, 0.55, cont);
        float polar = smoothstep(0.76, 0.90, abs(vLocal.y) + detail * 0.08);

        vec3 ocean = mix(vec3(0.02, 0.09, 0.26), vec3(0.05, 0.20, 0.44), detail);
        vec3 land = mix(vec3(0.08, 0.26, 0.16), vec3(0.42, 0.34, 0.22), smoothstep(0.48, 0.76, detail));
        vec3 surf = mix(ocean, land, landMask);
        surf = mix(surf, vec3(0.86, 0.92, 0.98), polar);
        surf = mix(surf, vec3(0.95, 0.97, 1.0), clouds * 0.78);

        float diff = smoothstep(-0.14, 0.22, ndl) * max(ndl, 0.06);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 36.0) * (1.0 - landMask) * (1.0 - clouds) * max(ndl, 0.0);

        // Warm golden city lights strictly on nightside land
        float night = smoothstep(0.08, -0.25, ndl);
        float cities = pow(smoothstep(0.56, 0.76, fbm(vLocal * 18.0)), 2.2) * landMask * (1.0 - polar) * (1.0 - clouds * 0.6);
        vec3 nightCol = vec3(1.15, 0.72, 0.30) * cities * night * 1.4;

        // Rayleigh atmospheric scattering limb (blue on dayside, sunset amber at terminator)
        float term = exp(-pow(ndl * 4.5, 2.0));
        vec3 atmo = mix(vec3(0.22, 0.58, 1.25), vec3(1.05, 0.42, 0.24), term * 0.55) * fres * (0.35 + 0.95 * smoothstep(-0.35, 0.35, ndl));
        vec3 col = surf * (0.04 + diff * 1.15) + vec3(0.7, 0.85, 1.0) * spec * 0.6 + nightCol + atmo;
        outColor = vec4(col, uAlpha);
      } else if (uBodyType < 1.5) {
        // --- VOLUMETRIC HDR SUN (Rich Solar Gold Granulation, Never Flat White) ---
        float gran = fbm(vLocal * 7.5 + vec3(uTime * 0.08, -uTime * 0.05, uTime * 0.06));
        float flare = fbm(vLocal * 15.0 - vec3(uTime * 0.12));
        float cell = smoothstep(0.24, 0.78, gran * 0.72 + flare * 0.34);
        vec3 core = mix(vec3(0.92, 0.30, 0.04), vec3(1.55, 1.08, 0.42), cell);
        // Physical Eddington solar limb darkening (golden-orange hot limb, bright yellow-gold disk)
        float limb = 0.42 + 0.58 * pow(ndv, 0.62);
        vec3 col = core * limb + vec3(1.35, 0.52, 0.12) * fres * 0.65;
        outColor = vec4(col, uAlpha);
      } else if (uBodyType < 2.5) {
        // --- GAS GIANT (JUPITER / SATURN BANDS) ---
        float turb = fbm(vLocal * 5.0) * 0.18;
        float band = 0.5 + 0.5 * sin(vLocal.y * 22.0 + turb * 8.0);
        vec3 surf = mix(uBaseColor, uBandColor, band);
        float diff = max(ndl, 0.05);
        vec3 col = surf * (0.12 + diff * 1.05) + uBandColor * fres * 0.35;
        outColor = vec4(col, uAlpha);
      } else if (uBodyType < 3.5) {
        // --- ROCKY / ICE PLANET ---
        float n = fbm(vLocal * 4.5);
        vec3 surf = mix(uBaseColor * 0.7, uBandColor, n);
        float diff = max(ndl, 0.06);
        vec3 col = surf * (0.10 + diff * 1.05) + uBandColor * fres * 0.45;
        outColor = vec4(col, uAlpha);
      } else if (uBodyType < 4.5) {
        // --- TRANSLUCENT HELIOPAUSE SHELL (120 AU) ---
        float rim = pow(1.0 - ndv, 2.8);
        vec3 col = mix(vec3(0.22, 0.56, 1.0), vec3(0.95, 0.32, 0.64), 0.5 + 0.5 * vLocal.x);
        outColor = vec4(col * (0.28 + rim * 1.35), uAlpha * (0.015 + rim * 0.24));
      } else if (uBodyType < 5.5) {
        // --- EXOPLANET MOLTEN LAVA WORLD (T_eq > 900 K) ---
        float crust = fbm(vLocal * 5.6 + vec3(uTime * 0.03, 0.0, 0.0));
        float crack = smoothstep(0.54, 0.38, abs(crust - 0.5) * 4.5);
        vec3 rock = vec3(0.06, 0.05, 0.07) * (0.25 + max(ndl, 0.05));
        vec3 lava = mix(vec3(1.15, 0.22, 0.08), vec3(1.85, 0.85, 0.25), crack) * crack * 1.45;
        vec3 haze = vec3(1.1, 0.32, 0.45) * fres * 0.65;
        outColor = vec4(rock + lava + haze, uAlpha);
      } else {
        // --- EXOPLANET CRYSTALLINE ICE WORLD (T_eq < 220 K) ---
        float ice = fbm(vLocal * 5.2);
        float ridges = smoothstep(0.42, 0.68, fbm(vLocal * 12.0));
        vec3 surf = mix(vec3(0.32, 0.56, 0.82), vec3(0.86, 0.94, 1.0), ice * 0.65 + ridges * 0.35);
        float diff = max(ndl, 0.08);
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 48.0) * 0.65 * max(ndl, 0.0);
        vec3 atmo = vec3(0.38, 0.78, 1.25) * fres * 0.85;
        outColor = vec4(surf * (0.14 + diff * 1.08) + vec3(0.85, 0.95, 1.0) * spec + atmo, uAlpha);
      }
    }
  `;

  // 3D Planar Disk Shader (Milky Way Volumetric Spiral Disk, Saturn Cassini Rings, Sgr A* Relativistic Accretion Ring, Solar Corona Halo)
  // uDiskMode: 0 = Milky Way 4-Arm Spiral Galaxy, 1 = Saturn Cassini Rings, 2 = Sgr A* Kerr Black Hole & Accretion Ring, 3 = Volumetric Solar Corona
  const DISK_VS = `#version 300 es
    precision highp float;
    layout(location = 0) in vec2 aQuad; // [-1, 1]^2
    uniform mat4 uMVP;
    uniform vec3 uCenter;
    uniform vec3 uAxisU;
    uniform vec3 uAxisV;
    uniform float uRadius;
    out vec2 vLocal;
    void main() {
      vLocal = aQuad;
      vec3 world = uCenter + (uAxisU * aQuad.x + uAxisV * aQuad.y) * uRadius;
      gl_Position = uMVP * vec4(world, 1.0);
    }
  `;

  const DISK_FS = `#version 300 es
    precision highp float;
    in vec2 vLocal;
    uniform float uDiskMode;
    uniform float uAlpha;
    uniform float uTime;
    out vec4 outColor;

    float hash2(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float noise2(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash2(i), hash2(i + vec2(1, 0)), f.x),
        mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x),
        f.y
      );
    }

    float fbm2(vec2 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 4; i++) {
        v += a * noise2(p);
        p = mat2(0.8, 0.6, -0.6, 0.8) * p * 2.05;
        a *= 0.5;
      }
      return v;
    }

    void main() {
      float r = length(vLocal);
      if (r > 1.0) discard;
      float ang = atan(vLocal.y, vLocal.x);

      if (uDiskMode < 0.5) {
        // --- VOLUMETRIC 4-ARM MILKY WAY SPIRAL GALAXY ---
        float logR = log(max(r, 0.035));
        // 4 logarithmic spiral density waves matching Norma, Scutum-Centaurus, Sagittarius, Perseus
        float spiral = 0.5 + 0.5 * cos(4.0 * ang - 9.8 * logR);
        float armPower = pow(spiral, 2.4);
        float subArm = 0.5 + 0.5 * cos(2.0 * ang - 4.9 * logR + 0.8);

        float neb = fbm2(vLocal * 5.2 + vec2(cos(logR * 3.0), sin(logR * 3.0)) * 0.45);
        float dust = smoothstep(0.38, 0.72, fbm2(vLocal * 9.5 + vec2(2.3, -1.7)));
        float radialEnv = smoothstep(1.0, 0.22, r) * (0.28 + 0.72 * exp(-r * 2.1));

        // Golden central Galactic Bar & Bulge
        float barX = vLocal.x * 0.82 + vLocal.y * 0.57;
        float barY = -vLocal.x * 0.57 + vLocal.y * 0.82;
        float bar = exp(-(barX * barX * 14.0 + barY * barY * 42.0));
        float bulge = exp(-r * r * 18.0);

        // Luminous blue OB-star spiral arms + rose-pink H-alpha star-forming knots
        vec3 armCol = mix(vec3(0.14, 0.36, 0.88), vec3(0.45, 0.74, 1.15), neb);
        float h2 = smoothstep(0.62, 0.84, neb) * armPower * smoothstep(0.12, 0.30, r) * smoothstep(0.88, 0.35, r);
        armCol += vec3(1.15, 0.28, 0.68) * h2 * 1.1;

        vec3 coreCol = vec3(1.35, 0.96, 0.58) * (bulge * 1.25 + bar * 0.55);
        float density = (armPower * 0.72 + subArm * 0.24) * radialEnv * (0.55 + 0.75 * neb);
        // Dark interstellar dust lanes carving realistic depth
        float dustCut = 1.0 - dust * 0.52 * smoothstep(0.14, 0.32, r);
        vec3 col = (armCol * density + coreCol) * dustCut;
        float a = clamp((density * 0.68 + bulge * 0.85 + bar * 0.35) * uAlpha, 0.0, 0.92);
        outColor = vec4(col, a);
      } else if (uDiskMode < 1.5) {
        // --- SATURN CASSINI RADIATIVE-TRANSFER RINGS ---
        if (r < 0.44 || r > 0.98) discard;
        // Cassini Division gap around r = 0.74..0.785, Encke gap near 0.90
        float cassini = 1.0 - smoothstep(0.73, 0.75, r) * (1.0 - smoothstep(0.775, 0.795, r)) * 0.92;
        float encke = 1.0 - exp(-pow((r - 0.905) * 95.0, 2.0)) * 0.85;
        float ringlet = 0.68 + 0.32 * sin(r * 135.0) * cos(r * 47.0);
        float cRing = smoothstep(0.44, 0.54, r);
        float outerFade = smoothstep(0.98, 0.93, r);
        vec3 col = mix(vec3(0.58, 0.52, 0.44), vec3(0.96, 0.89, 0.74), ringlet * cRing);
        float a = clamp(cRing * outerFade * cassini * encke * 0.82 * uAlpha, 0.0, 0.92);
        outColor = vec4(col, a);
      } else if (uDiskMode < 2.5) {
        // --- SAGITTARIUS A* RELATIVISTIC KERR BLACK HOLE & PHOTON RING ---
        float horizon = smoothstep(0.20, 0.24, r);
        float photonRing = exp(-pow((r - 0.255) * 26.0, 2.0));
        float disk = exp(-pow((r - 0.46) * 4.4, 2.0)) * smoothstep(0.22, 0.30, r) * smoothstep(1.0, 0.48, r);
        float swirl = fbm2(vec2(ang * 2.5 - uTime * 0.6, r * 12.0));
        // Relativistic Doppler beaming (brighter blue-white on approaching side, crimson-rose on receding)
        float doppler = 0.68 + 0.55 * cos(ang - 0.7);
        vec3 diskCol = mix(vec3(0.95, 0.24, 0.52), vec3(1.55, 0.95, 0.48), clamp(doppler * 0.85, 0.0, 1.0));
        vec3 ringCol = vec3(1.9, 1.35, 0.85) * photonRing * 1.45;
        vec3 col = (diskCol * disk * (0.55 + 0.75 * swirl) * doppler + ringCol) * horizon;
        float a = clamp((photonRing * 0.95 + disk * 0.72) * uAlpha + (1.0 - horizon) * 0.92 * uAlpha, 0.0, 0.98);
        outColor = vec4(col, a);
      } else if (uDiskMode < 3.5) {
        // --- VOLUMETRIC SOLAR CORONA & STREAMERS ---
        float rays = 0.72 + 0.28 * sin(ang * 10.0 + uTime * 0.4) * cos(ang * 6.0 - uTime * 0.25);
        float glow = exp(-r * 5.2) * 1.15 + exp(-r * 2.2) * 0.24 * rays;
        float edge = smoothstep(1.0, 0.22, r);
        vec3 col = mix(vec3(0.95, 0.32, 0.06), vec3(1.65, 1.18, 0.52), exp(-r * 5.5));
        outColor = vec4(col * glow * edge, clamp(glow * edge * uAlpha, 0.0, 0.95));
      } else if (uDiskMode < 4.5) {
        // --- VOLUMETRIC H-ALPHA / O-III EMISSION NEBULA (ORION M42 & CRAB M1) ---
        float n1 = fbm2(vLocal * 3.8 + vec2(uTime * 0.02, -uTime * 0.015));
        float n2 = fbm2(vLocal * 7.4 - vec2(n1 * 1.35, n1 * 0.9));
        float fil = smoothstep(0.24, 0.78, n1 * 0.55 + n2 * 0.58);
        float env = smoothstep(1.0, 0.16, r) * (0.35 + 0.65 * exp(-r * 1.7));
        float trapCore = exp(-r * r * 26.0);
        vec3 hAlpha = vec3(1.22, 0.22, 0.64) * fil;
        vec3 oThree = vec3(0.20, 0.72, 1.35) * smoothstep(0.35, 0.80, n2) * (1.0 - r * 0.45);
        vec3 core = vec3(1.55, 1.45, 1.85) * trapCore;
        vec3 col = (hAlpha * 0.82 + oThree * 0.75) * env + core;
        float a = clamp((fil * env * 0.78 + trapCore * 0.90) * uAlpha, 0.0, 0.94);
        outColor = vec4(col, a);
      } else {
        // --- RELATIVISTIC GRAVITATIONAL-WAVE QUADRUPOLE RIPPLE (GW170817 KILONOVA) ---
        float wave = 0.5 + 0.5 * cos(2.0 * ang - r * 22.0 + uTime * 3.6);
        float ring = pow(wave, 2.2) * smoothstep(0.08, 0.22, r) * smoothstep(1.0, 0.24, r);
        float kilonova = exp(-r * r * 36.0);
        vec3 col = mix(vec3(0.24, 0.58, 1.25), vec3(1.38, 0.34, 0.74), 0.5 + 0.5 * sin(2.0 * ang + uTime * 1.4)) * ring * 1.15;
        col += vec3(1.9, 1.45, 0.95) * kilonova * 1.4;
        float a = clamp((ring * 0.68 + kilonova * 0.95) * uAlpha, 0.0, 0.96);
        outColor = vec4(col, a);
      }
    }
  `;

  function buildSphere(gl, latSegs, lonSegs) {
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

  function buildQuad(gl) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.bindVertexArray(null);
    return { vao, count: 6 };
  }

  function smoothWindow(x, lo, hi, edge) {
    const a = Math.max(0, Math.min(1, (x - (lo - edge)) / edge));
    const b = Math.max(0, Math.min(1, ((hi + edge) - x) / edge));
    const sa = a * a * (3 - 2 * a), sb = b * b * (3 - 2 * b);
    return sa * sb;
  }

  class CelestialVolumeRenderer {
    constructor(gl) {
      this.gl = gl;
      this.bodyProg = createProgram(gl, BODY_VS, BODY_FS);
      this.diskProg = createProgram(gl, DISK_VS, DISK_FS);
      this.sphere = buildSphere(gl, 40, 72);
      this.quad = buildQuad(gl);
    }

    _drawSphere(mvp, eye, center, radius, bodyType, alpha, baseRgb, bandRgb, spin, time) {
      if (alpha < 0.01 || radius <= 0.0005) return;
      const gl = this.gl;
      gl.useProgram(this.bodyProg);
      gl.bindVertexArray(this.sphere.vao);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.bodyProg, "uMVP"), false, mvp);
      gl.uniform3fv(gl.getUniformLocation(this.bodyProg, "uEye"), eye);
      gl.uniform3f(gl.getUniformLocation(this.bodyProg, "uCenter"), center[0], center[1], center[2]);
      gl.uniform1f(gl.getUniformLocation(this.bodyProg, "uRadius"), radius);
      gl.uniform1f(gl.getUniformLocation(this.bodyProg, "uSpin"), spin);
      gl.uniform3f(gl.getUniformLocation(this.bodyProg, "uSunDir"), 0.72, 0.28, 0.63);
      gl.uniform3f(gl.getUniformLocation(this.bodyProg, "uBaseColor"), baseRgb[0], baseRgb[1], baseRgb[2]);
      gl.uniform3f(gl.getUniformLocation(this.bodyProg, "uBandColor"), bandRgb[0], bandRgb[1], bandRgb[2]);
      gl.uniform1f(gl.getUniformLocation(this.bodyProg, "uBodyType"), bodyType);
      gl.uniform1f(gl.getUniformLocation(this.bodyProg, "uAlpha"), alpha);
      gl.uniform1f(gl.getUniformLocation(this.bodyProg, "uTime"), time);
      gl.drawElements(gl.TRIANGLES, this.sphere.count, gl.UNSIGNED_SHORT, 0);
      gl.bindVertexArray(null);
    }

    _drawDisk(mvp, center, axisU, axisV, radius, diskMode, alpha, time) {
      if (alpha < 0.01 || radius <= 0.0005) return;
      const gl = this.gl;
      gl.useProgram(this.diskProg);
      gl.bindVertexArray(this.quad.vao);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.diskProg, "uMVP"), false, mvp);
      gl.uniform3f(gl.getUniformLocation(this.diskProg, "uCenter"), center[0], center[1], center[2]);
      gl.uniform3f(gl.getUniformLocation(this.diskProg, "uAxisU"), axisU[0], axisU[1], axisU[2]);
      gl.uniform3f(gl.getUniformLocation(this.diskProg, "uAxisV"), axisV[0], axisV[1], axisV[2]);
      gl.uniform1f(gl.getUniformLocation(this.diskProg, "uRadius"), radius);
      gl.uniform1f(gl.getUniformLocation(this.diskProg, "uDiskMode"), diskMode);
      gl.uniform1f(gl.getUniformLocation(this.diskProg, "uAlpha"), alpha);
      gl.uniform1f(gl.getUniformLocation(this.diskProg, "uTime"), time);
      gl.drawArrays(gl.TRIANGLES, 0, this.quad.count);
      gl.bindVertexArray(null);
    }

    render(mvp, eye, uFocus, linearMode, time, mapWorldPosFn, landmarks, selectedObj) {
      const gl = this.gl;
      const sLog = 18.0 / Math.max(uFocus, 1.4);
      const rUnit = (uVal) => (linearMode ? Math.pow(10.0, uVal - uFocus) * 1.45 : uVal * sLog * 0.22);

      // Camera billboard basis vectors for volumetric corona & Kerr black hole
      let fz = [-eye[0], -eye[1], -eye[2]];
      const fl = Math.hypot(fz[0], fz[1], fz[2]) || 1;
      fz = [fz[0] / fl, fz[1] / fl, fz[2] / fl];
      let rx = [fz[2], 0, -fz[0]];
      let rl = Math.hypot(rx[0], rx[1], rx[2]);
      if (rl < 1e-4) { rx = [1, 0, 0]; rl = 1; }
      rx = [rx[0] / rl, rx[1] / rl, rx[2] / rl];
      const ry = [
        fz[1] * rx[2] - fz[2] * rx[1],
        fz[2] * rx[0] - fz[0] * rx[2],
        fz[0] * rx[1] - fz[1] * rx[0],
      ];

      // 1. SCALE 1: 3D RAYLEIGH-SCATTERED PLANET EARTH (uFocus ~ 1.2..3.6)
      const earthAlpha = smoothWindow(uFocus, 1.1, 3.0, 0.9);
      if (earthAlpha > 0.01) {
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        // Keep Earth crisp (~1.02 radius) so all 17,019 CelesTrak LEO/MEO/GEO satellites orbit visibly outside Earth's atmosphere!
        const rEarth = linearMode ? Math.min(1.15, Math.max(0.35, rUnit(1.32))) : 1.02;
        this._drawSphere(mvp, eye, [0, 0, 0], rEarth, 0.0, earthAlpha, [0.1, 0.3, 0.7], [0.4, 0.8, 1.0], time * 0.14 + 1.2, time);
      }

      // 2. SCALE 2: VOLUMETRIC SUN CORONA + 3D PLANETS + SATURN RINGS + HELIOPAUSE (uFocus ~ 4.0..9.5)
      const solarAlpha = smoothWindow(uFocus, 4.2, 8.6, 1.0);
      if (solarAlpha > 0.01) {
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        const rSun = linearMode ? Math.max(0.06, Math.min(0.42, rUnit(4.3))) : 0.34;
        this._drawSphere(mvp, eye, [0, 0, 0], rSun, 1.0, solarAlpha, [1.0, 0.6, 0.2], [1.0, 0.95, 0.7], time * 0.18, time);

        // Render 3D Shaded Major Planets & Saturn's Cassini Rings right on real JPL Horizons landmarks!
        const planetPalette = {
          "Mercury": { type: 3.0, r: 0.065, base: [0.58, 0.56, 0.54], band: [0.78, 0.75, 0.72] },
          "Venus":   { type: 2.0, r: 0.088, base: [0.85, 0.72, 0.45], band: [0.98, 0.90, 0.68] },
          "Earth":   { type: 0.0, r: 0.105, base: [0.10, 0.30, 0.70], band: [0.40, 0.80, 1.00] },
          "Mars":    { type: 3.0, r: 0.082, base: [0.72, 0.28, 0.16], band: [0.92, 0.52, 0.34] },
          "Jupiter": { type: 2.0, r: 0.210, base: [0.78, 0.56, 0.38], band: [0.95, 0.86, 0.74] },
          "Saturn":  { type: 2.0, r: 0.180, base: [0.82, 0.72, 0.48], band: [0.96, 0.90, 0.72], rings: true },
          "Uranus":  { type: 3.0, r: 0.125, base: [0.42, 0.78, 0.88], band: [0.68, 0.92, 0.98] },
          "Neptune": { type: 3.0, r: 0.122, base: [0.16, 0.36, 0.88], band: [0.36, 0.62, 1.00] },
        };
        if (landmarks && landmarks.length) {
          for (let i = 0; i < landmarks.length; i++) {
            const lm = landmarks[i];
            if (lm.scale_id !== 2) continue;
            const spec = planetPalette[lm.name];
            if (!spec) continue;
            const [wx, wy, wz, vis] = mapWorldPosFn(lm.ux, lm.uy, lm.uz, uFocus, linearMode);
            if (vis < 0.5) continue;
            const pr = spec.r * (linearMode ? 0.9 : 1.0);
            this._drawSphere(mvp, eye, [wx, wy, wz], pr, spec.type, solarAlpha, spec.base, spec.band, time * 0.25, time);
            if (spec.rings) {
              gl.depthMask(false);
              this._drawDisk(mvp, [wx, wy, wz], [0.92, 0.39, 0.0], [0.0, 0.0, 1.0], pr * 2.75, 1.0, solarAlpha, time);
              gl.depthMask(true);
            }
          }
        }

        // Additive Volumetric Solar Corona Billboard
        gl.disable(gl.DEPTH_TEST);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        this._drawDisk(mvp, [0, 0, 0], rx, ry, rSun * 4.4, 3.0, solarAlpha * 0.85, time);

        // Translucent 3D Heliopause Bow-Shock Shell at 120 AU: render ONLY when camera is cleanly outside it!
        const eyeDist = Math.hypot(eye[0], eye[1], eye[2]);
        const rHelio = rUnit(7.76);
        if (rHelio > 0.8 && eyeDist > rHelio * 1.55) {
          gl.enable(gl.CULL_FACE);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          this._drawSphere(mvp, eye, [0, 0, 0], rHelio, 4.0, solarAlpha * 0.42, [0.3, 0.6, 1.0], [0.9, 0.3, 0.6], 0.0, time);
          gl.disable(gl.CULL_FACE);
        }
      }

      // 3. SCALE 4-6: VOLUMETRIC 3D 4-ARM MILKY WAY SPIRAL DISK + SGR A* KERR RING
      // Center on real Sgr A* direction (+X Galactic Center), scaled cleanly inside the Galactic plane!
      const mwAlpha = smoothWindow(uFocus, 12.6, 18.0, 1.4);
      if (mwAlpha > 0.01) {
        const sgrU = Math.log10(1.0 + 8178.0 / 1.0e-11);
        const [sxRaw, syRaw, szRaw, svis] = mapWorldPosFn(sgrU, 0.0, 0.0, uFocus, linearMode);
        if (svis > 0.5) {
          // Pull core gently into hero framing in Log Continuum while preserving exact Galactic +X orientation
          const sx = linearMode ? sxRaw : Math.min(2.15, sxRaw * 0.52);
          const mwRadius = linearMode
            ? Math.min(14.0, Math.pow(10.0, 15.22 - uFocus) * 1.45)
            : 4.85;

          gl.disable(gl.DEPTH_TEST);
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
          this._drawDisk(mvp, [sx, syRaw, szRaw], [1, 0, 0], [0, 0, 1], mwRadius, 0.0, mwAlpha * 0.92, time);

          // Sgr A* Relativistic Kerr Black Hole Shadow & Photon Ring at Galactic Center!
          const bhAlpha = smoothWindow(uFocus, 13.2, 16.6, 0.9);
          if (bhAlpha > 0.01) {
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            const bhR = Math.max(0.32, Math.min(0.65, mwRadius * 0.11));
            this._drawDisk(mvp, [sx, syRaw, szRaw], rx, ry, bhR, 2.0, bhAlpha * 0.98, time);
          }
        }
      }

      // 4. SCALE 3: PHYSICALLY-PARAMETERIZED 3D EXOPLANET BIOME WORLDS (NASA T_eq + R_earth)
      const exoAlpha = smoothWindow(uFocus, 10.8, 13.6, 0.9);
      if (exoAlpha > 0.01 && landmarks && landmarks.length) {
        const exoTargets = [];
        if (selectedObj && selectedObj.scale_id === 3) exoTargets.push({ obj: selectedObj, hero: true });
        for (let i = 0; i < landmarks.length && exoTargets.length < 3; i++) {
          const lm = landmarks[i];
          if (lm.scale_id !== 3) continue;
          const nm = (lm.name || "").toLowerCase();
          if (nm.includes("proxima cen b") || nm.includes("trappist-1 e") || nm.includes("kepler-186 f")) {
            if (!exoTargets.some((t) => t.obj.uid === lm.uid)) exoTargets.push({ obj: lm, hero: false });
          }
        }
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        for (const item of exoTargets) {
          const o = item.obj;
          const [wx, wy, wz, vis] = mapWorldPosFn(o.ux ?? o.ux_log ?? 0, o.uy ?? o.uy_log ?? 0, o.uz ?? o.uz_log ?? 0, uFocus, linearMode);
          if (vis < 0.5) continue;
          const meta = o.meta || {};
          const teq = Number(meta.pl_eqt) || 255.0;
          let bType = 0.0; // Temperate ocean habitable world (220..340 K)
          let baseC = [0.10, 0.30, 0.70], bandC = [0.40, 0.80, 1.00];
          if (teq < 220.0) { bType = 6.0; baseC = [0.35, 0.62, 0.92]; bandC = [0.85, 0.95, 1.0]; }
          else if (teq >= 900.0) { bType = 5.0; baseC = [0.18, 0.06, 0.06]; bandC = [1.0, 0.45, 0.15]; }
          else if (teq > 340.0) { bType = 3.0; baseC = [0.76, 0.44, 0.22]; bandC = [0.96, 0.76, 0.48]; }
          const rExo = item.hero ? 0.34 : 0.22;
          this._drawSphere(mvp, eye, [wx, wy, wz], rExo, bType, exoAlpha, baseC, bandC, time * 0.22, time);
        }
      }

      // 5. SCALE 5: VOLUMETRIC H-ALPHA / O-III EMISSION NEBULAE (ORION M42 & CRAB M1)
      const nebAlpha = smoothWindow(uFocus, 13.6, 16.9, 1.0);
      if (nebAlpha > 0.01 && landmarks && landmarks.length) {
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        for (let i = 0; i < landmarks.length; i++) {
          const lm = landmarks[i];
          if (lm.scale_id !== 5) continue;
          const nm = lm.name || "";
          if (nm.startsWith("M42 (NGC1976)") || nm.startsWith("M1 (NGC1952)")) {
            const [wx, wy, wz, vis] = mapWorldPosFn(lm.ux, lm.uy, lm.uz, uFocus, linearMode);
            if (vis < 0.5) continue;
            const rNeb = nm.startsWith("M42") ? 0.85 : 0.68;
            this._drawDisk(mvp, [wx, wy, wz], rx, ry, rNeb, 4.0, nebAlpha * 0.88, time);
          }
        }
      }

      // 6. SCALE 6: VOLUMETRIC 3D ANDROMEDA SPIRAL GALAXY (M31)
      const m31Alpha = smoothWindow(uFocus, 16.2, 20.1, 1.1);
      if (m31Alpha > 0.01 && landmarks && landmarks.length) {
        for (let i = 0; i < landmarks.length; i++) {
          const lm = landmarks[i];
          if (lm.name && lm.name.startsWith("M31 (NGC0224)")) {
            const [wx, wy, wz, vis] = mapWorldPosFn(lm.ux, lm.uy, lm.uz, uFocus, linearMode);
            if (vis > 0.5) {
              gl.disable(gl.DEPTH_TEST);
              gl.enable(gl.BLEND);
              gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
              this._drawDisk(mvp, [wx, wy, wz], [0.84, 0.38, 0.38], [-0.36, 0.92, -0.14], 0.95, 0.0, m31Alpha * 0.85, time);
            }
            break;
          }
        }
      }

      // 7. SCALE 7: RELATIVISTIC GRAVITATIONAL-WAVE QUADRUPOLE RIPPLE (GW170817 KILONOVA)
      const gwAlpha = smoothWindow(uFocus, 18.2, 21.1, 1.0);
      if (gwAlpha > 0.01 && landmarks && landmarks.length) {
        for (let i = 0; i < landmarks.length; i++) {
          const lm = landmarks[i];
          if (lm.name === "GW170817") {
            const [wx, wy, wz, vis] = mapWorldPosFn(lm.ux, lm.uy, lm.uz, uFocus, linearMode);
            if (vis > 0.5) {
              gl.disable(gl.DEPTH_TEST);
              gl.enable(gl.BLEND);
              gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
              this._drawDisk(mvp, [wx, wy, wz], rx, ry, 1.05, 5.0, gwAlpha * 0.92, time);
            }
            break;
          }
        }
      }

      gl.depthMask(true);
      gl.disable(gl.DEPTH_TEST);
    }
  }

  window.LivingCosmosV4 = {
    HDRBloomPipeline,
    CelestialVolumeRenderer,
  };
})();
