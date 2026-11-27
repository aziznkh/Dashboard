/**
 * Small crypto helpers over WebCrypto.
 *  - PINs and manager codes: PBKDF2-SHA256, random salt, never stored in clear.
 *  - Sessions: HMAC-SHA256 signed cookie values (SESSION_SECRET).
 *  - Tenant API keys: AES-256-GCM at rest (MASTER_KEY, 32 bytes base64).
 */

const enc = new TextEncoder();
const dec = new TextDecoder();
const PBKDF2_ITERATIONS = 100000; // the most Workers allows

export function b64(bytes) {
  let s = "";
  const a = new Uint8Array(bytes);
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s);
}

export function b64url(bytes) {
  return b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function unb64(text) {
  const s = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function randomBytes(n) {
  return crypto.getRandomValues(new Uint8Array(n));
}

export function randomToken(n = 24) {
  return b64url(randomBytes(n));
}

/** n random decimal digits, uniformly. */
export function randomDigits(n) {
  let out = "";
  while (out.length < n) {
    const b = randomBytes(1)[0];
    if (b < 250) out += String(b % 10);
  }
  return out;
}

/** Constant-time string equality. */
export function safeEqual(a, b) {
  const x = enc.encode(String(a));
  const y = enc.encode(String(b));
  if (x.byteLength !== y.byteLength) {
    crypto.subtle.timingSafeEqual(x, x);
    return false;
  }
  return crypto.subtle.timingSafeEqual(x, y);
}

export async function hashSecret(secret, saltB64) {
  const salt = saltB64 ? unb64(saltB64) : randomBytes(16);
  const key = await crypto.subtle.importKey("raw", enc.encode(String(secret)), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITERATIONS }, key, 256);
  return { hash: b64(bits), salt: b64(salt) };
}

export async function verifySecret(secret, hashB64, saltB64) {
  if (!hashB64 || !saltB64) return false;
  const { hash } = await hashSecret(secret, saltB64);
  return safeEqual(hash, hashB64);
}

async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

export async function sign(secret, text) {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(text));
  return b64url(sig);
}

/** "payload.signature" → payload if the signature is good, else null. */
export async function unsign(secret, value) {
  const i = String(value || "").lastIndexOf(".");
  if (i <= 0) return null;
  const payload = value.slice(0, i);
  const expected = await sign(secret, payload);
  return safeEqual(expected, value.slice(i + 1)) ? payload : null;
}

async function aesKey(masterB64) {
  const raw = unb64(masterB64);
  if (raw.byteLength !== 32) throw new Error("MASTER_KEY must be 32 bytes, base64");
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encrypt(masterB64, plain) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(masterB64), enc.encode(plain));
  return b64url(iv) + "." + b64url(ct);
}

export async function decrypt(masterB64, sealed) {
  const [iv, ct] = String(sealed).split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await aesKey(masterB64), unb64(ct));
  return dec.decode(pt);
}
