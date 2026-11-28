# Dashboard

**Live at https://homedash.otp1.app** (admin: https://homedash.otp1.app/admin)

A wall dashboard for a smart TV or tablet over two read-only APIs, the **Organizer** (money, bills,
messages) and **Family Meals** (meals, shopping, pantry, votes, scores), plus live weather from
[Open-Meteo](https://open-meteo.com), which needs no key. Open it once with a PIN, and it keeps
showing and refreshing what you put on it.

- **Your dashboard's address.** Every dashboard has a short code, e.g. `home` →
  `homedash.otp1.app/t/home` (or `homedash.otp1.app/home`). The site's front page is the picker:
  type a code there, or open the address directly.
- **PIN only on screens, and the screen keeps its dashboard.** A TV or tablet enters the PIN once
  and stays signed in. It also remembers which dashboard it shows: if the session ever ends,
  opening the site goes straight back to that dashboard's PIN screen, never asking for the code
  again. Changing the PIN signs every screen out. "Sign this screen out" makes the screen forget
  the dashboard.
- **Pick what you see.** Add widgets from a catalog of 26 and size, order and configure them:
  - one per API endpoint;
  - a clock;
  - weather for a city you search and pick;
  - one account's balance, picked from a list;
  - a single value from any field;
  - raw data.

  Summary widgets also let you choose which figures they show.
- **Arrange freely.** In edit mode, drag a widget by its header (mouse or touch) to move it. The
  arrow buttons do the same from a TV remote.

  Each widget can be:
  - **locked** to its rows and columns, with extra content scrolling inside;
  - left to **stretch** down to fit its content.

  The lock button in edit mode switches between the two.
- **Arabic and English side by side.** Every line follows its own language: Arabic reads right to
  left, English left to right. A widget's settings can force one direction and set its alignment
  (left, centre, right).
- **Banks & balances** and **Investment wallets** show only what you choose:
  - everything, banks only, or investment platforms only, with or without credit cards;
  - the accounts you tick, in the order you set;
  - as a vertical list (grouped by bank with subtotals, or flat) or side by side as tiles;
  - with an optional total of your own money (credit limits are never counted).

  Wallets also show their returns this month.
- **Account balance** keeps bank accounts, credit cards and investment wallets apart. It shows:
  - your own label for the account;
  - the bank or platform and its last digits;
  - the balance, and where it comes from;
  - this month's money in and out with the last movement, or, for a wallet, money put in,
    returns, invested and taken out.
- **Passcodes (OTP)** for a shared family screen. It shows:
  - the latest one-time passcode in very large type, grouped for reading across a room
    (`639 204`);
  - its sender and how long ago it arrived;
  - the full message with the code highlighted.

  The card pulses when a new code arrives and refreshes every 15 seconds. A code leaves the big
  display after a time you choose (10 minutes by default), and a few earlier codes are listed
  underneath. It can be limited to certain senders. It needs **Settings → Show one-time passcodes
  on screens**, and an Organizer key created with "include passcodes". The admin console's
  **Check keys** says whether the key has that.
- **Live feed with a filter.** It can show only messages containing words you choose (e.g.
  `OTP`, a sender, a shop), only one kind (passcodes, payments, bills…), or both. It can also show
  each message's text under its sender.
- **Each widget is controlled separately.** Every widget has its own refresh interval
  (15 s – 1 h, or manual), plus refresh-now and pause/resume buttons and a countdown line. It
  marks itself amber when its data is stale and shows its last good data, dimmed, if a refresh
  fails.
- **Multi-tenant.** Every family gets its own dashboard at `/t/<address>` with its own keys, PIN,
  manager code and boards. The tenant at `/` is the default one, `home`.
- **Several boards per tenant**, for example one for the kitchen TV and one for the hall tablet.
  Each screen remembers which board it shows; `?board=<id>` picks one.

## Who can do what

| Role | How | Can |
|---|---|---|
| Screen | Tenant PIN (4–8 digits) | View that tenant's boards. Refresh or pause widgets on that screen. |
| Manager | Tenant manager code (8+ characters) | Edit boards; change the tenant's API keys, PIN, manager code and name; choose whether passcodes are shown. Unlocks for 12 hours on one device. |
| Administrator | `ADMIN_PASSWORD` at `/admin` | Create, disable or delete tenants. Reset PINs or manager codes, sign screens out, clear lock-outs, open or close sign-up. |
| CI | `BOOTSTRAP_TOKEN` | Set a tenant's API keys (how this repo's secrets reach the `home` tenant). |

## Security

- API keys are stored encrypted (AES-256-GCM, `MASTER_KEY`). They are only ever sent to their own
  API and never reach a browser.
- PINs and manager codes are stored as PBKDF2 hashes.
- Sessions are HMAC-signed, HttpOnly, Secure, SameSite cookies.
- Wrong PINs lock out: 5 tries per device locks that device for 15 minutes, and 30 tries per hour
  locks the tenant for an hour. The manager code and admin password have similar limits.
- State-changing requests must come from the site's own origin.
- A strict Content-Security-Policy is set, and all data is inserted as text.
- Only listed endpoints and parameters are passed upstream, and the Organizer email is removed.
- One-time passcodes are hidden by default: screens see that a passcode arrived, not its code or
  text. A manager can turn on **Show one-time passcodes on screens** in Settings. The Organizer
  only sends codes if its API key was created with "include passcodes".

## Layout

```
src/worker.js     routes, sessions, roles, data proxy
src/store.js      Durable Object (SQLite): tenants, boards, lock-outs, settings
src/sources.js    the two APIs: allowed endpoints/params, sanitising
src/crypto.js     PBKDF2, HMAC, AES-GCM helpers
src/mock.js       made-up data for local development (MOCK=1)
public/           the app (plain JS modules, no build step)
docs/             the two APIs as the dashboard uses them
```

## Run locally

```bash
cp .dev.vars.example .dev.vars   # fill MASTER_KEY; MOCK=1 serves made-up data
npm install
npm run dev                      # http://127.0.0.1:8787
```

## Deploying

```bash
npx wrangler deploy
# once: the Worker's secrets
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET     # any long random string
npx wrangler secret put MASTER_KEY         # 32 random bytes, base64
npx wrangler secret put BOOTSTRAP_TOKEN    # same value as the GitHub secret below
```

Then:

1. Open `/admin`, sign in, and create the tenant `home`. Note the PIN and manager code it shows.
2. On the repository's `api` environment, set:
   - the `BOOTSTRAP_TOKEN` secret;
   - the `DASHBOARD_URL` variable (the Worker URL).
3. Run **Actions → Sync API keys to the dashboard**. It sends `ORGANIZER_API_KEY` and
   `MEALS_API_KEY` to `home`. Run it again whenever a key is rotated.

## Pipeline

`.github/workflows/deploy.yml` runs on every pull request and every push to `main`:

1. **check**: a syntax check and a dry-run build. Runs on pull requests too.
2. **deploy** (`main` only): `wrangler deploy` to Cloudflare, served at `homedash.otp1.app` as a
   Custom Domain on the `otp1.app` zone.
3. **smoke test**: the live site must answer on `/` and `/api/config`, and must refuse
   `/api/session` without a PIN.

It needs these on the repository's `api` environment:

| Name | Kind | Value |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | secret | A token from the "Edit Cloudflare Workers" template, for this account and the `otp1.app` zone |
| `CLOUDFLARE_ACCOUNT_ID` | variable | `f790e689d57166c421f2dbb3383e0b43` |
| `BOOTSTRAP_TOKEN` | secret | The Worker's bootstrap token (used by the key-sync workflow) |
| `DASHBOARD_URL` | variable | `https://homedash.otp1.app` |

Durable Object migrations in `wrangler.jsonc` are applied by the deploy itself. Worker secrets
are not touched by deploys.

Changing `MASTER_KEY` makes the stored API keys unreadable; sync or re-enter them afterwards.
Changing `SESSION_SECRET` signs every screen out.

## On a TV or tablet

Open the URL, enter the PIN, and press **F** (or the full-screen button). Screens are built to
run unattended:
- the pointer and controls hide after 8 seconds without input;
- the screen is kept awake where the browser allows;
- refreshing pauses while the tab is hidden;
- after a network drop, everything refreshes;
- the page reloads once a night at about 04:00.

**R** refreshes every widget. On a tablet, "Add to Home Screen" opens the dashboard full-screen.
