/**
 * The one Durable Object that holds everything: tenants, their boards, sign-in attempt counters
 * and platform settings, in its SQLite storage. It is plain storage; all checking (PINs, sessions,
 * who may do what) happens in the Worker before a method here is called.
 */
import { DurableObject } from "cloudflare:workers";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS tenants (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  pin_hash      TEXT NOT NULL,
  pin_salt      TEXT NOT NULL,
  mgr_hash      TEXT NOT NULL,
  mgr_salt      TEXT NOT NULL,
  keys_enc      TEXT,
  key_hints     TEXT NOT NULL DEFAULT '{}',
  session_ver   INTEGER NOT NULL DEFAULT 1,
  status        TEXT NOT NULL DEFAULT 'active',
  is_owner      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  last_seen_at  INTEGER,
  requests      INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS boards (
  tenant_id   TEXT NOT NULL,
  id          TEXT NOT NULL,
  name        TEXT NOT NULL,
  layout      TEXT NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE TABLE IF NOT EXISTS attempts (
  key           TEXT PRIMARY KEY,
  fails         INTEGER NOT NULL,
  first_at      INTEGER NOT NULL,
  locked_until  INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (
  k  TEXT PRIMARY KEY,
  v  TEXT NOT NULL
);
`;

const TENANT_COLS = ["name", "pin_hash", "pin_salt", "mgr_hash", "mgr_salt", "keys_enc", "key_hints", "session_ver", "status", "is_owner", "last_seen_at", "show_passcodes"];

// Columns added after the first release, applied once to an existing database.
const UPGRADES = ["ALTER TABLE tenants ADD COLUMN show_passcodes INTEGER NOT NULL DEFAULT 0"];

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(SCHEMA);
    for (const stmt of UPGRADES) {
      try {
        this.sql.exec(stmt);
      } catch (e) {
        // already applied
      }
    }
  }

  one(query, ...args) {
    const rows = this.sql.exec(query, ...args).toArray();
    return rows.length ? rows[0] : null;
  }

  // --- tenants ---------------------------------------------------------------------------

  getTenant(id) {
    return this.one("SELECT * FROM tenants WHERE id = ?", id);
  }

  listTenants() {
    return this.sql.exec(
      `SELECT t.id, t.name, t.status, t.is_owner, t.created_at, t.last_seen_at, t.requests, t.key_hints, t.show_passcodes,
              (SELECT COUNT(*) FROM boards b WHERE b.tenant_id = t.id) AS boards
       FROM tenants t ORDER BY t.is_owner DESC, t.created_at ASC`
    ).toArray();
  }

  createTenant(t) {
    if (this.getTenant(t.id)) return { ok: false, error: "taken" };
    this.sql.exec(
      `INSERT INTO tenants (id, name, pin_hash, pin_salt, mgr_hash, mgr_salt, keys_enc, key_hints, is_owner, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      t.id, t.name, t.pin_hash, t.pin_salt, t.mgr_hash, t.mgr_salt, t.keys_enc || null, t.key_hints || "{}", t.is_owner ? 1 : 0, Date.now()
    );
    return { ok: true };
  }

  updateTenant(id, patch) {
    const sets = [];
    const args = [];
    for (const col of TENANT_COLS) {
      if (Object.prototype.hasOwnProperty.call(patch, col)) {
        sets.push(`${col} = ?`);
        args.push(patch[col]);
      }
    }
    if (patch.bump_session) sets.push("session_ver = session_ver + 1");
    if (!sets.length) return this.getTenant(id);
    this.sql.exec(`UPDATE tenants SET ${sets.join(", ")} WHERE id = ?`, ...args, id);
    return this.getTenant(id);
  }

  touchTenant(id) {
    this.sql.exec("UPDATE tenants SET last_seen_at = ?, requests = requests + 1 WHERE id = ?", Date.now(), id);
  }

  deleteTenant(id) {
    this.sql.exec("DELETE FROM boards WHERE tenant_id = ?", id);
    this.sql.exec("DELETE FROM tenants WHERE id = ?", id);
    return { ok: true };
  }

  // --- boards ----------------------------------------------------------------------------

  listBoards(tenantId) {
    return this.sql.exec("SELECT id, name, updated_at FROM boards WHERE tenant_id = ? ORDER BY updated_at ASC", tenantId).toArray();
  }

  getBoard(tenantId, id) {
    const row = this.one("SELECT * FROM boards WHERE tenant_id = ? AND id = ?", tenantId, id);
    return row ? { id: row.id, name: row.name, layout: JSON.parse(row.layout), updated_at: row.updated_at } : null;
  }

  putBoard(tenantId, id, name, layout) {
    this.sql.exec(
      `INSERT INTO boards (tenant_id, id, name, layout, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (tenant_id, id) DO UPDATE SET name = excluded.name, layout = excluded.layout, updated_at = excluded.updated_at`,
      tenantId, id, name, JSON.stringify(layout), Date.now()
    );
    return this.getBoard(tenantId, id);
  }

  deleteBoard(tenantId, id) {
    this.sql.exec("DELETE FROM boards WHERE tenant_id = ? AND id = ?", tenantId, id);
    return { ok: true };
  }

  // --- sign-in attempts --------------------------------------------------------------------

  /** Milliseconds until `key` may try again (0 = may try now). */
  lockedFor(key) {
    const row = this.one("SELECT locked_until FROM attempts WHERE key = ?", key);
    return row ? Math.max(0, row.locked_until - Date.now()) : 0;
  }

  /** Count a failure; lock for lockMs once `max` failures land within windowMs. */
  recordFailure(key, max, windowMs, lockMs) {
    const now = Date.now();
    const row = this.one("SELECT * FROM attempts WHERE key = ?", key);
    let fails = 1;
    let first = now;
    if (row && now - row.first_at < windowMs) {
      fails = row.fails + 1;
      first = row.first_at;
    }
    const locked = fails >= max ? now + lockMs : 0;
    this.sql.exec(
      `INSERT INTO attempts (key, fails, first_at, locked_until) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET fails = excluded.fails, first_at = excluded.first_at, locked_until = excluded.locked_until`,
      key, locked ? 0 : fails, locked ? now : first, locked
    );
    return { fails, lockedFor: locked ? lockMs : 0, left: Math.max(0, max - fails) };
  }

  clearFailures(key) {
    this.sql.exec("DELETE FROM attempts WHERE key = ?", key);
  }

  /** Clear a tenant's PIN lock and every per-device lock under it. */
  clearTenantLocks(tenantId) {
    this.sql.exec("DELETE FROM attempts WHERE key = ? OR key LIKE ?", `pin:${tenantId}`, `pin:${tenantId}:%`);
  }

  /** Locks currently in force, for the admin page. */
  activeLocks() {
    return this.sql.exec("SELECT key, locked_until FROM attempts WHERE locked_until > ?", Date.now()).toArray();
  }

  // --- settings ----------------------------------------------------------------------------

  getSetting(k, fallback) {
    const row = this.one("SELECT v FROM settings WHERE k = ?", k);
    return row ? row.v : fallback;
  }

  setSetting(k, v) {
    this.sql.exec("INSERT INTO settings (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v", k, String(v));
    return { ok: true };
  }
}
