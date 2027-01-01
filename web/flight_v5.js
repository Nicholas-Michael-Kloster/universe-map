/* Nuclide Research ||| Living Cosmos v6.0 - 6-DOF Inertial Flight, Cockpit HUD & Career Engine
 * Zero external CDNs. Strict CSP compliant.
 *
 * Provides:
 *   - True 6-DOF spring-damped inertial WASD / QE / Space-C / Shift-Hyperdrive flight + Boost Capacitor
 *   - Angular-momentum mouse orbit coasting + dynamic Hyperdrive FOV kick
 *   - Translucent Obsidian Canopy Struts, 3D Prograde Velocity Pip, Off-Screen Beacon Waypoint Chevron
 *   - Relativistic warp speed-lines, Galactic heading compass tape (l, b), center reticle
 *   - Cursor 3D hover target-lock bracket + 12-Beacon Cosmic Discovery Codex & persistent Pilot Rank tracker
 */
(function () {
  "use strict";

  const STORAGE_KEY_CAREER = "nuclide_living_cosmos_career_v6";

  const PILOT_RANKS = [
    { min: 0,  title: "Orbital Cadet" },
    { min: 2,  title: "Heliosphere Explorer" },
    { min: 4,  title: "Interstellar Navigator" },
    { min: 7,  title: "Galactic Pathfinder" },
    { min: 10, title: "Deep-Sky Astrophysicist" },
    { min: 12, title: "Cosmic Admiral" },
  ];

  const COSMIC_BEACONS = [
    { id: "iss",      query: "ISS (ZARYA)",          label: "ISS (ZARYA)",         scale: 1, tag: "Low Earth Orbit · 420 km" },
    { id: "saturn",   query: "Saturn",               label: "Saturn",              scale: 2, tag: "Cassini Ring System · 9.5 AU" },
    { id: "voyager1", query: "Voyager 1",            label: "Voyager 1",           scale: 2, tag: "Interstellar Heliopause · 172.8 AU" },
    { id: "proxima",  query: "Proxima Cen b",        label: "Proxima Cen b",       scale: 3, tag: "Nearest HZ Exoplanet · 4.24 ly" },
    { id: "trappist", query: "TRAPPIST-1 e",         label: "TRAPPIST-1 e",        scale: 3, tag: "Seven-World Resonant System" },
    { id: "sirius",   query: "HIP 32349",            label: "Sirius (HIP 32349)",  scale: 4, tag: "Brightest Night-Sky Star · 8.6 ly" },
    { id: "sgra",     query: "Sagittarius A*",       label: "Sagittarius A*",      scale: 4, tag: "Milky Way Kerr Core · 8.18 kpc" },
    { id: "m1",       query: "M1 (NGC1952)",         label: "Crab Nebula (M1)",    scale: 5, tag: "1054 AD Supernova Remnant" },
    { id: "m42",      query: "M42 (NGC1976)",        label: "Orion Nebula (M42)",  scale: 5, tag: "Active Stellar Nursery · 412 pc" },
    { id: "m31",      query: "M31 (NGC0224)",        label: "Andromeda (M31)",     scale: 6, tag: "Nearest Major Spiral · 2.54 Mly" },
    { id: "gw170817", query: "GW170817",             label: "GW170817 Kilonova",   scale: 7, tag: "Neutron Star Merger · 40 Mpc" },
    { id: "cmb",      query: "Planck CMB Cold Spot", label: "Planck CMB Horizon",  scale: 8, tag: "Last Scattering · 45.35 Gly" },
  ];

  // Deterministic warp streak angles & phase seeds
  const STREAKS = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2 + (i % 3) * 0.04;
    STREAKS.push({
      cos: Math.cos(a),
      sin: Math.sin(a),
      seed: ((i * 73) % 100) / 100,
      pink: i % 4 === 0,
    });
  }

  class FlightController {
    constructor() {
      this.keys = new Set();
      this.freeFlight = false;
      this.offset = [0, 0, 0];      // Ship 3D focal position in scene space
      this.orbitAnchor = [0, 0, 0]; // Active locked-object 3D orbit anchor
      this.vel = [0, 0, 0];         // Inertial velocity vector
      this.yawVel = 0.0;            // Angular momentum coasting (yaw)
      this.pitchVel = 0.0;          // Angular momentum coasting (pitch)
      this.fovDeg = 52.0;           // Dynamic FOV (widens during Hyperdrive warp!)
      this.warpFactor = 0.0;        // 0..1 relativistic speed-line intensity
      this.speedNorm = 0.0;         // Normalized 0..1 throttle magnitude
      this.scaleJumpImpulse = 0.0;  // Smooth pulse on scale transition
      this.mouseX = -999;
      this.mouseY = -999;
      this.hovered = null;          // Landmark currently under cursor
      this.discovered = new Set();  // Scanned beacon IDs
      this.scanPulse = 0.0;         // 0..1 expanding obsidian scanner ring
      this.scanTarget = null;       // Object currently pulsing
      this.toastText = "";
      this.toastTimer = 0.0;
      this.boostCap = 1.0;          // 0..1 Hyperdrive capacitor visual gauge
      this.totalDistPc = 0.0;       // Cumulative astrophysical distance flown (pc)
      this._careerSaveTick = 0.0;
      this._loadCareer();
    }

    _loadCareer() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY_CAREER);
        if (!raw) return;
        const d = JSON.parse(raw);
        if (Array.isArray(d.discovered)) {
          for (const id of d.discovered) this.discovered.add(id);
        }
        if (Number.isFinite(d.totalDistPc) && d.totalDistPc >= 0) {
          this.totalDistPc = d.totalDistPc;
        }
      } catch (_e) {}
    }

    _saveCareer() {
      try {
        window.localStorage.setItem(
          STORAGE_KEY_CAREER,
          JSON.stringify({
            discovered: Array.from(this.discovered),
            totalDistPc: this.totalDistPc,
          })
        );
      } catch (_e) {}
    }

    getPilotRank() {
      const n = this.discovered.size;
      let rank = PILOT_RANKS[0].title;
      for (const r of PILOT_RANKS) {
        if (n >= r.min) rank = r.title;
      }
      return rank;
    }

    formatTotalDistance() {
      const pc = this.totalDistPc;
      if (pc < 1e-6) return `${(pc * 206264.8).toFixed(2)} AU`;
      if (pc < 0.1) return `${(pc * 206264.8).toLocaleString(undefined, { maximumFractionDigits: 1 })} AU`;
      const ly = pc * 3.26156;
      if (ly < 1000) return `${ly.toFixed(1)} ly`;
      if (ly < 1e6) return `${(ly / 1e3).toFixed(1)} kly`;
      return `${(pc / 1e6).toFixed(2)} Mpc`;
    }

    onKeyDown(code) { this.keys.add(code); }
    onKeyUp(code) { this.keys.delete(code); }

    triggerScaleWarp(deltaU) {
      this.scaleJumpImpulse = Math.min(1.0, this.scaleJumpImpulse + Math.min(0.95, Math.abs(deltaU) * 0.14));
    }

    resetOrigin() {
      this.offset = [0, 0, 0];
      this.orbitAnchor = [0, 0, 0];
      this.vel = [0, 0, 0];
      this.yawVel = 0;
      this.pitchVel = 0;
      this.warpFactor = 0;
    }

    setOrbitAnchor(pos) {
      this.orbitAnchor = [pos[0] || 0, pos[1] || 0, pos[2] || 0];
    }

    brake() {
      this.vel[0] *= 0.15;
      this.vel[1] *= 0.15;
      this.vel[2] *= 0.15;
      this.yawVel *= 0.15;
      this.pitchVel *= 0.15;
    }

    registerScan(obj) {
      if (!obj) return null;
      this.scanTarget = obj;
      this.scanPulse = 1.0;
      const nm = (obj.name || "").toLowerCase();
      const alt = (obj.alt_name || "").toLowerCase();
      for (const b of COSMIC_BEACONS) {
        const ql = b.query.toLowerCase();
        if (nm.includes(ql) || alt.includes(ql)) {
          const isNew = !this.discovered.has(b.id);
          this.discovered.add(b.id);
          if (isNew) {
            this._saveCareer();
            this.toastText = `BEACON LOCKED · ${b.label.toUpperCase()} (${this.discovered.size}/${COSMIC_BEACONS.length}) · ${this.getPilotRank().toUpperCase()}`;
            this.toastTimer = 4.2;
          }
          return { beacon: b, isNew };
        }
      }
      return null;
    }

    nextUnvisitedBeacon() {
      for (const b of COSMIC_BEACONS) {
        if (!this.discovered.has(b.id)) return b;
      }
      return COSMIC_BEACONS[0];
    }

    step(dt, state) {
      const shift = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight");
      const fwd = (this.keys.has("KeyW") || this.keys.has("ArrowUp") ? 1 : 0) - (this.keys.has("KeyS") || this.keys.has("ArrowDown") ? 1 : 0);
      const strafe = (this.keys.has("KeyD") || this.keys.has("ArrowRight") ? 1 : 0) - (this.keys.has("KeyA") || this.keys.has("ArrowLeft") ? 1 : 0);
      const vert = (this.keys.has("Space") || this.keys.has("KeyE") ? 1 : 0) - (this.keys.has("KeyC") || this.keys.has("KeyQ") ? 1 : 0);

      // Compute camera basis vectors from yaw & pitch
      const cy = Math.cos(state.yaw), sy = Math.sin(state.yaw);
      const cp = Math.cos(state.pitch), sp = Math.sin(state.pitch);
      // Forward points from eye toward target
      const fx = -cp * cy, fy = -sp, fz = -cp * sy;
      // Right vector = normalize(forward x up)
      let rx = -fz, rz = fx;
      const rl = Math.hypot(rx, rz) || 1;
      rx /= rl; rz /= rl;

      const thrusting = fwd !== 0 || strafe !== 0 || vert !== 0;
      if (thrusting) {
        this.freeFlight = true;
        const accel = shift ? 16.0 : 5.5;
        this.vel[0] += (fx * fwd + rx * strafe) * accel * dt;
        this.vel[1] += (fy * fwd + vert) * accel * dt;
        this.vel[2] += (fz * fwd + rz * strafe) * accel * dt;
      }

      if (this.keys.has("KeyX")) this.brake();

      // Exponential zero-G inertial damping
      const damp = Math.exp(-3.4 * dt);
      this.vel[0] *= damp;
      this.vel[1] *= damp;
      this.vel[2] *= damp;

      this.offset[0] += this.vel[0] * dt;
      this.offset[1] += this.vel[1] * dt;
      this.offset[2] += this.vel[2] * dt;

      // Softly tether max drift radius so ship never escapes the cosmos
      const offR = Math.hypot(this.offset[0], this.offset[1], this.offset[2]);
      if (offR > 16.0) {
        const s = 16.0 / offR;
        this.offset[0] *= s; this.offset[1] *= s; this.offset[2] *= s;
      }

      // Gently ease offset toward active orbitAnchor (origin or locked target!) when in Orbit Pilot mode
      if (!this.freeFlight) {
        const back = 1.0 - Math.exp(-7.5 * dt);
        this.offset[0] += (this.orbitAnchor[0] - this.offset[0]) * back;
        this.offset[1] += (this.orbitAnchor[1] - this.offset[1]) * back;
        this.offset[2] += (this.orbitAnchor[2] - this.offset[2]) * back;
      }

      // Angular-momentum coasting after mouse flick
      if (!state.dragging) {
        state.targetYaw += this.yawVel * dt;
        state.targetPitch = Math.max(-1.48, Math.min(1.48, state.targetPitch + this.pitchVel * dt));
        const aDamp = Math.exp(-6.2 * dt);
        this.yawVel *= aDamp;
        this.pitchVel *= aDamp;
      }

      // Dynamic speed, Hyperdrive Boost Capacitor & relativistic warp envelope
      const spd = Math.hypot(this.vel[0], this.vel[1], this.vel[2]);
      this.speedNorm = Math.min(1.0, spd / 5.5);
      if (shift && thrusting) {
        this.boostCap = Math.max(0.18, this.boostCap - dt * 0.24);
      } else {
        this.boostCap = Math.min(1.0, this.boostCap + dt * 0.34);
      }
      if (this.speedNorm > 0.015) {
        const rPc = 1e-11 * (Math.pow(10, state.uFocus) - 1);
        this.totalDistPc += rPc * this.speedNorm * 0.42 * dt;
        this._careerSaveTick += dt;
        if (this._careerSaveTick > 4.0) {
          this._careerSaveTick = 0.0;
          this._saveCareer();
        }
      }
      this.scaleJumpImpulse = Math.max(0.0, this.scaleJumpImpulse - dt * 1.65);
      const targetWarp = Math.min(1.0, (shift && thrusting ? 0.78 : this.speedNorm * 0.42) + this.scaleJumpImpulse);
      this.warpFactor += (targetWarp - this.warpFactor) * Math.min(1.0, dt * 8.0);

      const targetFov = 52.0 + this.warpFactor * 14.0;
      this.fovDeg += (targetFov - this.fovDeg) * Math.min(1.0, dt * 7.5);

      if (this.scanPulse > 0) this.scanPulse = Math.max(0, this.scanPulse - dt * 0.85);
      if (this.toastTimer > 0) this.toastTimer = Math.max(0, this.toastTimer - dt);
    }

    formatSpeedLabel(uFocus) {
      const s = this.speedNorm + this.scaleJumpImpulse * 0.8;
      if (s < 0.015) return "0.00 km/s · STATIONKEEP";
      const rPc = 1e-11 * (Math.pow(10, uFocus) - 1);
      const vPcS = rPc * s * 0.42;
      const vKmS = vPcS * 3.08567758e13;
      const cKmS = 299792.458;
      if (vKmS < 90000) return `${vKmS.toLocaleString(undefined, { maximumFractionDigits: 1 })} km/s`;
      const vC = vKmS / cKmS;
      if (vC < 1000) return `${vC.toFixed(2)} c`;
      const vLyS = vPcS * 3.26156;
      if (vLyS < 1e4) return `${vLyS.toFixed(1)} ly/s`;
      return `${(vPcS / 1e6).toFixed(2)} Mpc/s`;
    }

    drawFlightHUD(octx, w, h, state, mvp, mapWorldPosFn, projectFn, nowSec) {
      const cx = w * 0.5, cy = h * 0.5;

      // 0. Subtle Translucent Obsidian Starship Canopy Framing (vanishes in Cinema Mode)
      if (!state.cinemaMode && w >= 960) {
        octx.save();
        octx.strokeStyle = "rgba(148, 163, 184, 0.11)";
        octx.lineWidth = 1.25;
        // Upper-left & upper-right obsidian windshield strut curves
        octx.beginPath();
        octx.moveTo(268, 68); octx.lineTo(318, 92); octx.lineTo(318, 108);
        octx.moveTo(w - 316, 68); octx.lineTo(w - 366, 92); octx.lineTo(w - 366, 108);
        octx.moveTo(268, h - 78); octx.lineTo(318, h - 102);
        octx.moveTo(w - 316, h - 78); octx.lineTo(w - 366, h - 102);
        octx.stroke();
        octx.restore();
      }

      // 1. Relativistic Warp Speed-Lines (radiate softly during Shift Hyperdrive or Scale Jump)
      if (this.warpFactor > 0.06) {
        const wf = this.warpFactor;
        const maxR = Math.hypot(cx, cy);
        octx.save();
        for (let i = 0; i < STREAKS.length; i++) {
          const st = STREAKS[i];
          const phase = (st.seed + nowSec * (1.2 + wf * 2.4)) % 1.0;
          const r0 = 110 + phase * (maxR * 0.58);
          const len = (24 + wf * 140) * (0.4 + phase * 0.8);
          const r1 = r0 + len;
          const alpha = Math.sin(phase * Math.PI) * wf * 0.52;
          octx.strokeStyle = st.pink
            ? `rgba(236, 72, 153, ${alpha.toFixed(3)})`
            : `rgba(96, 165, 250, ${alpha.toFixed(3)})`;
          octx.lineWidth = st.pink ? 1.4 : 1.0;
          octx.beginPath();
          octx.moveTo(cx + st.cos * r0, cy + st.sin * r0);
          octx.lineTo(cx + st.cos * r1, cy + st.sin * r1);
          octx.stroke();
        }
        octx.restore();
      }

      // 2. Ultra-Sleek Top-Center Obsidian Galactic Heading Compass Tape (l = 0..360 deg)
      if (!state.cinemaMode && w >= 720) {
        const tapeW = 280, tapeY = 74;
        const lDeg = (((-state.yaw * 180) / Math.PI) % 360 + 360) % 360;
        const bDeg = (state.pitch * 180) / Math.PI;
        octx.save();
        octx.fillStyle = "rgba(5, 6, 10, 0.62)";
        octx.strokeStyle = "rgba(148, 163, 184, 0.16)";
        octx.lineWidth = 1;
        octx.beginPath();
        octx.roundRect(cx - tapeW / 2, tapeY - 11, tapeW, 24, 12);
        octx.fill();
        octx.stroke();

        // Clip inside tape
        octx.beginPath();
        octx.rect(cx - tapeW / 2 + 10, tapeY - 11, tapeW - 20, 24);
        octx.clip();

        octx.font = "600 9.5px ui-monospace, monospace";
        octx.textAlign = "center";
        const pxPerDeg = 2.6;
        const baseTick = Math.floor(lDeg / 15) * 15;
        for (let k = -4; k <= 4; k++) {
          const deg = (baseTick + k * 15 + 360) % 360;
          let diff = deg - lDeg;
          if (diff > 180) diff -= 360;
          if (diff < -180) diff += 360;
          const x = cx + diff * pxPerDeg;
          const major = deg % 90 === 0;
          octx.strokeStyle = major ? "rgba(236, 72, 153, 0.72)" : "rgba(148, 163, 184, 0.30)";
          octx.beginPath();
          octx.moveTo(x, tapeY - 10);
          octx.lineTo(x, tapeY - (major ? 4 : 6));
          octx.stroke();
          octx.fillStyle = major ? "#F8FAFC" : "#94A3B8";
          const lbl = deg === 0 ? "SGR A*" : `${deg}°`;
          octx.fillText(lbl, x, tapeY + 7);
        }
        octx.restore();

        // Center triangle caret & subtle b-latitude pill
        octx.fillStyle = "#60A5FA";
        octx.beginPath();
        octx.moveTo(cx, tapeY - 11);
        octx.lineTo(cx - 4, tapeY - 16);
        octx.lineTo(cx + 4, tapeY - 16);
        octx.closePath();
        octx.fill();
        octx.font = "600 9px ui-monospace, monospace";
        octx.fillStyle = "rgba(148, 163, 184, 0.65)";
        octx.textAlign = "center";
        octx.fillText(`l ${lDeg.toFixed(1)}°  ·  b ${bDeg >= 0 ? "+" : ""}${bDeg.toFixed(1)}°`, cx, tapeY + 24);
        octx.textAlign = "left";
      }

      // 3. Minimal Precision Flight Reticle (subtle center obsidian brackets)
      if (!state.cinemaMode) {
        const spread = 14 + this.warpFactor * 16;
        const retCol = this.warpFactor > 0.32 ? "rgba(236, 72, 153, 0.62)" : "rgba(248, 250, 252, 0.22)";
        octx.strokeStyle = retCol;
        octx.lineWidth = 1.1;
        // 4 subtle optical ticks around center
        octx.beginPath();
        octx.moveTo(cx - spread - 6, cy); octx.lineTo(cx - spread, cy);
        octx.moveTo(cx + spread, cy);     octx.lineTo(cx + spread + 6, cy);
        octx.moveTo(cx, cy - spread - 5); octx.lineTo(cx, cy - spread);
        octx.moveTo(cx, cy + spread);     octx.lineTo(cx, cy + spread + 5);
        octx.stroke();
        // Throttle arc on left/right of reticle when moving + Boost Capacitor micro-arc beneath reticle
        if (this.speedNorm > 0.02) {
          const arcSpan = Math.min(0.9, this.speedNorm * 0.9);
          octx.strokeStyle = this.warpFactor > 0.35 ? "rgba(236, 72, 153, 0.78)" : "rgba(96, 165, 250, 0.78)";
          octx.lineWidth = 1.8;
          octx.beginPath(); octx.arc(cx, cy, spread + 10, -arcSpan, arcSpan); octx.stroke();
          octx.beginPath(); octx.arc(cx, cy, spread + 10, Math.PI - arcSpan, Math.PI + arcSpan); octx.stroke();
        }
        if (this.boostCap < 0.99 || this.speedNorm > 0.02) {
          const halfArc = 0.52 * this.boostCap;
          octx.strokeStyle = this.boostCap < 0.35 ? "rgba(236, 72, 153, 0.85)" : "rgba(96, 165, 250, 0.58)";
          octx.lineWidth = 1.5;
          octx.beginPath();
          octx.arc(cx, cy, spread + 17, Math.PI * 0.5 - halfArc, Math.PI * 0.5 + halfArc);
          octx.stroke();
        }

        // 3b. 3D Prograde Velocity Vector Pip (-o-) during 6-DOF flight
        const spd3 = Math.hypot(this.vel[0], this.vel[1], this.vel[2]);
        if (spd3 > 0.18) {
          const vx = this.offset[0] + (this.vel[0] / spd3) * 3.5;
          const vy = this.offset[1] + (this.vel[1] / spd3) * 3.5;
          const vz = this.offset[2] + (this.vel[2] / spd3) * 3.5;
          const pv = projectFn(mvp, vx, vy, vz, w, h);
          if (pv && pv.sx > 270 && pv.sx < w - 320 && pv.sy > 84 && pv.sy < h - 84) {
            octx.strokeStyle = "rgba(96, 165, 250, 0.82)";
            octx.lineWidth = 1.3;
            octx.beginPath(); octx.arc(pv.sx, pv.sy, 5.5, 0, Math.PI * 2); octx.stroke();
            octx.beginPath();
            octx.moveTo(pv.sx - 11, pv.sy); octx.lineTo(pv.sx - 5.5, pv.sy);
            octx.moveTo(pv.sx + 5.5, pv.sy); octx.lineTo(pv.sx + 11, pv.sy);
            octx.moveTo(pv.sx, pv.sy - 10); octx.lineTo(pv.sx, pv.sy - 5.5);
            octx.stroke();
          }
        }
      }

      // 3c. Off-Screen Target Waypoint Chevron (guides manual 6-DOF flying toward locked target!)
      if (!state.cinemaMode && state.selected) {
        const s = state.selected;
        const [wx, wy, wz, vis] = mapWorldPosFn(s.ux ?? s.ux_log ?? 0, s.uy ?? s.uy_log ?? 0, s.uz ?? s.uz_log ?? 0, state.uFocus, state.linearMode);
        if (vis > 0.5) {
          const clipX = mvp[0] * wx + mvp[4] * wy + mvp[8] * wz + mvp[12];
          const clipY = mvp[1] * wx + mvp[5] * wy + mvp[9] * wz + mvp[13];
          const clipW = mvp[3] * wx + mvp[7] * wy + mvp[11] * wz + mvp[15];
          const ndcX = clipW > 0.001 ? clipX / clipW : -clipX * 10;
          const ndcY = clipW > 0.001 ? clipY / clipW : -clipY * 10;
          const sx = (ndcX * 0.5 + 0.5) * w;
          const sy = (1.0 - (ndcY * 0.5 + 0.5)) * h;
          const minX = 278, maxX = w - 328, minY = 98, maxY = h - 96;
          if (clipW <= 0.001 || sx < minX || sx > maxX || sy < minY || sy > maxY) {
            const dx = sx - cx, dy = sy - cy;
            const ang = Math.atan2(dy, dx);
            const ex = Math.max(minX + 18, Math.min(maxX - 18, cx + Math.cos(ang) * Math.min(w * 0.34, 380)));
            const ey = Math.max(minY + 18, Math.min(maxY - 18, cy + Math.sin(ang) * Math.min(h * 0.36, 280)));
            octx.save();
            octx.translate(ex, ey);
            octx.rotate(ang);
            octx.strokeStyle = "#EC4899";
            octx.fillStyle = "rgba(236, 72, 153, 0.25)";
            octx.lineWidth = 1.5;
            octx.beginPath();
            octx.moveTo(9, 0); octx.lineTo(-6, -6); octx.lineTo(-3, 0); octx.lineTo(-6, 6);
            octx.closePath();
            octx.fill(); octx.stroke();
            octx.restore();
            octx.font = "700 9.5px ui-monospace, monospace";
            octx.fillStyle = "#F472B6";
            octx.textAlign = "center";
            octx.fillText(s.name.slice(0, 18).toUpperCase(), ex, ey + 17);
            octx.textAlign = "left";
          }
        }
      }

      // 4. Cursor 3D Hover Target-Lock Diamond Bracket
      if (this.hovered) {
        const hObj = this.hovered;
        const [wx, wy, wz, vis] = mapWorldPosFn(hObj.ux, hObj.uy, hObj.uz, state.uFocus, state.linearMode);
        if (vis > 0.5) {
          const p = projectFn(mvp, wx, wy, wz, w, h);
          if (p) {
            const br = 13;
            octx.strokeStyle = "#60A5FA";
            octx.lineWidth = 1.4;
            octx.beginPath();
            octx.moveTo(p.sx, p.sy - br); octx.lineTo(p.sx + br, p.sy);
            octx.lineTo(p.sx, p.sy + br); octx.lineTo(p.sx - br, p.sy);
            octx.closePath();
            octx.stroke();
            const tag = `${hObj.name} · CLICK TO SCAN`;
            octx.font = "600 10.5px ui-monospace, monospace";
            const tw = octx.measureText(tag).width + 14;
            octx.fillStyle = "rgba(5, 6, 10, 0.88)";
            octx.fillRect(p.sx + 16, p.sy - 10, tw, 20);
            octx.strokeStyle = "rgba(96, 165, 250, 0.55)";
            octx.strokeRect(p.sx + 16, p.sy - 10, tw, 20);
            octx.fillStyle = "#F8FAFC";
            octx.fillText(tag, p.sx + 23, p.sy + 3.5);
          }
        }
      }

      // 5. Expanding Obsidian Scanner Pulse Ring around Scanned Target
      if (this.scanPulse > 0.01 && this.scanTarget) {
        const s = this.scanTarget;
        const [wx, wy, wz, vis] = mapWorldPosFn(s.ux ?? s.ux_log ?? 0, s.uy ?? s.uy_log ?? 0, s.uz ?? s.uz_log ?? 0, state.uFocus, state.linearMode);
        if (vis > 0.5) {
          const p = projectFn(mvp, wx, wy, wz, w, h);
          if (p) {
            const prog = 1.0 - this.scanPulse;
            const rad = 14 + prog * 68;
            octx.strokeStyle = `rgba(236, 72, 153, ${(this.scanPulse * 0.85).toFixed(3)})`;
            octx.lineWidth = 1.8;
            octx.beginPath(); octx.arc(p.sx, p.sy, rad, 0, Math.PI * 2); octx.stroke();
            octx.strokeStyle = `rgba(96, 165, 250, ${(this.scanPulse * 0.65).toFixed(3)})`;
            octx.lineWidth = 1.0;
            octx.beginPath(); octx.arc(p.sx, p.sy, rad * 0.62, 0, Math.PI * 2); octx.stroke();
          }
        }
      }

      // 6. Sleek Obsidian Discovery Toast Banner
      if (this.toastTimer > 0.01 && this.toastText) {
        const a = Math.min(1.0, this.toastTimer * 1.4);
        octx.save();
        octx.globalAlpha = a;
        octx.font = "700 11px ui-monospace, monospace";
        const tw = octx.measureText(this.toastText).width + 28;
        const ty = state.cinemaMode ? 62 : 112;
        octx.fillStyle = "rgba(6, 7, 12, 0.90)";
        octx.beginPath(); octx.roundRect(cx - tw / 2, ty, tw, 28, 14); octx.fill();
        octx.strokeStyle = "rgba(236, 72, 153, 0.72)";
        octx.lineWidth = 1.1;
        octx.stroke();
        octx.fillStyle = "#F8FAFC";
        octx.textAlign = "center";
        octx.fillText(this.toastText, cx, ty + 17.5);
        octx.restore();
      }
    }
  }

  window.LivingCosmosFlight = {
    COSMIC_BEACONS,
    FlightController,
  };
})();
