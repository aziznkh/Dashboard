# Organizer API (what the dashboard uses)

Source of truth: `aziznkh/Daily-organizer` → `deploy/worker/src/api.js` (guide served at `/developers`).

- **Base URL:** `https://organizer.otp1.app/api/v1`
- **Auth:** `Authorization: Bearer dok_…` (a key made in the Organizer under Settings → API access). Read-only.
- **Limit:** 120 requests a minute per key. Answers are `{data, meta}` or `{error: {code, message}}`.
- **Times:** `at` values are `YYYY-MM-DD HH:MM:SS` UTC; periods are Riyadh days.

| Endpoint | Parameters | Dashboard widget |
|---|---|---|
| `/me` | – | Organizer key (email is removed by the dashboard) |
| `/summary` | `period` (`today`, `week`, `month`, `last_month`, `year`, `all`) or `from`/`to` | Money this period; Single value |
| `/banks` | – | Banks & balances |
| `/accounts` | – | Accounts |
| `/transactions` | period/from/to, `direction` (`in`/`out`), `account`, `limit` (≤500), `before_id` | Latest transactions |
| `/spending` | period/from/to | Spending by category |
| `/loans` | – | Loans |
| `/investments` | period/from/to | Investments |
| `/messages` | `kind` (`needs_action`, `information`, `advert`), `limit`, `before_id`, `since_id` | Messages |
| `/needs` | – | Needs attention |
| `/upcoming` | `days` (default 60, ≤366) | Coming up |
| `/feed` | `limit`, `since_id` | Live feed |
| `/passcodes` | – | **Not offered**: a wall screen never shows one-time passcodes. `kind=passcode` on `/messages` is refused and passcode text/codes are stripped from `/feed`. |
