/**
 * The two upstream APIs a tenant can connect, and exactly what the dashboard may ask of each.
 * Only listed endpoints and listed query parameters are passed on; everything else is refused.
 *
 * A wall dashboard is a shared screen, so a few things are kept off it on purpose:
 *  - Organizer one-time passcodes (/passcodes is not offered; codes and passcode text are
 *    stripped from /messages and /feed even when the key's scope would allow them).
 *  - The Organizer account email (/me).
 */

export const SOURCES = {
  organizer: {
    label: "Organizer",
    baseVar: "ORGANIZER_BASE",
    prefix: "/api/v1",
    keyHint: "dok_…",
    validKey: (k) => /^dok_[A-Za-z0-9_-]{16,}$/.test(k),
    endpoints: {
      summary: ["period", "from", "to"],
      banks: [],
      accounts: [],
      transactions: ["period", "from", "to", "direction", "account", "limit", "before_id"],
      spending: ["period", "from", "to"],
      loans: [],
      investments: ["period", "from", "to"],
      messages: ["kind", "limit", "before_id", "since_id"],
      needs: [],
      upcoming: ["days"],
      feed: ["limit", "since_id"],
      passcodes: ["limit", "since_id"],
      me: [],
    },
    // Passcodes go stale in minutes, so they are cached only briefly.
    cacheMsFor: { passcodes: 4000, feed: 5000 },
    check(endpoint, params, opts) {
      const hidden = !(opts && opts.showPasscodes);
      if (hidden && (endpoint === "passcodes" || (endpoint === "messages" && params.get("kind") === "passcode")))
        return "Passcodes are hidden on this dashboard. A manager can turn on Settings → Show one-time passcodes on screens.";
      return null;
    },
    sanitize(endpoint, body, opts) {
      if (!body || typeof body !== "object") return body;
      if (endpoint === "me" && body.data && body.data.account) delete body.data.account.email;
      // Widgets need to know whether a missing code means "hidden here" or "the key has no otp scope".
      if (endpoint === "feed" || endpoint === "messages" || endpoint === "passcodes") body.meta = Object.assign({}, body.meta, { passcodes_shown: Boolean(opts && opts.showPasscodes) });
      // The tenant chose to show passcodes on its screens (Settings, manager only).
      if (opts && opts.showPasscodes) return body;
      if (endpoint === "messages" && Array.isArray(body.data)) {
        body.data = body.data.filter((m) => m.kind !== "passcode");
      }
      if (endpoint === "feed" && Array.isArray(body.data)) {
        for (const e of body.data) {
          if (e.type === "passcode") {
            delete e.code;
            delete e.text;
          }
        }
      }
      return body;
    },
  },
  meals: {
    label: "Family meals",
    baseVar: "MEALS_BASE",
    prefix: "/v1",
    keyHint: "smfp.live.…",
    validKey: (k) => /^smfp\.(live|dev)\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{16,}$/.test(k),
    endpoints: {
      summary: [],
      today: ["day"],
      week: [],
      shopping: [],
      inventory: [],
      voting: [],
      scores: ["month"],
      announcements: ["limit"],
      members: [],
    },
    check() {
      return null;
    },
    sanitize(endpoint, body) {
      return body;
    },
  },
};

// Weather from Open-Meteo (https://open-meteo.com): open source, no API key, free for
// non-commercial use. Data is CC BY 4.0, so widgets credit it. Shared by every tenant.
const WEATHER_CURRENT = "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day";
const WEATHER_DAILY = "temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset";

SOURCES.weather = {
  label: "Weather",
  noKey: true,
  cacheMs: 5 * 60000,
  endpoints: { current: ["latitude", "longitude", "units"], search: ["name"] },
  check() {
    return null;
  },
  /** The Open-Meteo URL for an endpoint, or {error}. */
  build(env, endpoint, params) {
    if (endpoint === "search") {
      const name = String(params.get("name") || "").trim();
      if (name.length < 2 || name.length > 60) return { error: "Type at least two letters of the city." };
      const url = new URL(env.GEOCODE_BASE || "https://geocoding-api.open-meteo.com/v1/search");
      url.searchParams.set("name", name);
      url.searchParams.set("count", "10");
      url.searchParams.set("language", "en");
      url.searchParams.set("format", "json");
      return url;
    }
    const lat = Number(params.get("latitude"));
    const lon = Number(params.get("longitude"));
    if (params.get("latitude") === null || !isFinite(lat) || lat < -90 || lat > 90) return { error: "Pick a city in the widget's settings." };
    if (params.get("longitude") === null || !isFinite(lon) || lon < -180 || lon > 180) return { error: "Pick a city in the widget's settings." };
    const url = new URL(env.WEATHER_BASE || "https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", lat.toFixed(4));
    url.searchParams.set("longitude", lon.toFixed(4));
    url.searchParams.set("current", WEATHER_CURRENT);
    url.searchParams.set("daily", WEATHER_DAILY);
    url.searchParams.set("timezone", "auto");
    url.searchParams.set("forecast_days", "1");
    if (params.get("units") === "imperial") {
      url.searchParams.set("temperature_unit", "fahrenheit");
      url.searchParams.set("wind_speed_unit", "mph");
    }
    return url;
  },
  sanitize(endpoint, body) {
    if (endpoint === "search") {
      return {
        data: ((body && body.results) || []).map((r) => ({
          id: r.id, name: r.name, admin1: r.admin1 || null, country: r.country || null, country_code: r.country_code || null,
          latitude: r.latitude, longitude: r.longitude, timezone: r.timezone || null,
        })),
      };
    }
    return body;
  },
};

/** Build the upstream URL, keeping only allowed parameters. */
export function upstreamUrl(env, source, endpoint, params) {
  const src = SOURCES[source];
  if (src.build) return src.build(env, endpoint, params);
  const allowed = src.endpoints[endpoint];
  const url = new URL(env[src.baseVar].replace(/\/+$/, "") + src.prefix + "/" + endpoint);
  for (const name of allowed) {
    const v = params.get(name);
    if (v !== null && v !== "" && v.length <= 64) url.searchParams.set(name, v);
  }
  return url;
}
