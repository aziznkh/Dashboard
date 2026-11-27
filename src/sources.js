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
      me: [],
    },
    check(endpoint, params) {
      if (endpoint === "messages" && params.get("kind") === "passcode") return "Passcodes are not shown on the dashboard.";
      return null;
    },
    sanitize(endpoint, body) {
      if (!body || typeof body !== "object") return body;
      if (endpoint === "me" && body.data && body.data.account) delete body.data.account.email;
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

/** Build the upstream URL, keeping only allowed parameters. */
export function upstreamUrl(env, source, endpoint, params) {
  const src = SOURCES[source];
  const allowed = src.endpoints[endpoint];
  const url = new URL(env[src.baseVar].replace(/\/+$/, "") + src.prefix + "/" + endpoint);
  for (const name of allowed) {
    const v = params.get(name);
    if (v !== null && v !== "" && v.length <= 64) url.searchParams.set(name, v);
  }
  return url;
}
