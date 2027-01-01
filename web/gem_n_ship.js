/* Nuclide Research ||| Living Cosmos v5.0 - Embedded GEM-N Ship Computer
 * Zero external scripts/CDNs. Strict CSP compliant (youtube-nocookie.com iframe allowlist only).
 *
 * Three Rule-of-3 Cockpit Workstation Apps inside your spaceship:
 *   1. Holoscreen : In-ship YouTube Cinema Monitor + draggable corner Mini-TV PiP mode
 *   2. Comms      : Live 3D WebGL2 + HUD Spaceflight Postcard snapshot & X / Bluesky / Threads / Reddit broadcast
 *   3. GEM-N OS   : Live Ship Telemetry + interactive `gem-n>` flight command shell + persistent Captain's Log
 */
(function () {
  "use strict";

  const YOUTUBE_PRESETS = [
    { id: "4xDzrJKXOOY", label: "Synthwave Radio",  desc: "Lofi Girl · 24/7 Synthwave Space Flight Radio" },
    { id: "l3QQQu7QLoM", label: "NASA 4K Sun",      desc: "NASA Goddard · A Decade of Sun (4K)" },
    { id: "xrGAQCq9BMU", label: "Cassini Saturn",   desc: "NASA JPL · Cassini Grand Finale at Saturn" },
    { id: "1C_zuHf6lP4", label: "JWST Deep Field",  desc: "NASA · First Images from James Webb" },
    { id: "oAVjF_7ensg", label: "Hubble 3D HUDF",   desc: "Deep Astronomy · Hubble Ultra Deep Field 3D" },
    { id: "nr5Pj6GQL2o", label: "Moon 4K Tour",     desc: "NASA Goddard · Tour of the Moon (4K)" },
    { id: "S6qw5_YA8iE", label: "Black Hole 360",   desc: "Relativistic Kerr Horizon Simulation" },
    { id: "4czjS9h4Fpg", label: "Mars Landing 4K",  desc: "NASA · Perseverance Mars Touchdown" },
    { id: "jfKfPfyJRdk", label: "Lofi Space Radio", desc: "24/7 Chill Beats for Deep-Space Cruise" },
  ];

  const STORAGE_KEY_LOG = "nuclide_gemn_ship_log_v5";
  const STORAGE_KEY_FEED = "nuclide_gemn_ship_feed_v5";
  const STORAGE_KEY_YT = "nuclide_gemn_ship_yt_v5";
  const STORAGE_KEY_QUEUE = "nuclide_gemn_ship_queue_v6";

  const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;

  function parseYouTubeId(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;
    if (YT_ID_RE.test(s)) return s;
    try {
      const u = new URL(s.startsWith("http") ? s : `https://${s}`);
      const host = u.hostname.replace(/^www\./, "").toLowerCase();
      if (host === "youtu.be") {
        const seg = u.pathname.split("/").filter(Boolean)[0] || "";
        return YT_ID_RE.test(seg) ? seg : null;
      }
      if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
        const v = u.searchParams.get("v");
        if (v && YT_ID_RE.test(v)) return v;
        const parts = u.pathname.split("/").filter(Boolean);
        if (parts.length >= 2 && ["embed", "shorts", "live", "v"].includes(parts[0]) && YT_ID_RE.test(parts[1])) {
          return parts[1];
        }
      }
    } catch (_err) {
      // Fallback pattern scan for pasted share snippets
      const m = s.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([A-Za-z0-9_-]{11})/);
      if (m && YT_ID_RE.test(m[1])) return m[1];
    }
    return null;
  }

  function buildNoCookieEmbedUrl(videoId, autoplay) {
    const ap = autoplay ? "1" : "0";
    return `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=${ap}&rel=0&modestbranding=1&playsinline=1`;
  }

  function sanitizeShareText(raw) {
    return String(raw || "").replace(/\u2014/g, "-").trim();
  }

  class GemNShipComputer {
    constructor(bridge) {
      this.bridge = bridge;
      this.win = document.getElementById("gemn-window");
      this.toggleBtn = document.getElementById("btn-gem-n");
      this.open = false;
      this.pipMode = false;
      this.activeTab = "holoscreen";
      this.currentVideoId = null;
      this.currentVideoTitle = "Holoscreen Standby";
      this.lastPostcardUrl = null;
      this.lastPostcardBlob = null;
      this.dragState = null;
      this.offsetX = 0;
      this.offsetY = 0;
      this.termLines = [
        "GEM-N ||| Ship Computer v6.0 online (Obsidian Optical Bus).",
        "Type 'help' for flight, holoscreen, playlist, and broadcast commands.",
      ];
      this.feed = this._loadFeed();
      this.queue = this._loadQueue();
      this.queueIdx = 0;
      this.corner = "bl";
      this._bindDOM();
      this._renderPresets();
      this._renderQueue();
      this._renderFeed();
      this._renderTerm();
      this._loadSavedLog();
      this._loadSavedVideoId();
      this._startTelemetryTick();
    }

    _loadQueue() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY_QUEUE);
        const arr = raw ? JSON.parse(raw) : null;
        if (Array.isArray(arr) && arr.length) return arr.slice(0, 12);
      } catch (_e) {}
      return [
        { id: YOUTUBE_PRESETS[0].id, label: YOUTUBE_PRESETS[0].label },
        { id: YOUTUBE_PRESETS[1].id, label: YOUTUBE_PRESETS[1].label },
        { id: YOUTUBE_PRESETS[2].id, label: YOUTUBE_PRESETS[2].label },
      ];
    }

    _saveQueue() {
      try { window.localStorage.setItem(STORAGE_KEY_QUEUE, JSON.stringify(this.queue.slice(0, 12))); } catch (_e) {}
    }

    _renderQueue() {
      const box = document.getElementById("gemn-yt-queue");
      if (!box) return;
      box.innerHTML = "";
      this.queue.forEach((item, idx) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "mini-pill gemn-q-item" + (this.currentVideoId === item.id ? " active" : "");
        chip.textContent = `${idx + 1}. ${item.label}`;
        chip.title = `Play ${item.label} (${item.id})`;
        chip.addEventListener("click", () => {
          this.queueIdx = idx;
          this.loadYouTube(item.id, item.label, true);
        });
        box.appendChild(chip);
      });
    }

    addToQueue(raw) {
      const vid = parseYouTubeId(raw);
      if (!vid) {
        this._setYtStatus("Paste a valid YouTube link or 11-char ID to queue.");
        return;
      }
      if (!this.queue.some((q) => q.id === vid)) {
        const preset = YOUTUBE_PRESETS.find((p) => p.id === vid);
        this.queue.push({ id: vid, label: preset ? preset.label : `YT ${vid.slice(0, 6)}` });
        if (this.queue.length > 12) this.queue.shift();
        this._saveQueue();
      }
      this._renderQueue();
      this._setYtStatus(`QUEUED · ${vid} (${this.queue.length} tracks in Ship Playlist)`);
    }

    stepQueue(dir) {
      if (!this.queue.length) return;
      this.queueIdx = ((this.queueIdx + dir) % this.queue.length + this.queue.length) % this.queue.length;
      const item = this.queue[this.queueIdx];
      this.loadYouTube(item.id, item.label, true);
    }

    snapCorner(corner) {
      if (!this.win) return;
      this.corner = corner;
      this.offsetX = 0;
      this.offsetY = 0;
      this.win.style.transform = "";
      this.win.classList.remove("gemn-corner-bl", "gemn-corner-br", "gemn-corner-tl", "gemn-corner-tr");
      this.win.classList.add(`gemn-corner-${corner}`);
      document.querySelectorAll(".gemn-snap-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.corner === corner);
      });
    }

    _loadFeed() {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY_FEED);
        const arr = raw ? JSON.parse(raw) : [];
        return Array.isArray(arr) ? arr.slice(0, 8) : [];
      } catch (_e) {
        return [];
      }
    }

    _saveFeed() {
      try {
        window.localStorage.setItem(STORAGE_KEY_FEED, JSON.stringify(this.feed.slice(0, 8)));
      } catch (_e) {}
    }

    _loadSavedLog() {
      const box = document.getElementById("gemn-log-notes");
      if (!box) return;
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY_LOG);
        if (saved !== null) box.value = saved;
      } catch (_e) {}
      box.addEventListener("input", () => {
        try { window.localStorage.setItem(STORAGE_KEY_LOG, box.value); } catch (_e) {}
      });
    }

    _loadSavedVideoId() {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY_YT);
        if (saved && YT_ID_RE.test(saved)) {
          const inp = document.getElementById("gemn-yt-input");
          if (inp) inp.value = saved;
        }
      } catch (_e) {}
    }

    _bindDOM() {
      if (!this.win) return;

      if (this.toggleBtn) {
        this.toggleBtn.addEventListener("click", () => this.toggle());
      }

      const btnClose = document.getElementById("gemn-btn-close");
      if (btnClose) btnClose.addEventListener("click", () => this.setOpen(false));

      const btnPip = document.getElementById("gemn-btn-pip");
      if (btnPip) btnPip.addEventListener("click", () => this.setPip(!this.pipMode));

      const btnExpand = document.getElementById("gemn-btn-expand");
      if (btnExpand) btnExpand.addEventListener("click", () => this.setPip(false));

      const btnPrevTrack = document.getElementById("gemn-btn-prev");
      if (btnPrevTrack) btnPrevTrack.addEventListener("click", () => this.stepQueue(-1));

      const btnNextTrack = document.getElementById("gemn-btn-next");
      if (btnNextTrack) btnNextTrack.addEventListener("click", () => this.stepQueue(1));

      document.querySelectorAll(".gemn-snap-btn").forEach((btn) => {
        btn.addEventListener("click", () => this.snapCorner(btn.dataset.corner));
      });

      // Tab switching inside GEM-N
      document.querySelectorAll(".gemn-tab").forEach((tab) => {
        tab.addEventListener("click", () => this.switchTab(tab.dataset.gtab));
      });

      // Draggable titlebar across the cockpit windshield
      const titlebar = document.getElementById("gemn-titlebar");
      if (titlebar) {
        titlebar.addEventListener("pointerdown", (e) => {
          if (e.target.closest("button")) return;
          this.dragState = {
            startX: e.clientX,
            startY: e.clientY,
            origX: this.offsetX,
            origY: this.offsetY,
          };
          titlebar.setPointerCapture(e.pointerId);
        });
        titlebar.addEventListener("pointermove", (e) => {
          if (!this.dragState) return;
          const dx = e.clientX - this.dragState.startX;
          const dy = e.clientY - this.dragState.startY;
          this.offsetX = Math.max(-720, Math.min(720, this.dragState.origX + dx));
          this.offsetY = Math.max(-460, Math.min(240, this.dragState.origY + dy));
          this.win.style.transform = `translate3d(${Math.round(this.offsetX)}px, ${Math.round(this.offsetY)}px, 0)`;
        });
        titlebar.addEventListener("pointerup", () => { this.dragState = null; });
        titlebar.addEventListener("pointercancel", () => { this.dragState = null; });
      }

      // Holoscreen (YouTube) controls
      const ytForm = document.getElementById("gemn-yt-form");
      const ytInput = document.getElementById("gemn-yt-input");
      if (ytForm && ytInput) {
        ytForm.addEventListener("submit", (e) => {
          e.preventDefault();
          const vid = parseYouTubeId(ytInput.value);
          if (!vid) {
            this._setYtStatus("Invalid YouTube URL or 11-char ID.");
            return;
          }
          this.loadYouTube(vid, `Custom Stream (${vid})`, true);
        });
      }
      const btnStopYt = document.getElementById("gemn-yt-stop");
      if (btnStopYt) btnStopYt.addEventListener("click", () => this.stopYouTube());

      const btnAddQueue = document.getElementById("gemn-yt-addq");
      if (btnAddQueue && ytInput) {
        btnAddQueue.addEventListener("click", () => this.addToQueue(ytInput.value || this.currentVideoId || YOUTUBE_PRESETS[0].id));
      }

      const btnFindYt = document.getElementById("gemn-yt-find");
      if (btnFindYt) {
        btnFindYt.addEventListener("click", () => {
          const q = (ytInput && ytInput.value.trim() && !parseYouTubeId(ytInput.value)) ? ytInput.value.trim() : "space ambient 4k nasa";
          window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, "_blank", "noopener,noreferrer");
        });
      }

      const btnYtMini = document.getElementById("gemn-yt-mini");
      if (btnYtMini) btnYtMini.addEventListener("click", () => {
        if (!this.currentVideoId) this.loadYouTube(YOUTUBE_PRESETS[0].id, YOUTUBE_PRESETS[0].desc, true);
        this.setPip(true);
      });

      const standbyBtn = document.getElementById("gemn-standby-launch");
      if (standbyBtn) {
        standbyBtn.addEventListener("click", () => {
          this.loadYouTube(YOUTUBE_PRESETS[0].id, YOUTUBE_PRESETS[0].desc, true);
        });
      }

      // Comms / Social Broadcast controls
      const btnSnap = document.getElementById("gemn-btn-snap");
      if (btnSnap) btnSnap.addEventListener("click", () => this.capturePostcard());

      const btnAutofill = document.getElementById("gemn-btn-autofill");
      if (btnAutofill) btnAutofill.addEventListener("click", () => this.autofillCaption());

      const postText = document.getElementById("gemn-post-text");
      if (postText) {
        postText.addEventListener("input", () => this._updateCharCount());
      }

      const bindShare = (id, platform) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener("click", () => this.shareTo(platform));
      };
      bindShare("gemn-share-x", "x");
      bindShare("gemn-share-bsky", "bluesky");
      bindShare("gemn-share-threads", "threads");
      bindShare("gemn-share-reddit", "reddit");
      bindShare("gemn-share-copy", "copy");
      bindShare("gemn-share-native", "native");

      const btnSavePng = document.getElementById("gemn-btn-save-png");
      if (btnSavePng) btnSavePng.addEventListener("click", () => this.downloadPostcard());

      const btnCopyImg = document.getElementById("gemn-btn-copy-img");
      if (btnCopyImg) btnCopyImg.addEventListener("click", () => this.copyPostcardImage());

      // GEM-N OS Shell form
      const termForm = document.getElementById("gemn-term-form");
      const termInput = document.getElementById("gemn-term-input");
      if (termForm && termInput) {
        termForm.addEventListener("submit", (e) => {
          e.preventDefault();
          const cmd = termInput.value.trim();
          termInput.value = "";
          if (cmd) this.runCommand(cmd);
        });
      }
    }

    _renderPresets() {
      const box = document.getElementById("gemn-yt-presets");
      if (!box) return;
      box.innerHTML = "";
      for (const ch of YOUTUBE_PRESETS) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "mini-pill gemn-ch-pill";
        btn.dataset.vid = ch.id;
        btn.textContent = ch.label;
        btn.title = ch.desc;
        btn.addEventListener("click", () => this.loadYouTube(ch.id, ch.desc, true));
        box.appendChild(btn);
      }
    }

    _setYtStatus(msg) {
      const el = document.getElementById("gemn-yt-status");
      if (el) el.textContent = msg;
    }

    loadYouTube(videoId, label = "", autoplay = true) {
      if (!YT_ID_RE.test(videoId)) return;
      this.currentVideoId = videoId;
      this.currentVideoTitle = label || `YouTube (${videoId})`;
      try { window.localStorage.setItem(STORAGE_KEY_YT, videoId); } catch (_e) {}

      const frame = document.getElementById("gemn-yt-frame");
      const standby = document.getElementById("gemn-yt-standby");
      if (frame) {
        frame.src = buildNoCookieEmbedUrl(videoId, autoplay);
        frame.classList.remove("hidden");
      }
      if (standby) standby.classList.add("hidden");

      const inp = document.getElementById("gemn-yt-input");
      if (inp) inp.value = videoId;

      document.querySelectorAll(".gemn-ch-pill").forEach((p) => {
        p.classList.toggle("active", p.dataset.vid === videoId);
      });
      this._renderQueue();
      this._setYtStatus(`TUNED · ${this.currentVideoTitle}`);
      this._logTerm(`holoscreen: tuned youtube-nocookie/${videoId}`);
    }

    stopYouTube() {
      this.currentVideoId = null;
      this.currentVideoTitle = "Holoscreen Standby";
      const frame = document.getElementById("gemn-yt-frame");
      const standby = document.getElementById("gemn-yt-standby");
      if (frame) {
        frame.src = "about:blank";
        frame.classList.add("hidden");
      }
      if (standby) standby.classList.remove("hidden");
      document.querySelectorAll(".gemn-ch-pill").forEach((p) => p.classList.remove("active"));
      this._setYtStatus("STANDBY · Paste any YouTube link or choose a channel");
    }

    setOpen(on) {
      this.open = Boolean(on);
      if (this.win) this.win.classList.toggle("hidden", !this.open);
      if (this.toggleBtn) {
        this.toggleBtn.classList.toggle("pink-active", this.open);
      }
      if (this.open) {
        this.refreshTelemetry();
        if (this.activeTab === "comms") {
          const box = document.getElementById("gemn-post-text");
          if (box && !box.value.trim()) this.autofillCaption();
        }
      }
    }

    toggle() {
      this.setOpen(!this.open);
    }

    setPip(on) {
      this.pipMode = Boolean(on);
      if (this.win) this.win.classList.toggle("pip-mode", this.pipMode);
      const btnPip = document.getElementById("gemn-btn-pip");
      if (btnPip) btnPip.classList.toggle("active", this.pipMode);
      if (this.pipMode) this.switchTab("holoscreen");
    }

    switchTab(tabName) {
      this.activeTab = tabName;
      document.querySelectorAll(".gemn-tab").forEach((t) => {
        t.classList.toggle("active", t.dataset.gtab === tabName);
      });
      document.querySelectorAll(".gemn-pane").forEach((p) => {
        p.classList.toggle("active", p.id === `gpane-${tabName}`);
      });
      if (tabName === "comms") {
        const box = document.getElementById("gemn-post-text");
        if (box && !box.value.trim()) this.autofillCaption();
        if (!this.lastPostcardUrl) this.capturePostcard();
      } else if (tabName === "os") {
        this.refreshTelemetry();
      }
    }

    autofillCaption() {
      const snap = this.bridge ? this.bridge.getSnapshot() : null;
      const box = document.getElementById("gemn-post-text");
      if (!box || !snap) return;
      const loc = snap.selectedName
        ? `${snap.selectedName} (${snap.selectedDist || snap.scaleDist})`
        : `${snap.scaleLabel} (${snap.scaleDist})`;
      const ytNote = this.currentVideoId ? ` | Watching on Ship Holoscreen` : "";
      const txt = `Cruising past ${loc} in Living Cosmos v6.0 (${snap.pilotRank}) | Galactic l ${snap.lDeg.toFixed(1)} deg, b ${snap.bDeg >= 0 ? "+" : ""}${snap.bDeg.toFixed(1)} deg | ${snap.discoveries}/${snap.totalBeacons} Beacons${ytNote} | Nuclide Research |||`;
      box.value = sanitizeShareText(txt);
      this._updateCharCount();
    }

    _updateCharCount() {
      const box = document.getElementById("gemn-post-text");
      const counter = document.getElementById("gemn-char-count");
      if (!box || !counter) return;
      const n = box.value.length;
      counter.textContent = `${n} / 280`;
      counter.classList.toggle("over", n > 280);
    }

    _setCommsStatus(msg) {
      const el = document.getElementById("gemn-comms-status");
      if (el) el.textContent = msg;
    }

    capturePostcard() {
      if (!this.bridge || !this.bridge.requestPostcard) return;
      this._setCommsStatus("Capturing live 3D HDR viewport...");
      this.bridge.requestPostcard((dataUrl, blob) => {
        this.lastPostcardUrl = dataUrl;
        this.lastPostcardBlob = blob;
        const img = document.getElementById("gemn-postcard-img");
        const empty = document.getElementById("gemn-postcard-empty");
        if (img) {
          img.src = dataUrl;
          img.classList.remove("hidden");
        }
        if (empty) empty.classList.add("hidden");
        this._setCommsStatus("Postcard captured (1200x675 PNG ready to attach or save).");
        this._logTerm("comms: live 1200x675 HDR flight postcard captured.");
      });
    }

    downloadPostcard() {
      if (!this.lastPostcardUrl) {
        this.capturePostcard();
        return;
      }
      const a = document.createElement("a");
      a.href = this.lastPostcardUrl;
      a.download = `nuclide-living-cosmos-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      this._setCommsStatus("Saved flight postcard PNG to downloads.");
    }

    async copyPostcardImage() {
      if (!this.lastPostcardBlob) {
        this._setCommsStatus("Click Snap View first to capture a postcard.");
        return;
      }
      try {
        if (navigator.clipboard && window.ClipboardItem) {
          await navigator.clipboard.write([new window.ClipboardItem({ "image/png": this.lastPostcardBlob })]);
          this._setCommsStatus("Postcard image copied to clipboard! Paste right into your post.");
          return;
        }
      } catch (_err) {}
      this.downloadPostcard();
      this._setCommsStatus("Clipboard image unavailable; saved PNG to downloads instead.");
    }

    async shareTo(platform) {
      const box = document.getElementById("gemn-post-text");
      const text = sanitizeShareText(box ? box.value : "");
      if (!text) {
        this._setCommsStatus("Write or auto-fill a flight caption first.");
        return;
      }
      const enc = encodeURIComponent(text);
      const urlEnc = encodeURIComponent("https://www.nuclide-research.com/");

      if (platform === "copy") {
        try {
          await navigator.clipboard.writeText(text);
          this._setCommsStatus("Post text copied to clipboard.");
        } catch (_e) {
          this._setCommsStatus("Copy blocked by browser permissions.");
        }
      } else if (platform === "native") {
        if (navigator.share) {
          try {
            const payload = { title: "Nuclide Research ||| Living Cosmos v5.0", text };
            if (this.lastPostcardBlob && navigator.canShare) {
              const file = new File([this.lastPostcardBlob], "living-cosmos-postcard.png", { type: "image/png" });
              if (navigator.canShare({ files: [file] })) payload.files = [file];
            }
            await navigator.share(payload);
            this._setCommsStatus("Shared via system share sheet.");
          } catch (_e) {
            this._setCommsStatus("Native share cancelled.");
          }
        } else {
          this._setCommsStatus("System share unavailable in this browser; use X, Bluesky, Threads, or Reddit.");
        }
      } else {
        let intentUrl = "";
        if (platform === "x") intentUrl = `https://x.com/intent/tweet?text=${enc}`;
        else if (platform === "bluesky") intentUrl = `https://bsky.app/intent/compose?text=${enc}`;
        else if (platform === "threads") intentUrl = `https://www.threads.net/intent/post?text=${enc}`;
        else if (platform === "reddit") intentUrl = `https://www.reddit.com/submit?title=${encodeURIComponent("Nuclide Research ||| Living Cosmos v5.0 Flight Log")}&text=${enc}&url=${urlEnc}`;
        if (intentUrl) {
          window.open(intentUrl, "_blank", "noopener,noreferrer");
          this._setCommsStatus(`Opened ${platform.toUpperCase()} composer (attach your snapped PNG!).`);
        }
      }

      this.feed.unshift({
        ts: new Date().toISOString().slice(11, 19) + " UTC",
        platform: platform.toUpperCase(),
        text: text.slice(0, 140),
      });
      this.feed = this.feed.slice(0, 8);
      this._saveFeed();
      this._renderFeed();
    }

    _renderFeed() {
      const box = document.getElementById("gemn-feed-list");
      if (!box) return;
      box.innerHTML = "";
      if (!this.feed.length) {
        const empty = document.createElement("div");
        empty.className = "gemn-feed-empty";
        empty.textContent = "No dispatches transmitted yet. Snap a view and share your flight log.";
        box.appendChild(empty);
        return;
      }
      for (const item of this.feed.slice(0, 4)) {
        const row = document.createElement("div");
        row.className = "gemn-feed-item";
        const meta = document.createElement("div");
        meta.className = "gemn-feed-meta";
        meta.textContent = `${item.platform} · ${item.ts}`;
        const body = document.createElement("div");
        body.className = "gemn-feed-body";
        body.textContent = item.text;
        row.appendChild(meta);
        row.appendChild(body);
        box.appendChild(row);
      }
    }

    _logTerm(line) {
      this.termLines.push(String(line));
      if (this.termLines.length > 36) this.termLines = this.termLines.slice(-36);
      this._renderTerm();
    }

    _renderTerm() {
      const out = document.getElementById("gemn-term-out");
      if (!out) return;
      out.textContent = this.termLines.join("\n");
      out.scrollTop = out.scrollHeight;
    }

    runCommand(raw) {
      this._logTerm(`gem-n> ${raw}`);
      const parts = raw.trim().split(/\s+/);
      const cmd = (parts[0] || "").toLowerCase();
      const arg = parts.slice(1).join(" ").trim();

      if (cmd === "help") {
        this._logTerm("Commands: status | fly <name> | scale <1..8> | beacon | yt <url|id|stop> | pip | snap | post <msg> | drift <kyr> | cinema | audio | clear");
        return;
      }
      if (cmd === "clear") {
        this.termLines = ["GEM-N ||| Terminal cleared."];
        this._renderTerm();
        return;
      }
      if (cmd === "status") {
        const s = this.bridge ? this.bridge.getSnapshot() : null;
        if (s) {
          this._logTerm(`POS: ${s.scaleLabel} | r=${s.scaleDist} | l=${s.lDeg.toFixed(1)} b=${s.bDeg.toFixed(1)} | ${s.speedLabel}`);
          this._logTerm(`MODE: ${s.freeFlight ? "6-DOF" : "ORBIT"} | FOV=${s.fovDeg.toFixed(1)} deg | BEACONS=${s.discoveries}/${s.totalBeacons} | SYMPY=10/10`);
        }
        return;
      }
      if (cmd === "fly" && arg) {
        if (this.bridge) this.bridge.flyToQuery(arg);
        this._logTerm(`autopilot: locking course -> ${arg}`);
        return;
      }
      if (cmd === "scale") {
        const n = parseInt(arg, 10);
        if (n >= 1 && n <= 8 && this.bridge) {
          this.bridge.jumpToScale(n);
          this._logTerm(`warp: engaged Scale ${n}`);
        } else {
          this._logTerm("usage: scale <1..8>");
        }
        return;
      }
      if (cmd === "beacon") {
        if (this.bridge) this.bridge.nextBeacon();
        this._logTerm("scanner: locking next unscanned Cosmic Beacon.");
        return;
      }
      if (cmd === "yt") {
        if (arg.toLowerCase() === "stop") {
          this.stopYouTube();
          this._logTerm("holoscreen: returned to standby.");
          return;
        }
        const vid = parseYouTubeId(arg) || YOUTUBE_PRESETS[0].id;
        this.switchTab("holoscreen");
        this.loadYouTube(vid, `Stream (${vid})`, true);
        return;
      }
      if (cmd === "pip") {
        this.setPip(!this.pipMode);
        this._logTerm(`holoscreen: mini-tv pip = ${this.pipMode ? "ON" : "OFF"}`);
        return;
      }
      if (cmd === "snap") {
        this.switchTab("comms");
        this.capturePostcard();
        return;
      }
      if (cmd === "post") {
        this.switchTab("comms");
        const box = document.getElementById("gemn-post-text");
        if (box && arg) {
          box.value = sanitizeShareText(`${arg} | Nuclide Research |||`);
          this._updateCharCount();
        } else {
          this.autofillCaption();
        }
        this.capturePostcard();
        this._logTerm("comms: draft staged with live postcard.");
        return;
      }
      if (cmd === "drift") {
        const kyr = Math.max(-100, Math.min(100, parseFloat(arg) || 0));
        if (this.bridge) this.bridge.setDrift(kyr);
        this._logTerm(`kinematics(U7): stellar epoch set to ${kyr >= 0 ? "+" : ""}${kyr} kyr.`);
        return;
      }
      if (cmd === "cinema") {
        if (this.bridge) this.bridge.toggleCinema();
        return;
      }
      if (cmd === "audio") {
        if (this.bridge) this.bridge.toggleAudio();
        return;
      }
      this._logTerm(`unknown command '${cmd}'. Type 'help'.`);
    }

    refreshTelemetry() {
      if (!this.open || !this.bridge) return;
      const s = this.bridge.getSnapshot();
      const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      setTxt("gemn-tel-scale", s.scaleLabel);
      setTxt("gemn-tel-coords", `l ${s.lDeg.toFixed(1)}° · b ${s.bDeg >= 0 ? "+" : ""}${s.bDeg.toFixed(1)}°`);
      setTxt("gemn-tel-speed", s.speedLabel);
      setTxt("gemn-tel-mode", `${s.pilotRank} · ${s.totalDistLabel}`);
    }

    _startTelemetryTick() {
      window.setInterval(() => {
        if (this.open && this.activeTab === "os") this.refreshTelemetry();
      }, 350);
    }
  }

  window.LivingCosmosGemN = {
    YOUTUBE_PRESETS,
    parseYouTubeId,
    buildNoCookieEmbedUrl,
    GemNShipComputer,
  };
})();
