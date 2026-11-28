// A tenant's board: the grid of widgets, each refreshing on its own schedule, plus edit mode
// (manager only) and the tenant's settings.

import { h, clear, icon, iconButton, api, ApiError, ago, intervalLabel, INTERVALS, toast, modal, field, select, button, scalarPaths, setForcedDir, forgetDashboard } from "./core.js";
import { CATALOG, starterLayout, newWidget, dataUrl } from "./widgets.js";

const SOURCE_LABEL = { organizer: "Organizer", meals: "Family meals" };

// --- shared fetch: one request per URL at a time, reused for a few seconds ---------------------

const shared = new Map();
function fetchShared(url, force) {
  const hit = shared.get(url);
  if (hit && (hit.pending || (!force && Date.now() - hit.at < 5000))) return hit.promise;
  const entry = { at: Date.now(), pending: true };
  entry.promise = api(url).then(
    (d) => {
      entry.pending = false;
      entry.at = Date.now();
      return d;
    },
    (e) => {
      shared.delete(url);
      throw e;
    }
  );
  shared.set(url, entry);
  return entry.promise;
}

// --- one widget on screen --------------------------------------------------------------------

class Runner {
  constructor(board, w) {
    this.board = board;
    this.w = w;
    this.def = CATALOG[w.type];
    this.timer = null;
    this.cleanup = null;
    this.paused = false;
    this.failures = 0;
    this.lastOk = 0;
    this.lastData = null;
    this.build();
  }

  title() {
    if (this.w.title) return this.w.title;
    if (!this.def) return "Unknown widget";
    if (this.def.custom) return (this.w.params && this.w.params.label) || this.def.title + " · " + this.w.endpoint;
    if (this.def.titleParam && this.w.params && this.w.params[this.def.titleParam]) return this.w.params[this.def.titleParam];
    return this.def.title;
  }

  build() {
    const w = this.w;
    this.body = h("div", { class: "card-body" + (w.align && w.align !== "auto" ? " align-" + w.align : "") });
    if (w.dir === "rtl" || w.dir === "ltr") this.body.setAttribute("dir", w.dir);
    this.updated = h("span", { class: "updated" });
    this.dot = h("span", { class: "dot", "aria-hidden": "true" });
    this.progress = h("div", { class: "card-progress" }, h("div"));
    this.pauseBtn = iconButton("pause", "Pause auto-refresh", () => this.togglePause());
    const tools = h("div", { class: "card-tools" });
    if (this.def && !this.def.local) {
      tools.appendChild(this.pauseBtn);
      tools.appendChild(iconButton("refresh", "Refresh now", () => this.refresh(true)));
    }
    if (this.board.editing) {
      tools.appendChild(iconButton("gear", "Widget settings", () => this.board.editWidget(w)));
      tools.appendChild(
        iconButton(w.fit === "fixed" ? "lock" : "unlock", w.fit === "fixed" ? "Locked to its size. Click to let it stretch down" : "Stretches to fit. Click to lock it to its size", () => {
          w.fit = w.fit === "fixed" ? "grow" : "fixed";
          this.board.changed();
        }, w.fit === "fixed" ? "active" : "")
      );
      tools.appendChild(iconButton("left", "Move earlier", () => this.board.move(w, -1)));
      tools.appendChild(iconButton("right", "Move later", () => this.board.move(w, 1)));
      tools.appendChild(iconButton("trash", "Remove", () => this.board.remove(w), "danger"));
    }
    const src = this.def ? (this.def.custom ? SOURCE_LABEL[w.source] : this.def.source ? SOURCE_LABEL[this.def.source] : null) : null;
    this.el = h(
      "article",
      {
        class: "card " + (w.fit === "fixed" ? "size-fixed" : "size-grow"),
        style: { gridColumn: "span " + Math.max(1, Math.min(4, w.w || 1)), gridRow: "span " + Math.max(1, Math.min(3, w.h || 1)), "--rows": String(Math.max(1, Math.min(3, w.h || 1))) },
        "data-size": (w.w || 1) + "x" + (w.h || 1),
        "data-wid": w.id,
      },
      h(
        "header",
        {
          class: "card-head",
          // In edit mode the header is the handle: press and drag to move the widget.
          onpointerdown: this.board.editing ? (e) => this.board.startDrag(this, e) : null,
        },
        this.board.editing ? h("span", { class: "drag-handle", title: "Drag to move", "aria-hidden": "true" }, icon("grip")) : null,
        h("h3", { class: "card-title", dir: "auto", text: this.title() }),
        src ? h("span", { class: "card-src", text: src }) : null,
        h("div", { class: "card-status" }, this.dot, this.updated),
        tools
      ),
      this.body,
      this.progress
    );
  }

  start() {
    if (!this.def) {
      this.body.appendChild(h("div", { class: "empty" }, "This widget type no longer exists. Remove it."));
      return;
    }
    if (this.def.local) {
      this.draw(null);
      return;
    }
    this.refresh(false);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.timer = null;
    if (this.cleanup) this.cleanup();
    this.cleanup = null;
  }

  interval() {
    return Number(this.w.refresh) || 0;
  }

  schedule(ms) {
    clearTimeout(this.timer);
    const bar = this.progress.firstChild;
    bar.style.animation = "none";
    if (this.paused || !ms) {
      this.el.classList.toggle("paused", this.paused);
      return;
    }
    // Restart the countdown line.
    void bar.offsetWidth;
    bar.style.animation = "countdown " + ms / 1000 + "s linear forwards";
    this.timer = setTimeout(() => this.refresh(false), ms);
  }

  togglePause() {
    this.paused = !this.paused;
    this.el.classList.toggle("paused", this.paused);
    this.pauseBtn.replaceChild(icon(this.paused ? "play" : "pause"), this.pauseBtn.firstChild);
    this.pauseBtn.title = this.paused ? "Resume auto-refresh" : "Pause auto-refresh";
    this.pauseBtn.setAttribute("aria-label", this.pauseBtn.title);
    if (this.paused) this.schedule(0);
    else this.refresh(false);
  }

  async refresh(force) {
    const url = dataUrl(this.w);
    if (!url || this.board.closed || this.stopped) return;
    if (document.hidden && !force) {
      this.board.whenVisible(this);
      return;
    }
    this.el.classList.add("loading");
    try {
      const extraUrls = this.def.extra ? this.def.extra(this.w) : [];
      const all = await Promise.all(
        [fetchShared(url, force)].concat(extraUrls.map((u) => fetchShared(u, force).catch((e) => ({ error: e.message }))))
      );
      // Shared answers are never changed in place; the extras ride on a copy.
      const data = extraUrls.length ? Object.assign({}, all[0], { extra: all.slice(1) }) : all[0];
      this.failures = 0;
      this.lastOk = Date.now();
      this.lastData = data;
      this.draw(data);
      this.setState("ok");
      this.schedule(this.interval() * 1000);
    } catch (e) {
      this.failures++;
      if (e instanceof ApiError && e.status === 401) return this.board.signedOut();
      this.showError(e);
      // Back off: interval (or 30s) doubled per failure, at most 10 minutes; respect retry-after.
      const base = Math.max(30, Math.min(this.interval() || 60, 120)) * 1000;
      let wait = Math.min(600000, base * Math.pow(2, this.failures - 1));
      if (e.retryAfter) wait = Math.max(wait, e.retryAfter * 1000);
      if (e.code === "not_connected") wait = 0;
      this.schedule(wait);
    } finally {
      this.el.classList.remove("loading");
    }
  }

  draw(data) {
    if (this.cleanup) this.cleanup();
    this.cleanup = null;
    const err = this.body.querySelector(".card-error");
    clear(this.body);
    setForcedDir(this.w.dir);
    try {
      const out = this.def.render(this.body, data, this.w, this.def);
      if (typeof out === "function") this.cleanup = out;
    } catch (e) {
      console.error(e);
      clear(this.body).appendChild(h("div", { class: "empty" }, "Couldn't draw this data."));
    }
    setForcedDir(null);
    if (err) err.remove();
    this.el.classList.remove("stale-data");
  }

  showError(e) {
    const old = this.body.querySelector(".card-error");
    if (old) old.remove();
    const msg = e && e.message ? e.message : "Failed to load.";
    const actions = [];
    if (e && (e.code === "not_connected" || e.code === "key_rejected" || e.code === "not_allowed")) actions.push(button("Open settings", () => this.board.openSettings(), "small"));
    else actions.push(button("Retry", () => this.refresh(true), "small"));
    const box = h("div", { class: "card-error", role: "alert" }, icon("alert"), h("span", { text: msg }), actions);
    if (this.lastData) {
      // Keep the last good picture, dimmed, with the problem underneath.
      this.el.classList.add("stale-data");
      this.body.appendChild(box);
    } else {
      clear(this.body).appendChild(box);
    }
    this.setState(e && e.code === "not_connected" ? "off" : "error");
  }

  setState(state) {
    this.state = state;
    this.tick();
  }

  /** Called every few seconds: "updated 3m ago", amber when stale. */
  tick() {
    if (!this.def || this.def.local) return;
    const stale = this.lastOk && this.interval() && Date.now() - this.lastOk > Math.max(3 * this.interval() * 1000, 120000);
    const state = this.state === "ok" && stale ? "stale" : this.state || "loading";
    this.dot.className = "dot " + state;
    this.updated.textContent = this.paused ? "Paused" : this.lastOk ? ago(this.lastOk) : state === "error" ? "Failed" : state === "off" ? "Not connected" : "Loading…";
    this.el.title = this.lastOk ? "Updated " + new Date(this.lastOk).toLocaleTimeString() + " · refreshes every " + intervalLabel(this.interval()) : "";
  }
}

// --- the board ----------------------------------------------------------------------------------

export class Board {
  constructor(root, ctx) {
    this.root = root;
    this.ctx = ctx; // { config, session, onSignedOut }
    this.tenant = ctx.session.tenant;
    this.manager = ctx.session.manager;
    this.boards = ctx.session.boards || [];
    this.editing = false;
    this.runners = [];
    this.hiddenQueue = new Set();
    this.saveTimer = null;
  }

  async open() {
    const want = new URLSearchParams(location.search).get("board") || localStorage.getItem("hd.board." + this.tenant.id);
    const id = this.boards.some((b) => b.id === want) ? want : this.boards.length ? this.boards[0].id : null;
    if (id) {
      const res = await api("/api/boards/" + id);
      this.board = res.board;
    } else {
      this.board = { id: "main", name: "Main", layout: starterLayout(this.tenant.sources), unsaved: true };
    }
    this.installGlobal();
    this.render();
  }

  installGlobal() {
    if (this.installed) return;
    this.installed = true;
    this.ticker = setInterval(() => this.runners.forEach((r) => r.tick()), 5000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        this.hiddenQueue.forEach((r) => r.refresh(false));
        this.hiddenQueue.clear();
        this.requestWakeLock();
      }
    });
    window.addEventListener("online", () => {
      document.body.classList.remove("offline");
      this.refreshAll();
    });
    window.addEventListener("offline", () => document.body.classList.add("offline"));
    // Hide the pointer and quiet the toolbar when nobody is touching the screen.
    let idleTimer = null;
    const wake = () => {
      document.body.classList.remove("idle");
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (!this.editing && !document.querySelector(".overlay")) document.body.classList.add("idle");
      }, 8000);
    };
    ["mousemove", "pointerdown", "keydown", "touchstart"].forEach((ev) => document.addEventListener(ev, wake, { passive: true }));
    wake();
    document.addEventListener("keydown", (e) => {
      if (this.closed) return;
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (document.querySelector(".overlay")) return;
      if (e.key === "r" || e.key === "R") this.refreshAll();
      if (e.key === "f" || e.key === "F") this.fullscreen();
    });
    // Keep the session fresh and notice a changed PIN.
    this.heartbeat = setInterval(() => {
      if (this.closed) return;
      api("/api/session").catch((e) => {
        if (e.status === 401) this.signedOut();
      });
    }, 10 * 60000);
    // A screen that runs for weeks reloads once a night to stay fresh.
    this.nightly = setInterval(() => {
      const d = new Date();
      if (d.getHours() === 4 && d.getMinutes() < 10 && !this.editing && performance.now() > 3600000) location.reload();
    }, 5 * 60000);
    this.requestWakeLock();
  }

  async requestWakeLock() {
    try {
      if ("wakeLock" in navigator && !document.hidden) this.wakeLock = await navigator.wakeLock.request("screen");
    } catch (e) {}
  }

  whenVisible(runner) {
    this.hiddenQueue.add(runner);
  }

  signedOut() {
    if (this.closed) return;
    this.close();
    this.ctx.onSignedOut();
  }

  close() {
    this.closed = true;
    this.runners.forEach((r) => r.stop());
    clearInterval(this.ticker);
    clearInterval(this.heartbeat);
    clearInterval(this.nightly);
  }

  layout() {
    return this.board.layout;
  }

  applyTheme() {
    const t = this.layout().theme || "dark";
    document.documentElement.setAttribute("data-theme", t === "auto" ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : t);
    document.title = this.board.name + " · " + this.tenant.name;
  }

  render() {
    this.runners.forEach((r) => r.stop());
    this.runners = [];
    this.applyTheme();
    document.body.classList.toggle("editing", this.editing);
    clear(this.root);

    const boardPicker =
      this.boards.length > 1
        ? select(this.boards.map((b) => ({ value: b.id, label: b.name })), this.board.id, { class: "board-picker", "aria-label": "Board", onchange: (e) => this.switchBoard(e.target.value) })
        : h("span", { class: "board-name", dir: "auto", text: this.board.name });

    const right = h("div", { class: "bar-right" });
    const clock = h("span", { class: "bar-clock" });
    const tickClock = () => (clock.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
    tickClock();
    this.runners.push({ stop: () => clearInterval(t), tick() {} });
    const t = setInterval(tickClock, 15000);
    right.appendChild(h("span", { class: "offline-flag" }, icon("alert"), "Offline"));
    right.appendChild(clock);
    if (this.editing) {
      right.appendChild(button("Add widget", () => this.addWidget(), "primary", "plus"));
      right.appendChild(button("Board", () => this.boardSettings(), "", "board"));
      right.appendChild(button("Settings", () => this.openSettings(), "", "gear"));
      right.appendChild(button("Done", () => this.setEditing(false), "", "check"));
    } else {
      right.appendChild(iconButton("refresh", "Refresh everything (R)", () => this.refreshAll()));
      right.appendChild(iconButton("expand", "Full screen (F)", () => this.fullscreen()));
      right.appendChild(iconButton("edit", "Edit this board", () => this.setEditing(true)));
    }

    const bar = h("header", { class: "topbar" }, h("div", { class: "bar-left" }, boardPicker, h("span", { class: "tenant-name", dir: "auto", text: this.tenant.name }), h("a", { class: "tenant-code", href: "/open", title: "Switch dashboard", text: "/t/" + this.tenant.id })), right);

    const cols = Math.max(1, Math.min(6, Number(this.layout().columns) || 4));
    this.grid = h("main", { class: "grid", style: { "--cols": String(cols) } });
    this.root.appendChild(bar);
    if (this.editing && this.board.unsaved) this.root.appendChild(h("div", { class: "notice" }, "This is a starter board. Change anything and it is saved as “" + this.board.name + "”."));
    this.root.appendChild(this.grid);

    const widgets = this.layout().widgets || [];
    if (!widgets.length) {
      this.grid.appendChild(h("div", { class: "empty big" }, "This board is empty. ", this.editing ? button("Add a widget", () => this.addWidget(), "primary", "plus") : button("Edit to add widgets", () => this.setEditing(true), "primary", "edit")));
    }
    widgets.forEach((w) => {
      const r = new Runner(this, w);
      this.runners.push(r);
      this.grid.appendChild(r.el);
    });
    // Stagger first loads a little so a big board doesn't fire everything at once.
    this.runners.forEach((r, i) => {
      if (r.start) setTimeout(() => !this.closed && r.start(), i * 120);
    });
  }

  refreshAll() {
    this.runners.forEach((r) => r.refresh && r.refresh(true));
    toast("Refreshing everything");
  }

  fullscreen() {
    const el = document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  }

  async switchBoard(id) {
    localStorage.setItem("hd.board." + this.tenant.id, id);
    const res = await api("/api/boards/" + id);
    this.board = res.board;
    this.render();
  }

  // --- editing --------------------------------------------------------------------------------

  async unlock() {
    if (this.manager) return true;
    return new Promise((resolve) => {
      let done = false;
      const input = h("input", { type: "password", autocomplete: "current-password", placeholder: "Manager code" });
      const msg = h("div", { class: "form-error", role: "alert" });
      const m = modal("Unlock editing", {
        onclose: () => {
          if (!done) resolve(false);
        },
      });
      const go = async () => {
        try {
          await api("/api/manager/login", { method: "POST", body: { code: input.value } });
          this.manager = true;
          done = true;
          m.close();
          resolve(true);
        } catch (e) {
          msg.textContent = e.message;
          input.select();
        }
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") go();
      });
      m.body.appendChild(h("p", { class: "muted", text: "Editing boards and settings needs this dashboard's manager code (not the PIN)." }));
      m.body.appendChild(field("Manager code", input));
      m.body.appendChild(msg);
      m.foot.appendChild(button("Cancel", () => m.close()));
      m.foot.appendChild(button("Unlock", go, "primary", "unlock"));
    });
  }

  async setEditing(on) {
    if (on && !(await this.unlock())) return;
    this.editing = on;
    this.render();
  }

  changed() {
    this.board.unsaved = false;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 500);
    this.render();
  }

  async save() {
    try {
      const res = await api("/api/boards/" + this.board.id, { method: "PUT", body: { name: this.board.name, layout: this.board.layout } });
      if (!this.boards.some((b) => b.id === this.board.id)) this.boards.push({ id: this.board.id, name: this.board.name });
      this.boards = this.boards.map((b) => (b.id === this.board.id ? { id: b.id, name: res.board.name } : b));
    } catch (e) {
      if (e.status === 403) {
        this.manager = false;
        toast("Editing timed out. Unlock again to save.", "warn");
        this.editing = false;
        this.render();
      } else toast("Couldn't save: " + e.message, "warn");
    }
  }

  /** Drag a widget by its header (mouse, touch or pen) and drop it before or after another. */
  startDrag(runner, e) {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest("button, select, input, a")) return;
    e.preventDefault();
    const card = runner.el;
    const startX = e.clientX;
    const startY = e.clientY;
    const startScroll = window.scrollY;
    let target = null;
    let after = false;
    let moved = false;
    const marks = () => this.grid.querySelectorAll(".drop-before, .drop-after").forEach((c) => c.classList.remove("drop-before", "drop-after"));
    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 6) return;
      if (!moved) {
        moved = true;
        card.classList.add("dragging");
        document.body.classList.add("drag-active");
      }
      // Scroll when the pointer nears the top or bottom edge.
      if (ev.clientY < 70) window.scrollBy(0, -18);
      else if (ev.clientY > window.innerHeight - 70) window.scrollBy(0, 18);
      card.style.transform = "translate(" + dx + "px, " + (dy + window.scrollY - startScroll) + "px)";
      marks();
      const under = document.elementFromPoint(ev.clientX, ev.clientY);
      const t = under && under.closest ? under.closest(".card") : null;
      if (t && t !== card && this.grid.contains(t)) {
        const r = t.getBoundingClientRect();
        // The board fills row by row, left to right: the right half of a widget means "after it".
        after = ev.clientX > r.left + r.width / 2;
        t.classList.add(after ? "drop-after" : "drop-before");
        target = t;
      } else target = null;
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      card.style.transform = "";
      card.classList.remove("dragging");
      document.body.classList.remove("drag-active");
      marks();
      if (!moved || !target) return;
      const list = this.layout().widgets;
      const tw = list.filter((x) => x.id === target.getAttribute("data-wid"))[0];
      if (!tw || tw === runner.w) return;
      list.splice(list.indexOf(runner.w), 1);
      list.splice(list.indexOf(tw) + (after ? 1 : 0), 0, runner.w);
      this.changed();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  move(w, delta) {
    const list = this.layout().widgets;
    const i = list.indexOf(w);
    const j = i + delta;
    if (j < 0 || j >= list.length) return;
    list.splice(i, 1);
    list.splice(j, 0, w);
    this.changed();
  }

  remove(w) {
    const list = this.layout().widgets;
    list.splice(list.indexOf(w), 1);
    this.changed();
  }

  addWidget() {
    const m = modal("Add a widget", { wide: true });
    const groups = {};
    Object.keys(CATALOG).forEach((type) => {
      const d = CATALOG[type];
      (groups[d.group] = groups[d.group] || []).push(type);
    });
    Object.keys(groups).forEach((g) => {
      const src = g === "Organizer" ? "organizer" : g === "Family meals" ? "meals" : null;
      const off = src && !this.tenant.sources[src].connected;
      m.body.appendChild(h("h3", { class: "catalog-group" }, g, off ? h("span", { class: "badge tone-warning" }, "not connected") : null));
      m.body.appendChild(
        h(
          "div",
          { class: "catalog" },
          groups[g].map((type) => {
            const d = CATALOG[type];
            return h(
              "button",
              {
                type: "button",
                class: "catalog-item",
                onclick: () => {
                  const w = newWidget(type);
                  this.layout().widgets.push(w);
                  m.close();
                  this.changed();
                  if (d.custom || d.configure) this.editWidget(w);
                },
              },
              h("strong", { text: d.title }),
              h("span", { text: d.description }),
              h("small", { text: d.size[0] + "×" + d.size[1] + (d.refresh ? " · every " + intervalLabel(d.refresh) : "") })
            );
          })
        )
      );
    });
  }

  editWidget(w) {
    const def = CATALOG[w.type];
    const m = modal("Widget · " + def.title, { wide: true });
    const draft = JSON.parse(JSON.stringify(w));
    const title = h("input", { type: "text", value: draft.title || "", placeholder: def.title, maxlength: "60" });
    const refresh = select(INTERVALS.map((s) => ({ value: s, label: intervalLabel(s) })), draft.refresh || 0);
    const width = select([1, 2, 3, 4].map((n) => ({ value: n, label: n + (n === 1 ? " column" : " columns") })), draft.w);
    const height = select([1, 2, 3].map((n) => ({ value: n, label: n + (n === 1 ? " row" : " rows") })), draft.h);
    m.body.appendChild(h("div", { class: "form-grid" }, field("Title", title, "Leave empty for the default."), def.local ? null : field("Refresh every", refresh), field("Columns", width), field("Rows", height)));
    const dirSel = select(
      [{ value: "auto", label: "Automatic: Arabic right-to-left, English left-to-right" }, { value: "rtl", label: "Right to left" }, { value: "ltr", label: "Left to right" }],
      draft.dir || "auto"
    );
    const alignSel = select(
      [{ value: "auto", label: "Follow the text direction" }, { value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }],
      draft.align || "auto"
    );
    const fitSel = select(
      [{ value: "grow", label: "Stretch down to fit its content" }, { value: "fixed", label: "Locked to its rows and columns (content scrolls inside)" }],
      draft.fit || "grow"
    );
    m.body.appendChild(h("h3", { class: "section-title", text: "Layout" }));
    m.body.appendChild(
      h("div", { class: "form-grid" }, field("Height behaviour", fitSel), field("Text direction", dirSel, "Automatic decides line by line from the text itself."), field("Alignment", alignSel))
    );

    const controls = {};
    let customBox = null;
    if (def.custom) {
      const sources = this.ctx.config.sources;
      const srcSel = select(Object.keys(sources).map((k) => ({ value: k, label: sources[k].label })), draft.source);
      const epSel = select([], "");
      const fillEndpoints = () => {
        clear(epSel);
        sources[srcSel.value].endpoints.forEach((ep) => {
          const o = h("option", { value: ep }, ep);
          if (ep === draft.endpoint) o.selected = true;
          epSel.appendChild(o);
        });
      };
      fillEndpoints();
      srcSel.addEventListener("change", fillEndpoints);
      const pathInput = h("input", { type: "text", value: draft.path || "", placeholder: "e.g. data.money_out", list: "path-options" });
      const options = h("datalist", { id: "path-options" });
      const sample = h("div", { class: "path-list" });
      const load = async () => {
        clear(sample).appendChild(h("span", { class: "muted", text: "Loading…" }));
        try {
          const data = await api("/api/data/" + srcSel.value + "/" + epSel.value);
          const paths = scalarPaths(data, "", []);
          clear(options);
          clear(sample);
          paths.forEach((p) => options.appendChild(h("option", { value: p.path })));
          sample.appendChild(
            h(
              "div",
              { class: "path-pick" },
              paths.slice(0, 120).map((p) =>
                h("button", { type: "button", class: "path-item", onclick: () => (pathInput.value = p.path) }, h("code", { text: p.path }), h("span", { dir: "auto", text: String(p.sample).slice(0, 40) }))
              )
            )
          );
        } catch (e) {
          clear(sample).appendChild(h("span", { class: "form-error", text: e.message }));
        }
      };
      customBox = { srcSel, epSel, pathInput };
      m.body.appendChild(h("h3", { class: "section-title", text: "Data" }));
      m.body.appendChild(
        h(
          "div",
          { class: "form-grid" },
          field("Source", srcSel),
          field("Endpoint", epSel),
          field(w.type === "custom.value" ? "Field" : "Part (optional)", h("div", { class: "inline" }, pathInput, button("Load fields", load, "small")), "Load a live sample, then click the field you want."),
          options
        )
      );
      m.body.appendChild(sample);
    }

    if ((def.params || []).length) {
      m.body.appendChild(h("h3", { class: "section-title", text: "Options" }));
      const grid = h("div", { class: "form-grid" });
      def.params.forEach((p) => {
        const v = draft.params && draft.params[p.name] !== undefined ? draft.params[p.name] : p.default;
        let c;
        if (p.type === "hidden") return;
        if (p.type === "city") {
          const picker = this.cityPicker(draft.params || {});
          controls[p.name] = { p, city: picker };
          grid.appendChild(field(p.label, picker.el, "Search, then choose the right one from the list."));
          return;
        }
        if (p.type === "picklist") {
          const pl = this.pickList(p, Array.isArray(v) ? v : []);
          controls[p.name] = { p, list: pl };
          grid.appendChild(h("div", { class: "field wide" }, h("span", { class: "field-label", text: p.label }), pl.el, p.hint ? h("span", { class: "field-hint", text: p.hint }) : null));
          return;
        }
        if (p.type === "remote") {
          c = this.remoteSelect(p, v);
          controls[p.name] = { p, c: c.select, names: c.names, meta: c.meta };
          grid.appendChild(field(p.label, c.el));
          return;
        }
        if (p.type === "select") c = select(p.options, v);
        else if (p.type === "number") c = h("input", { type: "number", min: p.min, max: p.max, value: v });
        else c = h("input", { type: "text", value: v || "" });
        controls[p.name] = { p, c };
        grid.appendChild(field(p.label, c, p.hint));
      });
      m.body.appendChild(grid);
    }

    let fieldBoxes = null;
    if (def.fields) {
      m.body.appendChild(h("h3", { class: "section-title", text: "Show these" }));
      fieldBoxes = def.fields.map((f) => {
        const cb = h("input", { type: "checkbox", value: f.key });
        cb.checked = (draft.fields || []).indexOf(f.key) >= 0;
        return cb;
      });
      m.body.appendChild(h("div", { class: "checks" }, def.fields.map((f, i) => h("label", { class: "check" }, fieldBoxes[i], f.label))));
    }

    m.foot.appendChild(button("Cancel", () => m.close()));
    m.foot.appendChild(
      button(
        "Save",
        () => {
          w.title = title.value.trim();
          w.refresh = Number(refresh.value) || 0;
          w.w = Number(width.value);
          w.h = Number(height.value);
          w.dir = dirSel.value;
          w.fit = fitSel.value;
          w.align = alignSel.value;
          w.params = w.params || {};
          Object.keys(controls).forEach((k) => {
            const x = controls[k];
            if (x.list) {
              w.params[k] = x.list.value();
              return;
            }
            if (x.city) {
              const place = x.city.value();
              if (place) Object.assign(w.params, place);
              return;
            }
            let v = x.c.value;
            if (x.p.type === "number") {
              v = Math.max(x.p.min || 1, Math.min(x.p.max || 999, parseInt(v, 10) || x.p.default));
            }
            w.params[k] = v;
            // A drop-down filled from live data also names the card (e.g. the account's name).
            if (x.p.type === "remote" && def.titleParam) w.params[def.titleParam] = x.names[v] || w.params[def.titleParam] || "";
            if (x.p.type === "remote" && x.meta && x.meta[v]) Object.assign(w.params, x.meta[v]);
          });
          if (fieldBoxes) w.fields = fieldBoxes.filter((b) => b.checked).map((b) => b.value);
          if (customBox) {
            w.source = customBox.srcSel.value;
            w.endpoint = customBox.epSel.value;
            w.path = customBox.pathInput.value.trim();
          }
          m.close();
          this.changed();
        },
        "primary"
      )
    );
  }

  /** Choose several items from live data and put them in order (ticked ones first, with arrows). */
  pickList(p, value) {
    let chosen = value.map(String);
    let options = [];
    const box = h("div", { class: "picklist" }, h("span", { class: "muted", text: "Loading…" }));
    const draw = () => {
      clear(box);
      if (!options.length) return box.appendChild(h("span", { class: "muted", text: "Nothing to choose from." }));
      const byId = {};
      options.forEach((o) => (byId[o.value] = o));
      chosen = chosen.filter((id) => byId[id]);
      const item = (o, on, i) =>
        h(
          "div",
          { class: "pick-item" + (on ? " on" : "") },
          h("label", { class: "check" }, (() => {
            const cb = h("input", { type: "checkbox" });
            cb.checked = on;
            cb.addEventListener("change", () => {
              if (cb.checked) chosen.push(o.value);
              else chosen = chosen.filter((id) => id !== o.value);
              draw();
            });
            return cb;
          })(), h("span", { dir: "auto", text: o.label }), on && o.group ? h("small", { class: "muted", text: " · " + o.group }) : null),
          on ? iconButton("up", "Move up", () => { if (i > 0) { chosen.splice(i - 1, 0, chosen.splice(i, 1)[0]); draw(); } }) : null,
          on ? iconButton("down", "Move down", () => { if (i < chosen.length - 1) { chosen.splice(i + 1, 0, chosen.splice(i, 1)[0]); draw(); } }) : null
        );
      if (chosen.length) {
        box.appendChild(h("div", { class: "pick-head", text: "Shown, in this order" }));
        chosen.forEach((id, i) => box.appendChild(item(byId[id], true, i)));
      } else box.appendChild(h("div", { class: "pick-head", text: "None ticked: every matching account is shown" }));
      let group = null;
      options.filter((o) => chosen.indexOf(o.value) < 0).forEach((o) => {
        if (o.group !== group) {
          group = o.group;
          box.appendChild(h("div", { class: "pick-head", text: group || "Others" }));
        }
        box.appendChild(item(o, false));
      });
    };
    api(p.endpoint).then(
      (res) => {
        options = p.options(res);
        draw();
      },
      (e) => {
        clear(box).appendChild(h("span", { class: "form-error", text: e.message }));
      }
    );
    return { el: box, value: () => chosen.slice() };
  }

  /** City search for the weather widget: type a name, pick from the matches. */
  cityPicker(params) {
    const input = h("input", { type: "text", value: params.cityName || "", placeholder: "City, e.g. Riyadh", autocomplete: "off" });
    const list = h("select", { "aria-label": "Matching places" });
    const status = h("span", { class: "muted" });
    let results = [];
    let timer = null;
    const label = (r) => [r.name, r.admin1, r.country].filter(Boolean).join(", ");
    const search = async () => {
      const q = input.value.trim();
      if (q.length < 2) return;
      status.textContent = "Searching…";
      try {
        const res = await api("/api/data/weather/search?name=" + encodeURIComponent(q));
        results = res.data || [];
        clear(list);
        results.forEach((r, i) => list.appendChild(h("option", { value: String(i) }, label(r) + "  (" + r.latitude.toFixed(2) + ", " + r.longitude.toFixed(2) + ")")));
        status.textContent = results.length ? results.length + " match" + (results.length === 1 ? "" : "es") + ". The first is chosen; change it if needed." : "No place found by that name.";
      } catch (e) {
        status.textContent = e.message;
      }
    };
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(search, 450);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        clearTimeout(timer);
        search();
      }
    });
    if (params.cityName) status.textContent = "Now: " + params.cityName + ". Search to change it.";
    return {
      el: h("div", null, h("div", { class: "select-row" }, input, button("Search", search, "small")), list, status),
      /** The chosen place as widget params, or null to keep the current one. */
      value() {
        const r = results[Number(list.value)];
        if (!r) return null;
        return { latitude: String(r.latitude), longitude: String(r.longitude), cityName: r.name + (r.country_code ? ", " + r.country_code : "") };
      },
    };
  }

  /** A drop-down whose options come from live data (e.g. the Organizer's accounts). */
  remoteSelect(p, value) {
    const sel = h("select", { "aria-label": p.label });
    const names = {};
    const meta = {};
    const status = h("span", { class: "muted" });
    const fill = async () => {
      clear(sel).appendChild(h("option", { value: value || "" }, "Loading…"));
      status.textContent = "";
      try {
        const opts = p.options(await api(p.endpoint));
        clear(sel);
        sel.appendChild(h("option", { value: "" }, opts.length ? "Choose…" : "Nothing to choose from"));
        const groups = {};
        opts.forEach((o) => {
          names[o.value] = o.name || o.label;
          if (o.extra) meta[o.value] = o.extra;
          const opt = h("option", { value: String(o.value) }, o.label);
          if (String(o.value) === String(value)) opt.selected = true;
          if (o.group) {
            if (!groups[o.group]) {
              groups[o.group] = h("optgroup", { label: o.group });
              sel.appendChild(groups[o.group]);
            }
            groups[o.group].appendChild(opt);
          } else sel.appendChild(opt);
        });
        if (value && !opts.some((o) => String(o.value) === String(value))) status.textContent = "The saved choice is no longer in the list.";
      } catch (e) {
        clear(sel).appendChild(h("option", { value: value || "" }, value ? "(saved choice)" : "Couldn't load the list"));
        status.textContent = e.message;
      }
    };
    fill();
    return { el: h("div", null, h("div", { class: "select-row" }, sel, iconButton("refresh", "Reload the list", fill)), status), select: sel, names, meta };
  }

  boardSettings() {
    const m = modal("Board");
    const L = this.layout();
    const name = h("input", { type: "text", value: this.board.name, maxlength: "40" });
    const cols = select([2, 3, 4, 5, 6].map((n) => ({ value: n, label: n + " columns" })), L.columns || 4);
    const theme = select([{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }, { value: "auto", label: "Follow the device" }], L.theme || "dark");
    m.body.appendChild(h("div", { class: "form-grid" }, field("Board name", name), field("Columns on a wide screen", cols, "Smaller screens use fewer automatically."), field("Theme", theme)));
    const others = h("div", { class: "board-list" });
    m.body.appendChild(h("h3", { class: "section-title", text: "Boards" }));
    m.body.appendChild(h("p", { class: "muted", text: "Make one board per screen (kitchen TV, hall tablet…). Each screen remembers the board it shows; you can also open one with ?board=<id>." }));
    const drawList = () => {
      clear(others);
      this.boards.concat(this.boards.some((b) => b.id === this.board.id) ? [] : [{ id: this.board.id, name: this.board.name + " (not saved yet)" }]).forEach((b) => {
        others.appendChild(
          h(
            "div",
            { class: "board-item" + (b.id === this.board.id ? " current" : "") },
            h("span", { dir: "auto", text: b.name }),
            h("code", { text: "?board=" + b.id }),
            b.id !== this.board.id ? button("Show here", () => { m.close(); this.switchBoard(b.id); }, "small") : h("span", { class: "muted", text: "showing" }),
            b.id !== this.board.id ? iconButton("trash", "Delete board", async () => {
              if (!confirm("Delete the board “" + b.name + "”?")) return;
              await api("/api/boards/" + b.id, { method: "DELETE" });
              this.boards = this.boards.filter((x) => x.id !== b.id);
              drawList();
            }, "danger") : null
          )
        );
      });
    };
    drawList();
    m.body.appendChild(others);
    m.body.appendChild(
      button("New board", async () => {
        const n = prompt("Name of the new board", "Kitchen");
        if (!n) return;
        const id = (n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "board").slice(0, 24) + "-" + Math.random().toString(36).slice(2, 5);
        await api("/api/boards/" + id, { method: "PUT", body: { name: n, layout: { columns: L.columns || 4, theme: L.theme || "dark", widgets: [newWidget("clock")] } } });
        this.boards.push({ id, name: n });
        m.close();
        this.switchBoard(id);
      }, "small", "plus")
    );
    m.foot.appendChild(button("Cancel", () => m.close()));
    m.foot.appendChild(
      button("Save", () => {
        this.board.name = name.value.trim() || this.board.name;
        L.columns = Number(cols.value);
        L.theme = theme.value;
        m.close();
        this.changed();
      }, "primary")
    );
  }

  async openSettings() {
    if (!(await this.unlock())) return;
    const m = modal("Settings · " + this.tenant.name, { wide: true });
    const draw = () => {
      clear(m.body);
      clear(m.foot);
      const name = h("input", { type: "text", value: this.tenant.name, maxlength: "60" });
      m.body.appendChild(h("h3", { class: "section-title", text: "Dashboard" }));
      m.body.appendChild(h("div", { class: "inline" }, field("Name", name), button("Save name", async () => {
        try {
          const r = await api("/api/settings", { method: "PUT", body: { name: name.value } });
          this.tenant = r.tenant;
          toast("Saved");
          this.render();
        } catch (e) { toast(e.message, "warn"); }
      }, "small")));

      m.body.appendChild(h("h3", { class: "section-title", text: "Connections" }));
      m.body.appendChild(h("p", { class: "muted", text: "Keys are stored encrypted on the server and only ever sent to their own API. They are never shown again after saving." }));
      Object.keys(this.tenant.sources).forEach((k) => {
        const s = this.tenant.sources[k];
        const input = h("input", { type: "password", autocomplete: "off", placeholder: s.connected ? "Paste a new key to replace " + s.hint : "Paste the " + s.label + " API key (" + this.ctx.config.sources[k].keyHint + ")" });
        const status = h("span", { class: "muted" });
        m.body.appendChild(
          h(
            "div",
            { class: "source-row" },
            h("div", { class: "source-name" }, h("strong", { text: s.label }), s.connected ? h("span", { class: "badge tone-good" }, icon("check"), "connected " + s.hint) : h("span", { class: "badge tone-neutral" }, "not connected")),
            h("div", { class: "inline" },
              input,
              button("Save", async () => {
                if (!input.value.trim()) return;
                try {
                  const body = { keys: {} };
                  body.keys[k] = input.value.trim();
                  const r = await api("/api/settings", { method: "PUT", body });
                  this.tenant = r.tenant;
                  toast(s.label + " key saved");
                  draw();
                } catch (e) { status.textContent = e.message; }
              }, "small primary"),
              s.connected ? button("Test", async () => {
                status.textContent = "Testing…";
                const r = await api("/api/settings/test", { method: "POST", body: { source: k } });
                status.textContent = r.message;
              }, "small") : null,
              s.connected ? button("Remove", async () => {
                if (!confirm("Disconnect " + s.label + "?")) return;
                const body = { keys: {} };
                body.keys[k] = null;
                const r = await api("/api/settings", { method: "PUT", body });
                this.tenant = r.tenant;
                draw();
              }, "small danger") : null
            ),
            status
          )
        );
      });

      const otp = h("input", { type: "checkbox" });
      otp.checked = Boolean(this.tenant.showPasscodes);
      otp.addEventListener("change", async () => {
        if (otp.checked && !confirm("Show one-time passcodes (codes and message text) on every screen of this dashboard? Anyone who can see the screen can read them.")) {
          otp.checked = false;
          return;
        }
        try {
          const r = await api("/api/settings", { method: "PUT", body: { showPasscodes: otp.checked } });
          this.tenant = r.tenant;
          toast(otp.checked ? "Passcodes are now shown on screens" : "Passcodes are hidden again");
          this.refreshAll();
        } catch (e) {
          toast(e.message, "warn");
          otp.checked = !otp.checked;
        }
      });
      m.body.appendChild(h("h3", { class: "section-title", text: "Privacy" }));
      m.body.appendChild(h("label", { class: "check" }, otp, "Show one-time passcodes on screens"));
      m.body.appendChild(
        h("p", { class: "muted", text: "Off by default: screens show that a passcode arrived, not the code. When on, the Live feed and Messages widgets show passcode messages in full. The Organizer only sends the code if its API key was created with “include passcodes”." })
      );

      const pin1 = h("input", { type: "password", inputmode: "numeric", pattern: "\\d*", maxlength: "8", placeholder: "4–8 digits" });
      const pin2 = h("input", { type: "password", inputmode: "numeric", pattern: "\\d*", maxlength: "8", placeholder: "Again" });
      m.body.appendChild(h("h3", { class: "section-title", text: "Screen PIN" }));
      m.body.appendChild(h("p", { class: "muted", text: "Changing the PIN signs out every other screen; each needs the new PIN once." }));
      m.body.appendChild(h("div", { class: "inline" }, pin1, pin2, button("Change PIN", async () => {
        if (pin1.value !== pin2.value) return toast("The two PINs differ.", "warn");
        try {
          await api("/api/settings", { method: "PUT", body: { pin: pin1.value } });
          toast("PIN changed. Other screens are signed out.");
          pin1.value = pin2.value = "";
        } catch (e) { toast(e.message, "warn"); }
      }, "small")));

      const mc = h("input", { type: "password", autocomplete: "new-password", placeholder: "At least 8 characters" });
      m.body.appendChild(h("h3", { class: "section-title", text: "Manager code" }));
      m.body.appendChild(h("div", { class: "inline" }, mc, button("Change manager code", async () => {
        try {
          await api("/api/settings", { method: "PUT", body: { managerCode: mc.value } });
          toast("Manager code changed.");
          mc.value = "";
        } catch (e) { toast(e.message, "warn"); }
      }, "small")));

      m.foot.appendChild(button("Sign this screen out", async () => {
        await api("/api/logout", { method: "POST" });
        forgetDashboard(this.tenant.id);
        m.close();
        this.signedOut();
      }, "danger", "logout"));
      m.foot.appendChild(button("Lock editing", async () => {
        await api("/api/manager/logout", { method: "POST" });
        this.manager = false;
        this.editing = false;
        m.close();
        this.render();
      }, "", "lock"));
      m.foot.appendChild(button("Close", () => m.close(), "primary"));
    };
    draw();
  }
}
