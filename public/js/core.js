// Shared helpers: DOM building (text only, never innerHTML for data), API calls, formatting,
// modals and toasts. Written without optional chaining / nullish coalescing so older smart-TV
// browsers (Chromium 69+) can run it.

export function h(tag, attrs) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      const v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "style" && typeof v === "object") {
        for (const p of Object.keys(v)) {
          if (p.slice(0, 2) === "--") el.style.setProperty(p, v[p]);
          else el.style[p] = v[p];
        }
      }
      else if (k.slice(0, 2) === "on" && typeof v === "function") el.addEventListener(k.slice(2), v);
      else if (k === "dataset") Object.assign(el.dataset, v);
      else el.setAttribute(k, v === true ? "" : v);
    }
  }
  for (let i = 2; i < arguments.length; i++) append(el, arguments[i]);
  return el;
}

function append(el, child) {
  if (child === null || child === undefined || child === false) return;
  if (Array.isArray(child)) child.forEach((c) => append(el, c));
  else if (child instanceof Node) el.appendChild(child);
  else el.appendChild(document.createTextNode(String(child)));
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export const $ = (sel, root) => (root || document).querySelector(sel);

// --- icons (inline SVG, stroke = currentColor) --------------------------------------------

const ICONS = {
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  pause: "M9 5v14M15 5v14",
  play: "M7 5l12 7-12 7z",
  edit: "M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  left: "M15 6l-6 6 6 6",
  right: "M9 6l6 6-6 6",
  up: "M6 15l6-6 6 6",
  down: "M6 9l6 6 6-6",
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
  unlock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.5-2",
  logout: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
  alert: "M12 4l9 16H3zM12 10v4M12 17v.5",
  check: "M5 12l5 5 9-10",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  board: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13",
  copy: "M8 8h11v11H8zM5 16V5h11",
  arrowIn: "M12 19V5M6 13l6 6 6-6",
  arrowOut: "M12 5v14M6 11l6-6 6 6",
  // weather
  sun: "M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4",
  moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
  partly: "M8 2v1.5M2.5 8H1M4.1 4.1l1 1M11.9 4.1l-1 1M4.8 11.2A3.5 3.5 0 1 1 11.2 6.5M18 21H9.5a4.5 4.5 0 1 1 1-8.9A5.5 5.5 0 0 1 21 14.5 3.5 3.5 0 0 1 18 21z",
  cloud: "M17.5 19H8a5 5 0 1 1 1.1-9.9A6 6 0 0 1 20.5 11 4 4 0 0 1 17.5 19z",
  rain: "M17.5 15H8a5 5 0 1 1 1.1-9.9A6 6 0 0 1 20.5 7 4 4 0 0 1 17.5 15zM8 18l-1 3M12 18l-1 3M16 18l-1 3",
  snow: "M17.5 15H8a5 5 0 1 1 1.1-9.9A6 6 0 0 1 20.5 7 4 4 0 0 1 17.5 15zM8 19h.01M12 19h.01M16 19h.01M10 22h.01M14 22h.01",
  storm: "M17.5 15H8a5 5 0 1 1 1.1-9.9A6 6 0 0 1 20.5 7 4 4 0 0 1 17.5 15zM13 15l-3 4h4l-3 4",
  fog: "M4 9h16M2 13h20M5 17h14M8 5h8",
  drop: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
  wind: "M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8",
  grip: "M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01",
};

// --- dashboards this screen has opened ----------------------------------------------------
// Kept in the browser, so "/" can go straight back to this screen's own dashboard even after
// its session has ended (then only the PIN is asked for, never the code again).

const RECENT_KEY = "hd.recent";

export function recentDashboards() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
    return Array.isArray(list) ? list.filter((x) => x && typeof x.id === "string") : [];
  } catch (e) {
    return [];
  }
}

export function rememberDashboard(tenant) {
  if (!tenant || !tenant.id) return;
  const list = recentDashboards().filter((x) => x.id !== tenant.id);
  list.unshift({ id: tenant.id, name: tenant.name || tenant.id, at: Date.now() });
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6)));
  } catch (e) {}
}

export function forgetDashboard(id) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recentDashboards().filter((x) => x.id !== id)));
  } catch (e) {}
}

// --- writing direction --------------------------------------------------------------------

const RTL_CHAR = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
const LTR_CHAR = /[A-Za-zÀ-ɏͰ-ϿЀ-ӿ]/;

/** "rtl" or "ltr" from the first letter that has a direction (Arabic → rtl, English → ltr);
 *  null when there is none (numbers only, empty). */
export function textDir(text) {
  const s = String(text === null || text === undefined ? "" : text);
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i);
    if (RTL_CHAR.test(c)) return "rtl";
    if (LTR_CHAR.test(c)) return "ltr";
  }
  return null;
}

// A widget can force one direction for everything it draws (its settings → Text direction).
let forcedDir = null;
export function setForcedDir(dir) {
  forcedDir = dir === "rtl" || dir === "ltr" ? dir : null;
}
/** The direction a block of `text` should take: the widget's forced one, else the text's own. */
export function dirFor(text, fallback) {
  return forcedDir || textDir(text) || fallback || null;
}

export function icon(name, cls) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icon" + (cls ? " " + cls : ""));
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", ICONS[name] || "");
  svg.appendChild(p);
  return svg;
}

export function iconButton(name, label, onclick, cls) {
  return h("button", { class: "icon-btn" + (cls ? " " + cls : ""), type: "button", title: label, "aria-label": label, onclick }, icon(name));
}

// --- API ------------------------------------------------------------------------------------

export class ApiError extends Error {
  constructor(status, code, message, retryAfter) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export async function api(path, opts) {
  opts = opts || {};
  const init = { method: opts.method || "GET", credentials: "same-origin", headers: { accept: "application/json" } };
  if (opts.body !== undefined) {
    init.headers["content-type"] = "application/json";
    init.body = JSON.stringify(opts.body);
  }
  let res;
  try {
    res = await fetch(path, init);
  } catch (e) {
    throw new ApiError(0, "offline", "Can't reach the server. Check the connection.");
  }
  let data = null;
  try {
    data = await res.json();
  } catch (e) {}
  if (!res.ok) {
    const err = data && data.error ? data.error : {};
    throw new ApiError(res.status, err.code || "error", err.message || "Request failed (" + res.status + ").", Number(res.headers.get("retry-after")) || 0);
  }
  return data;
}

// --- formatting -----------------------------------------------------------------------------

const nf0 = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function num(v, digits) {
  if (v === null || v === undefined || v === "" || !isFinite(Number(v))) return "—";
  const n = Number(v);
  if (digits === 2) return nf2.format(n);
  return Math.abs(n) >= 100 || Number.isInteger(n) ? nf0.format(n) : nf2.format(n);
}

export function compact(v) {
  if (v === null || v === undefined || !isFinite(Number(v))) return "—";
  const n = Number(v);
  const a = Math.abs(n);
  if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M";
  if (a >= 1e4) return (n / 1e3).toFixed(a >= 1e5 ? 0 : 1) + "K";
  return num(n);
}

export function money(v, currency, opts) {
  if (v === null || v === undefined || !isFinite(Number(v))) return "—";
  const c = currency || "SAR";
  const body = opts && opts.compact ? compact(v) : num(v, opts && opts.cents ? 2 : undefined);
  return body + " " + c;
}

/** Organizer times are "YYYY-MM-DD HH:MM:SS" in UTC; ISO strings pass through. */
export function parseTime(s) {
  if (!s) return NaN;
  const str = String(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return Date.parse(str + "T00:00:00");
  const iso = str.replace(" ", "T");
  return Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + "Z");
}

export function ago(t) {
  const ms = typeof t === "number" ? t : parseTime(t);
  if (!isFinite(ms)) return "";
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return Math.round(s / 60) + "m ago";
  if (s < 86400) return Math.round(s / 3600) + "h ago";
  if (s < 86400 * 30) return Math.round(s / 86400) + "d ago";
  return new Date(ms).toLocaleDateString();
}

export function shortTime(t) {
  const ms = parseTime(t);
  if (!isFinite(ms)) return "";
  const d = new Date(ms);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return sameDay ? time : d.toLocaleDateString([], { month: "short", day: "numeric" }) + " " + time;
}

/** "YYYY-MM-DD" → "Mon 2 Dec" plus "in 5 days" / "2 days late". */
export function dayLabel(d) {
  const ms = parseTime(d);
  if (!isFinite(ms)) return { date: d || "", rel: "" };
  const date = new Date(ms);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const days = Math.round((date - start) / 86400000);
  const rel = days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : days > 0 ? "in " + days + " days" : -days + " days late";
  return { date: date.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" }), rel: rel, days: days };
}

export function intervalLabel(sec) {
  if (!sec) return "Manual";
  if (sec < 60) return sec + "s";
  if (sec < 3600) return Math.round(sec / 60) + " min";
  return Math.round(sec / 3600) + " h";
}

export const INTERVALS = [0, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];

// --- toasts & modals --------------------------------------------------------------------------

export function toast(message, kind) {
  let box = $("#toasts");
  if (!box) {
    box = h("div", { id: "toasts", role: "status", "aria-live": "polite" });
    document.body.appendChild(box);
  }
  const t = h("div", { class: "toast " + (kind || "") }, message);
  box.appendChild(t);
  setTimeout(() => t.classList.add("out"), 3600);
  setTimeout(() => t.remove(), 4000);
}

/** A modal dialog; returns {el, body, close}. */
export function modal(title, opts) {
  opts = opts || {};
  const prevFocus = document.activeElement;
  const close = () => {
    overlay.remove();
    document.removeEventListener("keydown", onKey);
    if (opts.onclose) opts.onclose();
    if (prevFocus && prevFocus.focus) prevFocus.focus();
  };
  const onKey = (e) => {
    if (e.key === "Escape") close();
  };
  const body = h("div", { class: "modal-body" });
  const foot = h("div", { class: "modal-foot" });
  const box = h(
    "div",
    { class: "modal" + (opts.wide ? " wide" : ""), role: "dialog", "aria-modal": "true", "aria-label": title },
    h("div", { class: "modal-head" }, h("h2", { text: title }), iconButton("close", "Close", close)),
    body,
    foot
  );
  const overlay = h("div", { class: "overlay", onmousedown: (e) => { if (e.target === overlay) close(); } }, box);
  document.body.appendChild(overlay);
  document.addEventListener("keydown", onKey);
  setTimeout(() => {
    const f = box.querySelector("input, select, textarea, .modal-body button");
    if (f) f.focus();
  }, 30);
  return { el: box, body, foot, close };
}

export function field(label, control, hint) {
  return h("label", { class: "field" }, h("span", { class: "field-label", text: label }), control, hint ? h("span", { class: "field-hint", text: hint }) : null);
}

export function select(options, value, attrs) {
  const s = h("select", attrs || {});
  options.forEach((o) => {
    const opt = h("option", { value: String(o.value) }, o.label);
    if (String(o.value) === String(value)) opt.selected = true;
    s.appendChild(opt);
  });
  return s;
}

export function button(label, onclick, cls, iconName) {
  return h("button", { type: "button", class: "btn " + (cls || ""), onclick }, iconName ? icon(iconName) : null, label);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Copied");
  } catch (e) {
    toast("Couldn't copy. Select and copy it by hand.", "warn");
  }
}

/** Value at a dotted path ("data.money_in", "items.0.name"). */
export function pick(obj, path) {
  if (!path) return obj;
  const parts = String(path).split(".");
  let cur = obj;
  for (let i = 0; i < parts.length; i++) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[parts[i]];
  }
  return cur;
}

/** Every scalar path in a sample answer, for the value picker. */
export function scalarPaths(obj, prefix, out, depth) {
  out = out || [];
  depth = depth || 0;
  if (depth > 6 || out.length > 400) return out;
  if (obj === null || typeof obj !== "object") {
    out.push({ path: prefix, sample: obj });
    return out;
  }
  const keys = Array.isArray(obj) ? obj.slice(0, 5).map((_, i) => String(i)) : Object.keys(obj);
  keys.forEach((k) => scalarPaths(obj[k], prefix ? prefix + "." + k : k, out, depth + 1));
  return out;
}
