/**
 * Home Dashboard Worker.
 *
 * Who can do what
 *   - A screen (TV, tablet) signs in to one tenant with that tenant's PIN and gets a long-lived,
 *     signed, HttpOnly cookie, so it keeps showing and refreshing without asking again.
 *     Changing the PIN signs every screen of that tenant out.
 *   - Editing boards and changing the tenant's keys, PIN or name needs the tenant's manager code
 *     (a second, longer secret), which gives a 12-hour manager session on that device.
 *   - The platform administrator (ADMIN_PASSWORD) manages tenants and whether anyone may sign up.
 *   - A GitHub Actions job holding BOOTSTRAP_TOKEN can set a tenant's API keys (how the owner's
 *     keys get here from the repository's secrets without anyone seeing them).
 *
 * Tenant API keys are encrypted at rest (AES-GCM, MASTER_KEY) and are only ever sent upstream,
 * never to a browser. Wrong PINs and passwords lock out per device and per tenant.
 */
import { Store } from "./store.js";
import { SOURCES, upstreamUrl } from "./sources.js";
import { mockAnswer } from "./mock.js";
import { decrypt, encrypt, hashSecret, randomDigits, randomToken, safeEqual, sign, unsign, verifySecret } from "./crypto.js";

export { Store };

const DAY = 86400000;
const SCREEN_SESSION_DAYS = 400; // browsers cap cookie lifetime at 400 days
const MANAGER_SESSION_MS = 12 * 3600000;
const ADMIN_SESSION_MS = 12 * 3600000;
const ID_RE = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/;
const RESERVED = new Set(["admin", "api", "signup", "open", "t", "js", "assets", "static", "login", "logout", "www"]);
const PIN_RE = /^\d{4,8}$/;
const MAX_LAYOUT_BYTES = 64 * 1024;
const MAX_BOARDS = 12;

// Upstream answers are kept for a few seconds per tenant, so several screens on the same
// board don't each spend the tenant's 120-requests-a-minute allowance.
const CACHE_MS = 15000;
const cache = new Map();

// --- small helpers ----------------------------------------------------------------------------

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...headers,
    },
  });
}

const fail = (status, code, message, headers) => json({ error: { code, message } }, status, headers);

function store(env) {
  return env.STORE.get(env.STORE.idFromName("global"));
}

function cookies(request) {
  const out = {};
  for (const part of (request.headers.get("cookie") || "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1));
  }
  return out;
}

function setCookie(name, value, maxAgeSec) {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=Lax`;
}

const clearCookie = (name) => `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

const clientIp = (request) => request.headers.get("cf-connecting-ip") || "local";

async function body(request) {
  const type = request.headers.get("content-type") || "";
  if (!type.includes("application/json")) return null;
  const text = await request.text();
  if (text.length > 100000) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

/** State-changing requests must come from this site (on top of SameSite cookies). */
function sameOrigin(request, url) {
  const origin = request.headers.get("origin");
  return !origin || origin === url.origin;
}

function needSecrets(env) {
  const missing = ["SESSION_SECRET", "MASTER_KEY", "ADMIN_PASSWORD"].filter((k) => !env[k]);
  return missing.length ? fail(503, "not_configured", `The server is missing secrets: ${missing.join(", ")}.`) : null;
}

const keyHint = (key) => (key ? "…" + key.slice(-4) : null);

function lockMessage(ms) {
  const mins = Math.max(1, Math.ceil(ms / 60000));
  return `Too many wrong tries. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`;
}

// --- sessions -----------------------------------------------------------------------------------

async function screenCookie(env, tenant) {
  const exp = Date.now() + SCREEN_SESSION_DAYS * DAY;
  const payload = ["s", tenant.id, tenant.session_ver, exp].join("|");
  return setCookie("hd_s", payload + "." + (await sign(env.SESSION_SECRET, payload)), SCREEN_SESSION_DAYS * 86400);
}

async function managerCookie(env, tenant) {
  const exp = Date.now() + MANAGER_SESSION_MS;
  const payload = ["m", tenant.id, tenant.session_ver, exp].join("|");
  return setCookie("hd_m", payload + "." + (await sign(env.SESSION_SECRET, payload)), MANAGER_SESSION_MS / 1000);
}

async function adminCookie(env) {
  const exp = Date.now() + ADMIN_SESSION_MS;
  const payload = ["a", "admin", 0, exp].join("|");
  return setCookie("hd_a", payload + "." + (await sign(env.SESSION_SECRET, payload)), ADMIN_SESSION_MS / 1000);
}

async function readCookie(env, value, kind) {
  const payload = await unsign(env.SESSION_SECRET, value);
  if (!payload) return null;
  const [k, id, ver, exp] = payload.split("|");
  if (k !== kind || Number(exp) <= Date.now()) return null;
  return { id, ver: Number(ver), exp: Number(exp) };
}

/** The signed-in screen's tenant (active, PIN unchanged since), or null. */
async function screenTenant(request, env) {
  const c = await readCookie(env, cookies(request).hd_s, "s");
  if (!c) return null;
  const tenant = await store(env).getTenant(c.id);
  if (!tenant || tenant.status !== "active" || tenant.session_ver !== c.ver) return null;
  tenant._cookieExp = c.exp;
  return tenant;
}

async function isManager(request, env, tenant) {
  const c = await readCookie(env, cookies(request).hd_m, "m");
  return Boolean(c && c.id === tenant.id && c.ver === tenant.session_ver);
}

async function isAdmin(request, env) {
  return Boolean(await readCookie(env, cookies(request).hd_a, "a"));
}

// --- tenants ------------------------------------------------------------------------------------

async function tenantKeys(env, tenant) {
  if (!tenant.keys_enc) return {};
  try {
    return JSON.parse(await decrypt(env.MASTER_KEY, tenant.keys_enc));
  } catch {
    return {};
  }
}

async function sealKeys(env, keys) {
  const clean = {};
  const hints = {};
  for (const name of Object.keys(SOURCES)) {
    if (keys[name]) {
      clean[name] = keys[name];
      hints[name] = keyHint(keys[name]);
    }
  }
  return { keys_enc: Object.keys(clean).length ? await encrypt(env.MASTER_KEY, JSON.stringify(clean)) : null, key_hints: JSON.stringify(hints) };
}

/** Validate keys given as {source: "key" | null}; returns {keys} merged over current, or {error}. */
function mergeKeys(current, given) {
  const next = { ...current };
  for (const [name, value] of Object.entries(given || {})) {
    if (!SOURCES[name] || SOURCES[name].noKey) return { error: `Unknown source: ${name}` };
    if (value === null || value === "") {
      delete next[name];
      continue;
    }
    const key = String(value).trim();
    if (!SOURCES[name].validKey(key)) return { error: `That doesn't look like a ${SOURCES[name].label} key (${SOURCES[name].keyHint}).` };
    next[name] = key;
  }
  return { keys: next };
}

function validId(id) {
  return typeof id === "string" && ID_RE.test(id) && !RESERVED.has(id);
}

function validManagerCode(code) {
  return typeof code === "string" && code.length >= 8 && code.length <= 128;
}

function tenantView(t) {
  let hints = {};
  try {
    hints = JSON.parse(t.key_hints || "{}");
  } catch {}
  const sources = {};
  for (const [name, s] of Object.entries(SOURCES)) if (!s.noKey) sources[name] = { label: s.label, connected: Boolean(hints[name]), hint: hints[name] || null };
  return { id: t.id, name: t.name, sources, showPasscodes: Boolean(t.show_passcodes) };
}

async function newTenantRecord(env, { id, name, pin, managerCode, keys, owner }) {
  const p = await hashSecret(pin);
  const m = await hashSecret(managerCode);
  const sealed = await sealKeys(env, keys || {});
  return { id, name, pin_hash: p.hash, pin_salt: p.salt, mgr_hash: m.hash, mgr_salt: m.salt, ...sealed, is_owner: owner ? 1 : 0 };
}

// --- the data proxy -----------------------------------------------------------------------------

async function proxy(env, tenant, source, endpoint, params) {
  const src = SOURCES[source];
  if (!src || !Object.prototype.hasOwnProperty.call(src.endpoints, endpoint)) return fail(404, "not_found", "No such source or endpoint.");
  const opts = { showPasscodes: Boolean(tenant.show_passcodes) };
  const refused = src.check(endpoint, params, opts);
  if (refused) return fail(403, "not_allowed", refused);

  if (env.MOCK === "1" && !src.noKey) {
    const out = mockAnswer(source, endpoint, params);
    return out ? json(src.sanitize(endpoint, out, opts)) : fail(404, "not_found", "No mock for that endpoint.");
  }

  let key = null;
  if (!src.noKey) {
    key = (await tenantKeys(env, tenant))[source];
    if (!key) return fail(409, "not_connected", `${src.label} isn't connected for this dashboard. Add its API key in Settings.`);
  }

  const url = upstreamUrl(env, source, endpoint, params);
  if (url.error) return fail(400, "bad_parameter", url.error);
  // Keyless public data (weather) is the same for everyone, so it is cached across tenants.
  const cacheKey = (src.noKey ? "*" : tenant.id) + " " + url.toString();
  const hit = cache.get(cacheKey);
  const ttl = (src.cacheMsFor && src.cacheMsFor[endpoint]) || src.cacheMs || CACHE_MS;
  if (hit && Date.now() - hit.at < ttl) return json(hit.body, 200, { "x-dashboard-cache": "hit" });

  const headers = { accept: "application/json", "user-agent": "home-dashboard" };
  if (key) headers.authorization = `Bearer ${key}`;
  let res;
  try {
    res = await fetch(url, { headers });
  } catch {
    return fail(502, "upstream_unreachable", `${src.label} could not be reached.`);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    const upstreamMsg = data && (data.error && (data.error.message || data.error)) ;
    if (res.status === 401) return fail(502, "key_rejected", `${src.label} rejected the API key${typeof upstreamMsg === "string" ? `: ${upstreamMsg}` : "."} Update it in Settings.`);
    if (res.status === 429) return fail(429, "rate_limited", `${src.label} says too many requests. Slow the refresh down.`, { "retry-after": res.headers.get("retry-after") || "60" });
    return fail(502, "upstream_error", `${src.label} answered ${res.status}${typeof upstreamMsg === "string" ? `: ${upstreamMsg}` : ""}.`);
  }
  data = src.sanitize(endpoint, data, opts);
  cache.set(cacheKey, { at: Date.now(), body: data });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return json(data);
}

// --- routes -------------------------------------------------------------------------------------

async function handle(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;
  const db = store(env);

  if (method !== "GET" && method !== "HEAD" && !sameOrigin(request, url)) return fail(403, "cross_origin", "Requests must come from this site.");

  // Public: what the start page needs.
  if (path === "/api/config" && method === "GET") {
    return json({ defaultTenant: env.DEFAULT_TENANT || "home", signup: (await db.getSetting("signup", "open")) === "open", sources: Object.fromEntries(Object.entries(SOURCES).filter(([, s]) => !s.noKey).map(([k, s]) => [k, { label: s.label, keyHint: s.keyHint, endpoints: Object.keys(s.endpoints) }])) });
  }

  // Bootstrap from CI: set a tenant's API keys (and optionally its name).
  if (path === "/api/admin/bootstrap" && method === "POST") {
    if (!env.BOOTSTRAP_TOKEN) return fail(404, "not_found", "Not found.");
    const auth = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!auth || !safeEqual(auth, env.BOOTSTRAP_TOKEN)) return fail(401, "unauthorized", "Bad bootstrap token.");
    const b = await body(request);
    if (!b || !validId(b.tenant)) return fail(400, "bad_request", "Send {tenant, keys}.");
    const t = await db.getTenant(b.tenant);
    if (!t) return fail(404, "no_tenant", "That tenant doesn't exist yet; create it in the admin console first.");
    const merged = mergeKeys(await tenantKeys(env, t), b.keys || {});
    if (merged.error) return fail(400, "bad_key", merged.error);
    const patch = await sealKeys(env, merged.keys);
    if (typeof b.name === "string" && b.name.trim()) patch.name = b.name.trim().slice(0, 60);
    await db.updateTenant(t.id, patch);
    return json({ ok: true, connected: Object.keys(merged.keys) });
  }

  const missing = needSecrets(env);
  if (missing) return missing;

  // Which tenant a /t/<id> page belongs to (name only), for the PIN screen.
  let m = path.match(/^\/api\/tenants\/([a-z0-9-]+)$/);
  if (m && method === "GET") {
    const t = await db.getTenant(m[1]);
    if (!t || t.status !== "active") return fail(404, "no_tenant", "There's no dashboard at this address.");
    return json({ id: t.id, name: t.name });
  }

  // --- screen sign-in ---
  if (path === "/api/login" && method === "POST") {
    const b = await body(request);
    if (!b || !validId(b.tenant) || typeof b.pin !== "string") return fail(400, "bad_request", "Send {tenant, pin}.");
    const deviceKey = `pin:${b.tenant}:${clientIp(request)}`;
    const tenantKey = `pin:${b.tenant}`;
    const locked = Math.max(await db.lockedFor(deviceKey), await db.lockedFor(tenantKey));
    if (locked) return fail(429, "locked", lockMessage(locked));
    const t = await db.getTenant(b.tenant);
    const ok = t && t.status === "active" && PIN_RE.test(b.pin) && (await verifySecret(b.pin, t.pin_hash, t.pin_salt));
    if (!ok) {
      const d = await db.recordFailure(deviceKey, 5, 15 * 60000, 15 * 60000);
      const g = await db.recordFailure(tenantKey, 30, 3600000, 3600000);
      if (d.lockedFor || g.lockedFor) return fail(429, "locked", lockMessage(Math.max(d.lockedFor, g.lockedFor)));
      return fail(401, "wrong_pin", `Wrong PIN. ${d.left} tr${d.left === 1 ? "y" : "ies"} left before a 15-minute lock.`);
    }
    await db.clearFailures(deviceKey);
    return json({ ok: true, tenant: tenantView(t) }, 200, { "set-cookie": await screenCookie(env, t) });
  }

  if (path === "/api/logout" && method === "POST") {
    const h = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
    h.append("set-cookie", clearCookie("hd_s"));
    h.append("set-cookie", clearCookie("hd_m"));
    return new Response('{"ok":true}', { headers: h });
  }

  // --- self sign-up ---
  if (path === "/api/signup" && method === "POST") {
    if ((await db.getSetting("signup", "open")) !== "open") return fail(403, "signup_closed", "Sign-up is closed. Ask the administrator for a dashboard.");
    const ipKey = `signup:${clientIp(request)}`;
    const locked = await db.lockedFor(ipKey);
    if (locked) return fail(429, "locked", "Too many dashboards created from here. Try again later.");
    const b = await body(request);
    if (!b) return fail(400, "bad_request", "Send JSON.");
    const id = String(b.id || "").trim().toLowerCase();
    const name = String(b.name || "").trim().slice(0, 60);
    if (!validId(id)) return fail(400, "bad_id", "Address must be 3–32 lowercase letters, digits or dashes.");
    if (!name) return fail(400, "bad_name", "Give the dashboard a name.");
    if (!PIN_RE.test(String(b.pin || ""))) return fail(400, "bad_pin", "PIN must be 4–8 digits.");
    if (!validManagerCode(b.managerCode)) return fail(400, "bad_code", "Manager code must be at least 8 characters.");
    if (b.managerCode === b.pin) return fail(400, "bad_code", "Manager code must differ from the PIN.");
    const merged = mergeKeys({}, b.keys || {});
    if (merged.error) return fail(400, "bad_key", merged.error);
    const rec = await newTenantRecord(env, { id, name, pin: b.pin, managerCode: b.managerCode, keys: merged.keys });
    const made = await db.createTenant(rec);
    if (!made.ok) return fail(409, "taken", "That address is taken. Pick another.");
    await db.recordFailure(ipKey, 5, DAY, DAY);
    const t = await db.getTenant(id);
    const h = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
    h.append("set-cookie", await screenCookie(env, t));
    h.append("set-cookie", await managerCookie(env, t));
    return new Response(JSON.stringify({ ok: true, tenant: tenantView(t) }), { status: 201, headers: h });
  }

  // --- administrator ---
  if (path.startsWith("/api/admin")) return handleAdmin(request, env, url, path, method, db);

  // --- everything below needs a signed-in screen ---
  const tenant = await screenTenant(request, env);
  if (!tenant) return fail(401, "signed_out", "Enter the PIN to open this dashboard.");
  ctx.waitUntil(db.touchTenant(tenant.id));
  const manager = await isManager(request, env, tenant);

  if (path === "/api/session" && method === "GET") {
    const headers = {};
    // Sliding renewal: a screen that keeps running never reaches the end of its session.
    if (tenant._cookieExp - Date.now() < (SCREEN_SESSION_DAYS - 30) * DAY) headers["set-cookie"] = await screenCookie(env, tenant);
    return json({ tenant: tenantView(tenant), manager, boards: await db.listBoards(tenant.id) }, 200, headers);
  }

  m = path.match(/^\/api\/data\/([a-z]+)\/([a-z_]+)$/);
  if (m && method === "GET") return proxy(env, tenant, m[1], m[2], url.searchParams);

  if (path === "/api/boards" && method === "GET") return json({ boards: await db.listBoards(tenant.id) });

  m = path.match(/^\/api\/boards\/([a-z0-9-]{1,32})$/);
  if (m) {
    if (method === "GET") {
      const board = await db.getBoard(tenant.id, m[1]);
      return board ? json({ board }) : fail(404, "no_board", "No such board.");
    }
    if (!manager) return fail(403, "manager_only", "Unlock editing with the manager code first.");
    if (method === "PUT") {
      const b = await body(request);
      if (!b || !b.layout || typeof b.layout !== "object") return fail(400, "bad_request", "Send {name, layout}.");
      if (JSON.stringify(b.layout).length > MAX_LAYOUT_BYTES) return fail(413, "too_big", "That board is too large.");
      const existing = await db.listBoards(tenant.id);
      if (!existing.some((x) => x.id === m[1]) && existing.length >= MAX_BOARDS) return fail(400, "too_many", `At most ${MAX_BOARDS} boards.`);
      const name = String(b.name || m[1]).trim().slice(0, 40) || m[1];
      return json({ board: await db.putBoard(tenant.id, m[1], name, b.layout) });
    }
    if (method === "DELETE") return json(await db.deleteBoard(tenant.id, m[1]));
  }

  // --- manager ---
  if (path === "/api/manager/login" && method === "POST") {
    const b = await body(request);
    if (!b || typeof b.code !== "string") return fail(400, "bad_request", "Send {code}.");
    const key = `mgr:${tenant.id}:${clientIp(request)}`;
    const locked = await db.lockedFor(key);
    if (locked) return fail(429, "locked", lockMessage(locked));
    if (!(await verifySecret(b.code, tenant.mgr_hash, tenant.mgr_salt))) {
      const r = await db.recordFailure(key, 5, 30 * 60000, 30 * 60000);
      return r.lockedFor ? fail(429, "locked", lockMessage(r.lockedFor)) : fail(401, "wrong_code", `Wrong manager code. ${r.left} left.`);
    }
    await db.clearFailures(key);
    return json({ ok: true }, 200, { "set-cookie": await managerCookie(env, tenant) });
  }

  if (path === "/api/manager/logout" && method === "POST") return json({ ok: true }, 200, { "set-cookie": clearCookie("hd_m") });

  if (path === "/api/settings") {
    if (!manager) return fail(403, "manager_only", "Unlock with the manager code first.");
    if (method === "GET") return json({ tenant: tenantView(tenant) });
    if (method === "PUT") {
      const b = await body(request);
      if (!b) return fail(400, "bad_request", "Send JSON.");
      const patch = {};
      if (b.name !== undefined) {
        const name = String(b.name).trim().slice(0, 60);
        if (!name) return fail(400, "bad_name", "Name can't be empty.");
        patch.name = name;
      }
      if (b.pin !== undefined) {
        if (!PIN_RE.test(String(b.pin))) return fail(400, "bad_pin", "PIN must be 4–8 digits.");
        const p = await hashSecret(String(b.pin));
        Object.assign(patch, { pin_hash: p.hash, pin_salt: p.salt, bump_session: true });
      }
      if (b.showPasscodes !== undefined) {
        patch.show_passcodes = b.showPasscodes ? 1 : 0;
        for (const k of [...cache.keys()]) if (k.startsWith(tenant.id + " ")) cache.delete(k);
      }
      if (b.managerCode !== undefined) {
        if (!validManagerCode(b.managerCode)) return fail(400, "bad_code", "Manager code must be at least 8 characters.");
        const mc = await hashSecret(b.managerCode);
        Object.assign(patch, { mgr_hash: mc.hash, mgr_salt: mc.salt });
      }
      if (b.keys !== undefined) {
        const merged = mergeKeys(await tenantKeys(env, tenant), b.keys);
        if (merged.error) return fail(400, "bad_key", merged.error);
        Object.assign(patch, await sealKeys(env, merged.keys));
        for (const k of [...cache.keys()]) if (k.startsWith(tenant.id + " ")) cache.delete(k);
      }
      const t = await db.updateTenant(tenant.id, patch);
      const h = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
      if (patch.bump_session) {
        // Every other screen is signed out; this device is signed straight back in.
        h.append("set-cookie", await screenCookie(env, t));
        h.append("set-cookie", await managerCookie(env, t));
      }
      return new Response(JSON.stringify({ tenant: tenantView(t) }), { headers: h });
    }
  }

  if (path === "/api/settings/test" && method === "POST") {
    if (!manager) return fail(403, "manager_only", "Unlock with the manager code first.");
    const b = await body(request);
    const source = b && b.source;
    if (!SOURCES[source] || SOURCES[source].noKey) return fail(400, "bad_request", "Send {source}.");
    const probe = source === "organizer" ? "me" : "members";
    const res = await proxy(env, tenant, source, probe, new URLSearchParams());
    if (res.ok) return json({ ok: true, message: `${SOURCES[source].label} is connected and answering.` });
    const e = await res.json();
    return json({ ok: false, message: e.error ? e.error.message : "Failed." });
  }

  return fail(404, "not_found", "No such endpoint.");
}

async function handleAdmin(request, env, url, path, method, db) {
  if (path === "/api/admin/login" && method === "POST") {
    const ipKey = `admin:${clientIp(request)}`;
    const locked = Math.max(await db.lockedFor(ipKey), await db.lockedFor("admin"));
    if (locked) return fail(429, "locked", lockMessage(locked));
    const b = await body(request);
    if (!b || typeof b.password !== "string" || !safeEqual(b.password, env.ADMIN_PASSWORD)) {
      const d = await db.recordFailure(ipKey, 5, 30 * 60000, 30 * 60000);
      const g = await db.recordFailure("admin", 20, 3600000, 3600000);
      if (d.lockedFor || g.lockedFor) return fail(429, "locked", lockMessage(Math.max(d.lockedFor, g.lockedFor)));
      return fail(401, "wrong_password", "Wrong password.");
    }
    await db.clearFailures(ipKey);
    return json({ ok: true }, 200, { "set-cookie": await adminCookie(env) });
  }
  if (path === "/api/admin/logout" && method === "POST") return json({ ok: true }, 200, { "set-cookie": clearCookie("hd_a") });

  if (!(await isAdmin(request, env))) return fail(401, "admin_signed_out", "Sign in as administrator.");

  if (path === "/api/admin/overview" && method === "GET") {
    const tenants = (await db.listTenants()).map((t) => ({ ...t, key_hints: JSON.parse(t.key_hints || "{}"), is_owner: Boolean(t.is_owner) }));
    return json({ tenants, signup: await db.getSetting("signup", "open"), defaultTenant: env.DEFAULT_TENANT || "home", locks: await db.activeLocks(), bootstrap: Boolean(env.BOOTSTRAP_TOKEN) });
  }

  if (path === "/api/admin/settings" && method === "PUT") {
    const b = await body(request);
    if (!b || (b.signup !== "open" && b.signup !== "closed")) return fail(400, "bad_request", "signup must be open or closed.");
    await db.setSetting("signup", b.signup);
    return json({ ok: true, signup: b.signup });
  }

  if (path === "/api/admin/tenants" && method === "POST") {
    const b = await body(request);
    if (!b) return fail(400, "bad_request", "Send JSON.");
    const id = String(b.id || "").trim().toLowerCase();
    if (!validId(id)) return fail(400, "bad_id", "Address must be 3–32 lowercase letters, digits or dashes.");
    const name = String(b.name || "").trim().slice(0, 60) || id;
    const pin = b.pin ? String(b.pin) : randomDigits(6);
    const managerCode = b.managerCode ? String(b.managerCode) : randomToken(9);
    if (!PIN_RE.test(pin)) return fail(400, "bad_pin", "PIN must be 4–8 digits.");
    if (!validManagerCode(managerCode)) return fail(400, "bad_code", "Manager code must be at least 8 characters.");
    const merged = mergeKeys({}, b.keys || {});
    if (merged.error) return fail(400, "bad_key", merged.error);
    const rec = await newTenantRecord(env, { id, name, pin, managerCode, keys: merged.keys, owner: id === (env.DEFAULT_TENANT || "home") });
    const made = await db.createTenant(rec);
    if (!made.ok) return fail(409, "taken", "That address is taken.");
    return json({ ok: true, tenant: { id, name }, pin, managerCode }, 201);
  }

  // What each of a tenant's keys can do (never the keys themselves): answers whether the
  // Organizer key carries the "otp" scope that passcodes need.
  const km = path.match(/^\/api\/admin\/tenants\/([a-z0-9-]+)\/keys$/);
  if (km && method === "GET") {
    const t = await db.getTenant(km[1]);
    if (!t) return fail(404, "no_tenant", "No such tenant.");
    const keys = await tenantKeys(env, t);
    const out = { show_passcodes: Boolean(t.show_passcodes) };
    for (const name of Object.keys(SOURCES)) {
      const src = SOURCES[name];
      if (src.noKey) continue;
      if (!keys[name]) {
        out[name] = { connected: false };
        continue;
      }
      const probe = name === "organizer" ? "me" : "members";
      try {
        const res = await fetch(upstreamUrl(env, name, probe, new URLSearchParams()), { headers: { authorization: "Bearer " + keys[name], accept: "application/json" } });
        const body = await res.json().catch(() => null);
        const info = { connected: true, status: res.status, ok: res.ok };
        if (name === "organizer" && body && body.data && body.data.key) {
          info.key_name = body.data.key.name;
          info.scopes = body.data.key.scopes;
          info.passcodes_allowed = (body.data.key.scopes || []).indexOf("otp") >= 0;
          info.expires_at = body.data.key.expires_at;
        }
        if (!res.ok && body && body.error) info.error = body.error.message || body.error;
        out[name] = info;
      } catch (e) {
        out[name] = { connected: true, ok: false, error: "unreachable" };
      }
    }
    return json(out);
  }

  const m = path.match(/^\/api\/admin\/tenants\/([a-z0-9-]+)$/);
  if (m) {
    const t = await db.getTenant(m[1]);
    if (!t) return fail(404, "no_tenant", "No such tenant.");
    if (method === "DELETE") {
      if (t.is_owner) return fail(400, "owner", "The default tenant can't be deleted.");
      return json(await db.deleteTenant(t.id));
    }
    if (method === "PATCH") {
      const b = (await body(request)) || {};
      const patch = {};
      const out = { ok: true };
      if (typeof b.name === "string" && b.name.trim()) patch.name = b.name.trim().slice(0, 60);
      if (b.status === "active" || b.status === "disabled") {
        if (t.is_owner && b.status === "disabled") return fail(400, "owner", "The default tenant can't be disabled.");
        patch.status = b.status;
        if (b.status === "disabled") patch.bump_session = true;
      }
      if (b.resetPin) {
        out.pin = randomDigits(6);
        const p = await hashSecret(out.pin);
        Object.assign(patch, { pin_hash: p.hash, pin_salt: p.salt, bump_session: true });
        await db.clearTenantLocks(t.id);
      }
      if (b.clearLocks) await db.clearTenantLocks(t.id);
      if (b.resetManagerCode) {
        out.managerCode = randomToken(9);
        const mc = await hashSecret(out.managerCode);
        Object.assign(patch, { mgr_hash: mc.hash, mgr_salt: mc.salt, bump_session: true });
      }
      if (b.signOutAll) patch.bump_session = true;
      if (b.clearKeys) Object.assign(patch, { keys_enc: null, key_hints: "{}" });
      await db.updateTenant(t.id, patch);
      return json(out);
    }
  }

  return fail(404, "not_found", "No such endpoint.");
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await handle(request, env, ctx);
    } catch (err) {
      console.error("dashboard error", err && err.stack ? err.stack : String(err));
      return fail(500, "server_error", "Something went wrong. Try again.");
    }
  },
};
