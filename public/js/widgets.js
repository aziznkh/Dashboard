// The widget catalog: what can be put on a board, where its data comes from, which settings it
// takes and how it draws. Every widget reads one endpoint through /api/data/<source>/<endpoint>.

import { h, icon, num, money, compact, ago, shortTime, dayLabel, pick, parseTime, dirFor } from "./core.js";

const PERIODS = [
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "last_month", label: "Last month" },
  { value: "year", label: "This year" },
  { value: "all", label: "All time" },
];
const PERIOD_PARAM = { name: "period", label: "Period", type: "select", options: PERIODS, default: "month" };
const LIMIT = (def, max) => ({ name: "limit", label: "How many", type: "number", min: 1, max: max || 50, default: def });
const WEEKDAYS_AR = ["السبت", "الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة"];

// --- drawing helpers --------------------------------------------------------------------------

const auto = (text, cls) => {
  const t = text === null || text === undefined ? "" : String(text);
  return h("span", { class: cls || "", dir: dirFor(t) || "auto", text: t });
};

function empty(text) {
  return h("div", { class: "empty" }, text || "Nothing to show.");
}

function tiles(items) {
  return h(
    "div",
    { class: "tiles" },
    items.map((t) =>
      h(
        "div",
        { class: "tile" + (t.tone ? " tone-" + t.tone : ""), dir: dirFor(t.value, dirFor(t.label, "ltr")) },
        h("div", { class: "tile-label", text: t.label }),
        h("div", { class: "tile-value" }, t.icon ? icon(t.icon, "tile-icon") : null, auto(t.value)),
        t.sub ? h("div", { class: "tile-sub" }, auto(t.sub)) : null
      )
    )
  );
}

function row(main, sub, right, opts) {
  opts = opts || {};
  return h(
    "li",
    { class: "row" + (opts.cls ? " " + opts.cls : ""), dir: dirFor(main, dirFor(sub, "ltr")) },
    opts.lead || null,
    h("div", { class: "row-main" }, h("div", { class: "row-title" }, auto(main)), sub ? h("div", { class: "row-sub" }, auto(sub)) : null),
    right !== undefined && right !== null ? h("div", { class: "row-right" + (opts.rightCls ? " " + opts.rightCls : "") }, right instanceof Node ? right : auto(right)) : null
  );
}

const list = (rows) => h("ul", { class: "rows" }, rows);

/** Horizontal bar list: one series, value printed at the tip. */
function bars(items, fmt, opts) {
  opts = opts || {};
  const max = Math.max.apply(null, items.map((i) => Number(i.value) || 0).concat([0])) || 1;
  return h(
    "div",
    { class: "bars" + (opts.cls ? " " + opts.cls : "") },
    items.map((i) => {
      const pct = Math.max(0, (Number(i.value) || 0) / max) * 100;
      return h(
        "div",
        { class: "bar-row" + (i.highlight ? " highlight" : ""), title: i.label + ": " + fmt(i.value), tabindex: "0", dir: dirFor(i.label, "ltr") },
        h("div", { class: "bar-label" }, auto(i.label)),
        h("div", { class: "bar-track" }, h("div", { class: "bar-fill", style: { width: pct.toFixed(1) + "%" } })),
        h("div", { class: "bar-value", text: fmt(i.value) })
      );
    })
  );
}

function meter(share, tone) {
  const pct = Math.max(0, Math.min(1, Number(share) || 0)) * 100;
  return h("div", { class: "meter" + (tone ? " tone-" + tone : ""), role: "meter", "aria-valuenow": Math.round(pct), "aria-valuemin": 0, "aria-valuemax": 100 }, h("div", { class: "meter-fill", style: { width: pct.toFixed(1) + "%" } }));
}

/** Status pill: icon + label, never colour alone. */
function badge(label, tone, iconName) {
  return h("span", { class: "badge tone-" + (tone || "neutral") }, iconName ? icon(iconName) : null, label);
}

function dirAmount(direction, value, currency) {
  const out = direction === "out";
  return h("span", { class: "amount " + (out ? "out" : "in") }, icon(out ? "arrowOut" : "arrowIn"), (out ? "−" : "+") + money(value, currency));
}

// Bank accounts, credit cards and investment wallets are different things in the Organizer: a
// wallet sits on an investment platform and its cash is counted forward from what you entered.
const KIND_GROUP = { bank: "Bank accounts", credit: "Credit cards", wallet: "Investment wallets" };
const ACCOUNT_TYPES = { current: "Current account", savings: "Savings account", prepaid: "Prepaid card", wallet: "Wallet", investment: "Investment" };
const KIND_LABEL = {
  bank: (a) => ACCOUNT_TYPES[a.type] || "Bank account",
  credit: () => "Credit card",
  wallet: () => "Investment wallet",
};
function accountKind(bank, a) {
  if ((bank && bank.type === "investment_platform") || a.type === "investment" || a.type === "wallet") return "wallet";
  if (a.is_credit_card) return "credit";
  return "bank";
}

// Feed event kinds: how they read, and extra words a filter may match them by.
const FEED_LABEL = { transaction: "Payment", passcode: "Passcode", declined: "Declined", security: "Security", bill: "Bill", deadline: "Deadline", advert: "Advert", needs_action: "Action", information: "Info", not_sorted_yet: "New" };
const FEED_ALIASES = {
  passcode: "passcode otp code verification رمز تحقق كلمة مرور",
  transaction: "payment transaction purchase",
  declined: "declined payment",
  bill: "bill invoice فاتورة",
  security: "security alert",
};

const LAST_CODE = {};

/** "482913" → "482 913", "12345678" → "1234 5678": easier to read from across a room. */
function groupDigits(code) {
  const c = String(code || "");
  if (!/^\d+$/.test(c)) return c;
  if (c.length === 6) return c.slice(0, 3) + " " + c.slice(3);
  if (c.length === 8) return c.slice(0, 4) + " " + c.slice(4);
  return c;
}

/** The message with its code marked, built from text nodes (never HTML). */
function highlightCode(text, code) {
  const box = h("div", { class: "otp-text", dir: dirFor(text, "ltr") });
  const i = code ? String(text).indexOf(code) : -1;
  if (i < 0) {
    box.textContent = text;
    return box;
  }
  box.appendChild(document.createTextNode(text.slice(0, i)));
  box.appendChild(h("mark", { class: "otp-mark", text: code }));
  box.appendChild(document.createTextNode(text.slice(i + code.length)));
  return box;
}

/** Lower-case, without Arabic diacritics and with one form of alef / yaa / taa marbuta. */
function norm(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[ً-ْـ]/g, "")
    .replace(/[إأآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .trim();
}

/** "Banks & balances" and "Investment wallets": one widget, two starting points. */
function balancesWidget(opts) {
  return {
    group: "Organizer",
    source: "organizer",
    endpoint: "banks",
    title: opts.title,
    description: opts.description,
    size: opts.size,
    refresh: 600,
    params: [
      {
        name: "show",
        label: "Show",
        type: "select",
        local: true,
        options: [
          { value: "all", label: "Everything: banks and investment platforms" },
          { value: "banks", label: "Banks only (accounts and cards)" },
          { value: "platforms", label: "Investment platforms only (wallets)" },
        ],
        default: opts.show,
      },
      { name: "cards", label: "Credit cards", type: "select", local: true, options: [{ value: "yes", label: "Include" }, { value: "no", label: "Leave out" }], default: "yes" },
      {
        name: "pick",
        label: "Accounts to show, in order",
        type: "picklist",
        local: true,
        endpoint: "/api/data/organizer/banks",
        hint: "Tick the accounts to show and order them with the arrows. Tick none to show every account that matches “Show”.",
        options: (res) => {
          const out = [];
          (res.data || []).forEach((bank) =>
            (bank.accounts || []).forEach((acc) => {
              const kind = accountKind(bank, acc);
              out.push({ value: String(acc.id), group: KIND_GROUP[kind], label: acc.name + " — " + bank.name + (acc.numbers && acc.numbers[0] ? " (•• " + acc.numbers[0].last_digits + ")" : "") });
            })
          );
          const order = [KIND_GROUP.bank, KIND_GROUP.credit, KIND_GROUP.wallet];
          return out.sort((x, y) => order.indexOf(x.group) - order.indexOf(y.group));
        },
      },
      {
        name: "layout",
        label: "Layout",
        type: "select",
        local: true,
        options: [{ value: "vertical", label: "Vertical: a list" }, { value: "horizontal", label: "Horizontal: side by side" }],
        default: opts.layout,
      },
      { name: "grouping", label: "In a vertical list", type: "select", local: true, options: [{ value: "bank", label: "Group by bank, with subtotals" }, { value: "flat", label: "One list, in the order chosen" }], default: "bank" },
      { name: "total", label: "Total at the top", type: "select", local: true, options: [{ value: "yes", label: "Show" }, { value: "no", label: "Hide" }], default: "yes" },
    ],
    /** Wallet returns this month, when wallets may be shown. */
    extra(w) {
      const show = (w.params && w.params.show) || opts.show;
      return show === "banks" ? [] : ["/api/data/organizer/investments?period=month"];
    },
    render(el, res, cfg) {
      const p = cfg.params || {};
      const show = p.show || opts.show;
      let items = [];
      (res.data || []).forEach((bank) => (bank.accounts || []).forEach((acc) => items.push({ acc, bank, kind: accountKind(bank, acc) })));
      if (show === "banks") items = items.filter((x) => x.kind !== "wallet");
      if (show === "platforms") items = items.filter((x) => x.kind === "wallet");
      if (p.cards === "no") items = items.filter((x) => x.kind !== "credit");
      const pick = Array.isArray(p.pick) ? p.pick : [];
      if (pick.length) items = pick.map((id) => items.filter((x) => String(x.acc.id) === String(id))[0]).filter(Boolean);
      if (!items.length) return el.appendChild(empty(pick.length ? "None of the chosen accounts match “Show”. Check this widget's settings." : "No accounts to show."));

      const returns = {};
      const inv = res.extra && res.extra[0];
      if (inv && Array.isArray(inv.data)) inv.data.forEach((x) => (returns[String(x.id)] = x.in_period ? x.in_period.returns : null));

      // Own money only: credit-card limits are not money you have.
      const own = items.filter((x) => x.kind !== "credit");
      const known = own.filter((x) => x.acc.balance !== null && x.acc.balance !== undefined);
      if (p.total !== "no" && own.length) {
        const sum = known.reduce((t, x) => t + (Number(x.acc.balance) || 0), 0);
        el.appendChild(
          h("div", { class: "hero-line" }, h("span", { class: "hero-num", text: money(sum, "SAR") }), h("span", { class: "hero-cap", text: (show === "platforms" ? "in wallets" : "total") + (known.length < own.length ? " · " + (own.length - known.length) + " without a balance" : "") }))
        );
      }

      const balanceText = (x) => (x.acc.balance === null || x.acc.balance === undefined ? "No balance yet" : money(x.acc.balance, x.acc.currency));
      const detail = (x) => {
        if (x.kind === "credit") return "available credit" + (x.acc.left_to_pay_on_statement ? " · " + money(x.acc.left_to_pay_on_statement, x.acc.currency) + " to pay" : "");
        if (x.kind === "wallet" && returns[String(x.acc.id)]) return "returns this month " + money(returns[String(x.acc.id)], x.acc.currency);
        return null;
      };
      const digits = (x) => (x.acc.numbers && x.acc.numbers[0] ? "•• " + x.acc.numbers[0].last_digits : null);

      if (p.layout === "horizontal") {
        el.appendChild(
          h(
            "div",
            { class: "acct-tiles" },
            items.map((x) =>
              h(
                "div",
                { class: "acct-tile kind-" + x.kind, dir: dirFor(x.acc.name, "ltr") },
                h("div", { class: "acct-tile-type", text: KIND_LABEL[x.kind](x.acc) + (x.acc.usage === "business" ? " · business" : "") }),
                h("div", { class: "acct-tile-name" }, auto(x.acc.name)),
                h("div", { class: "acct-tile-bank" }, auto([x.bank.name, digits(x)].filter(Boolean).join(" · "))),
                h("div", { class: "acct-tile-balance" + (x.acc.balance === null || x.acc.balance === undefined ? " muted" : Number(x.acc.balance) < 0 ? " negative" : "") }, h("bdi", { dir: "ltr", text: balanceText(x) })),
                detail(x) ? h("div", { class: "acct-tile-detail" }, h("bdi", { dir: "ltr", text: detail(x) })) : null
              )
            )
          )
        );
        return;
      }

      const rowOf = (x, withBank) =>
        row(x.acc.name, [withBank ? x.bank.name : null, digits(x), KIND_LABEL[x.kind](x.acc), detail(x)].filter(Boolean).join(" · "), balanceText(x), {
          rightCls: "num" + (x.acc.balance === null || x.acc.balance === undefined ? " muted" : ""),
        });
      if (p.grouping === "flat") {
        el.appendChild(list(items.map((x) => rowOf(x, true))));
        return;
      }
      // Grouped by bank, banks in the order their first account appears.
      const groups = [];
      items.forEach((x) => {
        let g = groups.filter((y) => y.bank === x.bank)[0];
        if (!g) groups.push((g = { bank: x.bank, items: [] }));
        g.items.push(x);
      });
      el.appendChild(
        h(
          "div",
          { class: "groups" },
          groups.map((g) => {
            const sub = g.items.filter((x) => x.kind !== "credit" && x.acc.balance !== null && x.acc.balance !== undefined).reduce((t, x) => t + (Number(x.acc.balance) || 0), 0);
            return h(
              "section",
              { class: "group", dir: dirFor(g.bank.name, "ltr") },
              h("div", { class: "group-head" }, auto(g.bank.name + (g.bank.type === "investment_platform" ? " · investment platform" : ""), "group-title"), h("span", { class: "group-total", text: money(sub, "SAR") })),
              list(g.items.map((x) => rowOf(x, false)))
            );
          })
        )
      );
    },
  };
}

function picked(cfg, def) {
  const f = cfg.fields;
  return Array.isArray(f) && f.length ? f : def.fields.filter((x) => x.default !== false).map((x) => x.key);
}

// --- the catalog ----------------------------------------------------------------------------

export const CATALOG = {
  // ---------------------------------------------------------------- local
  clock: {
    group: "General",
    title: "Clock",
    description: "Time and date, Gregorian and Hijri. Needs no connection.",
    local: true,
    size: [1, 1],
    refresh: 0,
    params: [{ name: "seconds", label: "Show seconds", type: "select", options: [{ value: "no", label: "No" }, { value: "yes", label: "Yes" }], default: "no" }],
    render(el, _data, cfg) {
      const time = h("div", { class: "clock-time" });
      const date = h("div", { class: "clock-date" });
      const hijri = h("div", { class: "clock-hijri", dir: "auto" });
      const tick = () => {
        const d = new Date();
        time.textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: cfg.params.seconds === "yes" ? "2-digit" : undefined });
        date.textContent = d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", year: "numeric" });
        try {
          hijri.textContent = d.toLocaleDateString("ar-SA-u-ca-islamic-umalqura", { day: "numeric", month: "long", year: "numeric" });
        } catch (e) {
          hijri.textContent = "";
        }
      };
      tick();
      const timer = setInterval(tick, 1000);
      el.appendChild(h("div", { class: "clock" }, time, date, hijri));
      return () => clearInterval(timer);
    },
  },

  weather: {
    group: "General",
    source: "weather",
    endpoint: "current",
    title: "Weather",
    description: "Weather and temperature right now in a city you pick, with today's high and low. Data from Open-Meteo, no key needed.",
    size: [1, 1],
    refresh: 900,
    configure: true,
    titleParam: "cityName",
    params: [
      { name: "city", label: "City", type: "city", local: true },
      { name: "latitude", type: "hidden", default: "24.6877" },
      { name: "longitude", type: "hidden", default: "46.7219" },
      { name: "units", label: "Units", type: "select", options: [{ value: "metric", label: "°C, km/h" }, { value: "imperial", label: "°F, mph" }], default: "metric" },
    ],
    defaults: { cityName: "Riyadh, SA" },
    render(el, d) {
      const c = d.current;
      if (!c) return el.appendChild(empty("No weather for this place."));
      const units = d.current_units || {};
      const day = d.daily || {};
      const w = weatherInfo(c.weather_code, c.is_day);
      const deg = (v) => (v === null || v === undefined ? "—" : Math.round(v) + "°");
      const first = (a) => (Array.isArray(a) && a.length ? a[0] : null);
      const rain = first(day.precipitation_probability_max);
      const asOf = c.time ? String(c.time).slice(11, 16) : "";
      el.appendChild(
        h(
          "div",
          { class: "weather" },
          h("div", { class: "weather-main" }, icon(w.icon, "weather-icon"), h("span", { class: "weather-temp", text: deg(c.temperature_2m) }), h("span", { class: "weather-unit", text: (units.temperature_2m || "°C").replace("°", "") })),
          h("div", { class: "weather-desc", text: w.label }),
          h("div", { class: "weather-meta", text: "Feels " + deg(c.apparent_temperature) + " · H " + deg(first(day.temperature_2m_max)) + " · L " + deg(first(day.temperature_2m_min)) }),
          h(
            "div",
            { class: "weather-meta" },
            h("span", { title: "Humidity" }, icon("drop"), (c.relative_humidity_2m === undefined ? "—" : c.relative_humidity_2m) + "%"),
            h("span", { title: "Wind" }, icon("wind"), (c.wind_speed_10m === undefined ? "—" : Math.round(c.wind_speed_10m)) + " " + String(units.wind_speed_10m || "km/h").replace("mp/h", "mph")),
            rain !== null ? h("span", { title: "Chance of rain today" }, icon("rain"), rain + "%") : null
          ),
          h("div", { class: "foot-note", text: (asOf ? "As of " + asOf + " local · " : "") + "Open-Meteo" })
        )
      );
    },
  },

  // ---------------------------------------------------------------- organizer
  "org.summary": {
    group: "Organizer",
    source: "organizer",
    endpoint: "summary",
    title: "Money this period",
    description: "Money in, out, net, cash in personal accounts and what needs you. Pick the figures you want.",
    size: [4, 1],
    refresh: 300,
    params: [PERIOD_PARAM],
    fields: [
      { key: "money_in", label: "Money in" },
      { key: "money_out", label: "Money out" },
      { key: "net", label: "Net" },
      { key: "cash_in_personal_accounts", label: "Cash in personal accounts" },
      { key: "between_your_accounts", label: "Moved between your accounts", default: false },
      { key: "needs_you", label: "Needs you" },
      { key: "due_next_14_days", label: "Due in the next 14 days", default: false },
    ],
    render(el, res, cfg, def) {
      const d = res.data || {};
      const c = d.currency || "SAR";
      const all = {
        money_in: { label: "Money in", value: money(d.money_in, c), icon: "arrowIn" },
        money_out: { label: "Money out", value: money(d.money_out, c), icon: "arrowOut" },
        net: { label: "Net", value: (d.net > 0 ? "+" : "") + money(d.net, c), tone: d.net < 0 ? "critical" : "good" },
        cash_in_personal_accounts: { label: "Cash in personal accounts", value: money(d.cash_in_personal_accounts, c) },
        between_your_accounts: { label: "Between your accounts", value: money(d.between_your_accounts, c) },
        needs_you: { label: "Needs you", value: num(d.needs_you), tone: d.needs_you > 0 ? "warning" : null, icon: d.needs_you > 0 ? "alert" : null },
        due_next_14_days: { label: "Due in 14 days", value: num(d.due_next_14_days) },
      };
      el.appendChild(tiles(picked(cfg, def).filter((k) => all[k]).map((k) => all[k])));
      if (d.period) el.appendChild(h("div", { class: "foot-note", text: d.period.from + " → " + d.period.to }));
    },
  },
  "org.banks": balancesWidget({
    title: "Banks & balances",
    description: "Balances of the accounts you choose, in the order you choose: banks, cards, investment wallets or all of them, as a list or side by side.",
    show: "all",
    layout: "vertical",
    size: [2, 2],
  }),
  "org.wallets": balancesWidget({
    title: "Investment wallets",
    description: "Cash in your investment wallets, kept apart from the banks, with this month's returns. Choose which wallets and their order.",
    show: "platforms",
    layout: "horizontal",
    size: [2, 1],
  }),
  "org.accounts": {
    group: "Organizer",
    source: "organizer",
    endpoint: "accounts",
    title: "Accounts",
    description: "Every account and card with its balance.",
    size: [2, 2],
    refresh: 600,
    params: [{ name: "cards", label: "Include credit cards", type: "select", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], default: "yes" }],
    render(el, res, cfg) {
      let rows = res.data || [];
      if (cfg.params.cards === "no") rows = rows.filter((a) => !a.is_credit_card);
      if (!rows.length) return el.appendChild(empty("No accounts."));
      el.appendChild(list(rows.map((a) => row(a.name, (a.bank ? a.bank.name : "") + (a.is_credit_card ? " · card" : ""), a.balance === null ? "—" : money(a.balance, a.currency), { rightCls: "num" }))));
    },
  },
  "org.account": {
    group: "Organizer",
    source: "organizer",
    endpoint: "banks",
    title: "Account balance",
    description: "One bank account, credit card or investment wallet you pick from a list: its balance under your own label, and this month's activity.",
    size: [1, 2],
    refresh: 600,
    configure: true,
    titleParam: "accountName",
    params: [
      {
        name: "account",
        label: "Account",
        type: "remote",
        local: true,
        endpoint: "/api/data/organizer/banks",
        // Grouped so bank accounts, cards and investment wallets are told apart.
        options: (res) => {
          const out = [];
          (res.data || []).forEach((bank) =>
            (bank.accounts || []).forEach((a) => {
              const kind = accountKind(bank, a);
              out.push({
                value: a.id,
                group: KIND_GROUP[kind],
                label: a.name + " — " + bank.name + (a.numbers && a.numbers[0] ? " (•• " + a.numbers[0].last_digits + ")" : "") + (a.usage === "business" ? " · business" : ""),
                name: a.name,
                extra: { accountKind: kind },
              });
            })
          );
          const order = [KIND_GROUP.bank, KIND_GROUP.credit, KIND_GROUP.wallet];
          return out.sort((x, y) => order.indexOf(x.group) - order.indexOf(y.group));
        },
      },
    ],
    /** This month's movements for a bank account or card; the wallet's figures for a wallet. */
    extra(w) {
      const id = w.params && w.params.account;
      if (!id) return [];
      if (w.params.accountKind === "wallet") return ["/api/data/organizer/investments?period=month"];
      return ["/api/data/organizer/transactions?period=month&limit=500&account=" + encodeURIComponent(id)];
    },
    render(el, res, cfg) {
      const id = cfg.params.account;
      if (!id) return el.appendChild(empty("Pick an account in this widget's settings."));
      let a = null;
      let bank = null;
      (res.data || []).forEach((b) =>
        (b.accounts || []).forEach((x) => {
          if (String(x.id) === String(id)) {
            a = x;
            bank = b;
          }
        })
      );
      if (!a) return el.appendChild(empty("That account isn't in the Organizer any more. Pick another in settings."));
      const kind = accountKind(bank, a);
      const extra = (res.extra && res.extra[0]) || null;
      const cur = a.currency || "SAR";
      const digits = a.numbers && a.numbers[0] ? "•• " + a.numbers[0].last_digits : null;

      // What it is: its type, and business accounts marked as such.
      el.appendChild(h("div", { class: "acct-tags" }, badge(KIND_LABEL[kind](a), "neutral"), a.usage === "business" ? badge("Business", "warning") : null));
      // Your own label, then the bank or platform and the number it answers to.
      el.appendChild(h("div", { class: "acct-name", dir: dirFor(a.name, "ltr") }, auto(a.name)));
      el.appendChild(h("div", { class: "big-label" }, auto([bank ? bank.name : null, digits].filter(Boolean).join(" · "))));

      const caption = kind === "credit" ? "Available credit" : kind === "wallet" ? "Cash in the wallet" : "Balance";
      el.appendChild(h("div", { class: "big-label acct-caption", text: caption }));
      if (a.balance === null || a.balance === undefined) {
        el.appendChild(h("div", { class: "big-num muted", text: "No balance yet" }));
        el.appendChild(
          h("div", {
            class: "foot-note",
            text: kind === "wallet"
              ? "Enter the wallet's cash in the Organizer and it is counted forward from there."
              : "The Organizer shows a balance once a bank SMS states one, or after you enter an opening balance for this account.",
          })
        );
      } else {
        el.appendChild(h("div", { class: "big-num" + (Number(a.balance) < 0 ? " negative" : "") }, auto(money(a.balance, cur))));
      }
      if (kind === "credit" && a.left_to_pay_on_statement) el.appendChild(h("div", { class: "big-extra" }, badge(money(a.left_to_pay_on_statement, cur) + " left to pay", "serious", "alert")));

      // This month.
      if (extra && extra.error) {
        el.appendChild(h("div", { class: "foot-note", text: "This month's activity couldn't load: " + extra.error }));
      } else if (extra && kind === "wallet") {
        const wlt = (extra.data || []).filter((x) => String(x.id) === String(id))[0];
        if (wlt && wlt.in_period) {
          const p = wlt.in_period;
          el.appendChild(h("div", { class: "section-title", text: "This month" }));
          el.appendChild(
            list([
              row("Put in", null, money(p.put_in, cur), { rightCls: "num" }),
              row("Returns", null, money(p.returns, cur), { rightCls: "num" }),
              row("Invested", null, money(p.invested, cur), { rightCls: "num" }),
              row("Taken out", null, money(p.taken_out, cur), { rightCls: "num" }),
            ])
          );
        }
      } else if (extra) {
        const moves = (extra.data || []).filter((t) => t.not_counted_because !== "declined");
        let inn = 0;
        let out = 0;
        moves.forEach((t) => {
          if (t.direction === "in") inn += Number(t.amount) || 0;
          else out += Number(t.amount) || 0;
        });
        el.appendChild(h("div", { class: "section-title", text: "This month" }));
        el.appendChild(
          h(
            "div",
            { class: "acct-flow" },
            h("span", { class: "amount in" }, icon("arrowIn"), "+" + money(inn, cur, { compact: true })),
            h("span", { class: "amount out" }, icon("arrowOut"), "−" + money(out, cur, { compact: true })),
            h("span", { class: "muted", text: moves.length + " movement" + (moves.length === 1 ? "" : "s") })
          )
        );
        if (moves[0]) el.appendChild(list([row(moves[0].description || "—", "Last · " + ago(moves[0].at), dirAmount(moves[0].direction, moves[0].amount, moves[0].currency))]));
      }
      const source = a.balance_source === "stated_by_bank" ? "As your bank last stated it" : a.balance_source === "counted_from_your_entry" ? "Counted from the figure you entered" : null;
      if (a.balance !== null && a.balance !== undefined && (source || a.balance_note)) el.appendChild(h("div", { class: "foot-note", title: a.balance_note || "", text: a.balance_note || source }));
    },
  },
  "org.transactions": {
    group: "Organizer",
    source: "organizer",
    endpoint: "transactions",
    title: "Latest transactions",
    description: "Money movements, newest first.",
    size: [2, 2],
    refresh: 120,
    params: [PERIOD_PARAM, { name: "direction", label: "Direction", type: "select", options: [{ value: "", label: "In and out" }, { value: "out", label: "Money out" }, { value: "in", label: "Money in" }], default: "" }, LIMIT(8, 50)],
    render(el, res) {
      const rows = res.data || [];
      if (!rows.length) return el.appendChild(empty("No transactions in this period."));
      el.appendChild(
        list(
          rows.map((t) =>
            row(t.description || "—", [shortTime(t.at), t.category ? t.category.name : null, t.account ? t.account.name : null].filter(Boolean).join(" · "), dirAmount(t.direction, t.amount, t.currency), { cls: t.counted === false ? "muted" : "" })
          )
        )
      );
    },
  },
  "org.spending": {
    group: "Organizer",
    source: "organizer",
    endpoint: "spending",
    title: "Spending by category",
    description: "Money out by category for a period, largest first.",
    size: [2, 2],
    refresh: 600,
    params: [PERIOD_PARAM, { name: "top", label: "Categories shown", type: "number", min: 3, max: 20, default: 7, local: true }],
    render(el, res, cfg) {
      const groups = (res.data || []).slice().sort((a, b) => b.total - a.total);
      if (!groups.length) return el.appendChild(empty("No spending in this period."));
      const top = Number(cfg.params.top) || 7;
      const shown = groups.slice(0, top).map((g) => ({ label: g.name || g.category, value: g.total }));
      const rest = groups.slice(top).reduce((s, g) => s + (Number(g.total) || 0), 0);
      if (rest > 0) shown.push({ label: "Other", value: rest });
      const meta = res.meta || {};
      el.appendChild(h("div", { class: "hero-line" }, h("span", { class: "hero-num", text: money(meta.total, meta.currency) }), h("span", { class: "hero-cap", text: "spent" })));
      el.appendChild(bars(shown, (v) => money(v, meta.currency, { compact: true })));
    },
  },
  "org.loans": {
    group: "Organizer",
    source: "organizer",
    endpoint: "loans",
    title: "Loans",
    description: "What's left on each loan, how much is paid off and the next payment.",
    size: [2, 1],
    refresh: 3600,
    render(el, res) {
      const loans = (res.data || []).filter((l) => l.status !== "closed");
      if (!loans.length) return el.appendChild(empty("No open loans."));
      el.appendChild(
        h(
          "div",
          { class: "loans" },
          loans.map((l) => {
            const next = l.next_payment_expected ? dayLabel(l.next_payment_expected) : null;
            return h(
              "div",
              { class: "loan" },
              h("div", { class: "loan-head" }, auto(l.name, "loan-name"), h("span", { class: "num", text: money(l.left_to_pay, l.currency) + " left" })),
              meter(l.paid_off_share, "good"),
              h(
                "div",
                { class: "loan-foot" },
                h("span", { text: l.paid_off_share === null ? "" : Math.round(l.paid_off_share * 100) + "% paid" }),
                next ? (l.next_payment_late ? badge("Payment late · " + money(l.usual_payment, l.currency), "critical", "alert") : h("span", { text: "Next " + money(l.usual_payment, l.currency) + " · " + next.date })) : null
              )
            );
          })
        )
      );
    },
  },
  "org.investments": {
    group: "Organizer",
    source: "organizer",
    endpoint: "investments",
    title: "Investments",
    description: "Each investment wallet: cash, money put in and returns this period.",
    size: [2, 1],
    refresh: 3600,
    params: [PERIOD_PARAM],
    render(el, res) {
      const w = res.data || [];
      if (!w.length) return el.appendChild(empty("No investment wallets."));
      el.appendChild(list(w.map((x) => row(x.name, [x.platform, x.in_period && x.in_period.returns ? "returns " + money(x.in_period.returns, x.currency) : null].filter(Boolean).join(" · "), money(x.cash, x.currency), { rightCls: "num" }))));
    },
  },
  "org.needs": {
    group: "Organizer",
    source: "organizer",
    endpoint: "needs",
    title: "Needs attention",
    description: "Overdue items, deadlines, cards to pay and messages waiting for you.",
    size: [2, 2],
    refresh: 300,
    params: [Object.assign(LIMIT(8, 30), { local: true })],
    render(el, res, cfg) {
      const items = (res.data || []).slice(0, Number(cfg.params.limit) || 8);
      if (!items.length) return el.appendChild(h("div", { class: "empty good" }, icon("check"), " All clear."));
      const tone = { overdue: ["Overdue", "critical", "alert"], deadline: ["Deadline", "warning", "clock"], credit_card_to_pay: ["Card to pay", "serious", "alert"], message: ["Message", "neutral", null] };
      el.appendChild(
        list(
          items.map((n) => {
            const t = tone[n.type] || tone.message;
            const title = n.type === "credit_card_to_pay" ? (n.account ? n.account.name : "Credit card") + " · " + money(n.left_to_pay) : n.task || n.text || n.sender;
            const sub = n.deadline ? dayLabel(n.deadline).date + " · " + dayLabel(n.deadline).rel : n.sender || "";
            return row(title, sub, badge(t[0], t[1], t[2]));
          })
        )
      );
    },
  },
  "org.upcoming": {
    group: "Organizer",
    source: "organizer",
    endpoint: "upcoming",
    title: "Coming up",
    description: "Deadlines and loan payments in the next days.",
    size: [2, 2],
    refresh: 1800,
    params: [{ name: "days", label: "Days ahead", type: "number", min: 1, max: 366, default: 30 }],
    render(el, res) {
      const items = res.data || [];
      if (!items.length) return el.appendChild(empty("Nothing due."));
      el.appendChild(
        list(
          items.map((i) => {
            const d = dayLabel(i.date);
            return row(i.type === "loan_payment" ? (i.loan ? i.loan.name : "Loan") + " payment" : i.task || i.sender || "Deadline", d.date + " · " + d.rel, i.amount ? money(i.amount) : "", {
              lead: h("div", { class: "date-chip" + (d.days <= 3 ? " soon" : "") }, h("b", { text: String(new Date(parseTime(i.date)).getDate()) }), h("small", { text: new Date(parseTime(i.date)).toLocaleDateString([], { month: "short" }) })),
              rightCls: "num",
            });
          })
        )
      );
    },
  },
  "org.messages": {
    group: "Organizer",
    source: "organizer",
    endpoint: "messages",
    title: "Messages",
    description: "Your sorted SMS (passcodes are never shown on the dashboard).",
    size: [2, 2],
    refresh: 300,
    params: [{ name: "kind", label: "Kind", type: "select", options: [{ value: "", label: "All" }, { value: "needs_action", label: "Needs action" }, { value: "information", label: "Information" }, { value: "advert", label: "Adverts" }], default: "needs_action" }, LIMIT(8, 50)],
    render(el, res) {
      const items = res.data || [];
      if (!items.length) return el.appendChild(empty("No messages."));
      el.appendChild(list(items.map((m) => row(m.text || m.task || "", [m.sender, ago(m.at), m.category_name].filter(Boolean).join(" · "), m.deadline ? badge(dayLabel(m.deadline).rel, "warning", "clock") : null, { cls: "wrap" }))));
    },
  },
  "org.passcodes": {
    group: "Organizer",
    source: "organizer",
    endpoint: "passcodes",
    title: "Passcodes (OTP)",
    description: "The latest one-time passcode in big type, with its message and the code highlighted, for a shared family screen. Needs Settings → Show one-time passcodes on screens.",
    size: [2, 1],
    refresh: 15,
    params: [
      { name: "filter", label: "Only from (optional)", type: "text", default: "", local: true, hint: "Senders or words, separated by commas, e.g. AlRajhi, mada. Empty shows every passcode." },
      {
        name: "fresh",
        label: "Show a code big for",
        type: "select",
        local: true,
        options: [{ value: 5, label: "5 minutes" }, { value: 10, label: "10 minutes" }, { value: 15, label: "15 minutes" }, { value: 30, label: "30 minutes" }, { value: 60, label: "1 hour" }],
        default: 10,
      },
      { name: "history", label: "Earlier codes listed under it", type: "number", min: 0, max: 10, default: 3, local: true },
    ],
    query() {
      return { limit: 30 };
    },
    render(el, res, cfg) {
      const p = cfg.params || {};
      const meta = res.meta || {};
      const words = String(p.filter || "").split(/[,،]/).map(norm).filter(Boolean);
      let items = (res.data || []).slice();
      if (words.length) items = items.filter((x) => words.some((w) => norm([x.sender, x.text].join(" ")).indexOf(w) >= 0));
      if (meta.codes_included === false) {
        el.appendChild(
          h("div", { class: "card-error" }, icon("alert"), h("span", { text: "The Organizer key this dashboard uses doesn't include passcodes. In the Organizer, create an API key with “include passcodes” and put it in this dashboard's Settings." }))
        );
      }
      const freshMs = (Number(p.fresh) || 10) * 60000;
      const latest = items[0];
      const age = latest ? Date.now() - parseTime(latest.at) : Infinity;
      if (latest && age <= freshMs) {
        // A new code since the last refresh: make the card pulse so it is noticed across the room.
        const card = el.closest ? el.closest(".card") : null;
        const seen = LAST_CODE[cfg.id];
        LAST_CODE[cfg.id] = latest.id;
        if (card && seen !== undefined && seen !== latest.id) {
          card.classList.remove("otp-new");
          void card.offsetWidth;
          card.classList.add("otp-new");
        }
        const big = h(
          "div",
          { class: "otp-latest" + (age > freshMs * 0.7 ? " ageing" : "") },
          h("div", { class: "otp-head" }, h("span", { class: "otp-sender", dir: dirFor(latest.sender, "ltr"), text: latest.sender || "—" }), h("span", { class: "otp-age", text: ago(latest.at) })),
          latest.code ? h("div", { class: "otp-code", "aria-label": "Passcode " + latest.code.split("").join(" "), text: groupDigits(latest.code) }) : h("div", { class: "otp-code none", text: meta.codes_included === false ? "Hidden" : "No code found" }),
          latest.text ? highlightCode(latest.text, latest.code) : null,
          latest.amount && latest.amount.value ? h("div", { class: "otp-amount", text: "For " + money(latest.amount.value, latest.amount.currency) }) : null
        );
        el.appendChild(big);
      } else {
        LAST_CODE[cfg.id] = latest ? latest.id : null;
        el.appendChild(
          h("div", { class: "otp-idle" }, icon("lock", "otp-idle-icon"), h("div", { text: "No new passcode" }), latest ? h("div", { class: "muted", text: "Last one " + ago(latest.at) + " from " + (latest.sender || "—") }) : null)
        );
      }
      const more = Number(p.history) || 0;
      const earlier = items.slice(latest && age <= freshMs ? 1 : 0, (latest && age <= freshMs ? 1 : 0) + more).filter((x) => Date.now() - parseTime(x.at) < 86400000);
      if (more && earlier.length) {
        el.appendChild(h("div", { class: "section-title", text: "Earlier" }));
        el.appendChild(list(earlier.map((x) => row(x.sender || "—", ago(x.at), x.code ? h("span", { class: "code-chip", text: groupDigits(x.code) }) : null))));
      }
    },
  },
  "org.feed": {
    group: "Organizer",
    source: "organizer",
    endpoint: "feed",
    title: "Live feed",
    description: "The newest SMS events as they arrive. Optionally only those matching words you choose (e.g. OTP, a sender, a shop) or one kind of message.",
    size: [2, 2],
    refresh: 60,
    params: [
      { name: "filter", label: "Only messages containing (optional)", type: "text", default: "", local: true, hint: "Words or senders, separated by commas; any one matches. Empty shows everything. \"OTP\" also finds passcode messages." },
      {
        name: "kind",
        label: "Only this kind (optional)",
        type: "select",
        local: true,
        options: [
          { value: "", label: "Every kind" },
          { value: "passcode", label: "Passcodes (OTP)" },
          { value: "transaction", label: "Payments" },
          { value: "declined", label: "Declined payments" },
          { value: "bill", label: "Bills" },
          { value: "deadline", label: "Deadlines" },
          { value: "security", label: "Security alerts" },
          { value: "needs_action", label: "Needs action" },
          { value: "information", label: "Information" },
          { value: "advert", label: "Adverts" },
        ],
        default: "",
      },
      { name: "text", label: "Show the message text", type: "select", local: true, options: [{ value: "yes", label: "Yes, under the sender" }, { value: "no", label: "No, one line each" }], default: "no" },
      Object.assign(LIMIT(10, 50), { local: true, label: "How many to show" }),
    ],
    /** With a filter, look further back so enough matches are found. */
    query(w) {
      const p = w.params || {};
      const filtering = (p.filter && String(p.filter).trim()) || p.kind;
      return { limit: filtering ? 300 : Math.max(10, Number(p.limit) || 10) };
    },
    render(el, res, cfg) {
      const p = cfg.params || {};
      const words = String(p.filter || "").split(/[,،]/).map(norm).filter(Boolean);
      const limit = Number(p.limit) || 10;
      const withText = p.text === "yes";
      let items = (res.data || []).slice().reverse();
      if (p.kind) items = items.filter((e) => e.type === p.kind);
      if (words.length) {
        items = items.filter((e) => {
          const hay = norm([e.sender, e.text, e.place, e.category, FEED_ALIASES[e.type] || e.type].filter(Boolean).join(" "));
          return words.some((w) => hay.indexOf(w) >= 0);
        });
      }
      const total = items.length;
      items = items.slice(0, limit);
      if (words.length || p.kind) {
        const what = [p.kind ? FEED_LABEL[p.kind] || p.kind : null, words.length ? "“" + String(p.filter).trim() + "”" : null].filter(Boolean).join(" · ");
        el.appendChild(h("div", { class: "filter-note" }, icon("check"), h("span", { dir: "auto", text: "Only " + what + " · " + total + " found" })));
      }
      if (!items.length) return el.appendChild(empty(words.length || p.kind ? "No recent message matches this filter." : "No events yet."));
      el.appendChild(
        list(
          items.map((e) => {
            const right = e.amount ? dirAmount(e.amount.direction, e.amount.value, e.amount.currency) : e.code ? h("span", { class: "code-chip", text: e.code }) : null;
            const hidden = e.type === "passcode" && !e.text;
            const shownHere = res.meta && res.meta.passcodes_shown;
            if (withText) {
              const r = row(e.sender || "—", [FEED_LABEL[e.type] || e.type, ago(e.at)].filter(Boolean).join(" · "), right, { cls: "msg" });
              const body = hidden
                ? shownHere
                  ? "No code: the Organizer key doesn't include passcodes. Create one with “include passcodes” in the Organizer."
                  : "Passcode text hidden. A manager can show passcodes in Settings."
                : e.text || e.place || "";
              if (body) {
                const textEl = !hidden && e.code ? highlightCode(body, e.code) : h("div", { class: "row-text" + (hidden ? " muted" : ""), dir: dirFor(body, "ltr"), text: body });
                textEl.classList.add("row-text");
                r.querySelector(".row-main").appendChild(textEl);
                // An Arabic message reads right to left as a whole row: sender on the right.
                if (!hidden) r.setAttribute("dir", dirFor(body, r.getAttribute("dir") || "ltr"));
              }
              return r;
            }
            const title = e.place || (e.type === "passcode" ? (hidden ? "Passcode received" : e.text) : e.text) || e.sender;
            return row(title, [FEED_LABEL[e.type] || e.type, e.sender, ago(e.at)].filter(Boolean).join(" · "), right);
          })
        )
      );
    },
  },
  "org.me": {
    group: "Organizer",
    source: "organizer",
    endpoint: "me",
    title: "Organizer key",
    description: "Which key the dashboard uses, its scopes and when it expires.",
    size: [1, 1],
    refresh: 3600,
    render(el, res) {
      const d = res.data || {};
      const k = d.key || {};
      el.appendChild(tiles([{ label: "Key", value: k.name || "—", sub: (k.scopes || []).join(", ") + " · " + (k.expires_at ? "expires " + k.expires_at.slice(0, 10) : "never expires") }]));
    },
  },

  // ---------------------------------------------------------------- family meals
  "meals.summary": {
    group: "Family meals",
    source: "meals",
    endpoint: "summary",
    title: "Family at a glance",
    description: "Today's meals, the vote, shopping, the pantry and this month's leader. Pick what to show.",
    size: [4, 1],
    refresh: 300,
    fields: [
      { key: "lunch", label: "Today's meals" },
      { key: "voting", label: "Voting" },
      { key: "shopping", label: "Shopping left" },
      { key: "inventory", label: "Pantry" },
      { key: "leader", label: "Points leader" },
    ],
    render(el, d, cfg, def) {
      const meals = d.today && d.today.meals ? d.today.meals : [];
      const all = {
        lunch: { label: "Today" + (d.today && d.today.day ? " · " + d.today.day : ""), value: meals.length ? meals.map((m) => m.dish || "—").join(" · ") : "No meals planned" },
        voting: { label: "Vote", value: d.voting ? (d.voting.status === "none" ? "No vote" : d.voting.voted + " of " + d.voting.members + " voted") : "—", sub: d.voting && d.voting.status !== "none" ? d.voting.status : null },
        shopping: { label: "Shopping", value: d.shopping ? d.shopping.toBuy + " to buy" : "—", sub: d.shopping ? "of " + d.shopping.total : null },
        inventory: { label: "Pantry", value: d.inventory ? d.inventory.inStock + " in stock" : "—", sub: d.inventory && d.inventory.outOfStock ? d.inventory.outOfStock + " run out" : null, tone: d.inventory && d.inventory.outOfStock ? "warning" : null },
        leader: { label: "Leader this month", value: d.leader ? d.leader.member : "—", sub: d.leader ? d.leader.points + " points" : null },
      };
      if (d.family) el.appendChild(h("div", { class: "foot-note top" }, auto(d.family)));
      el.appendChild(tiles(picked(cfg, def).filter((k) => all[k]).map((k) => all[k])));
    },
  },
  "meals.today": {
    group: "Family meals",
    source: "meals",
    endpoint: "today",
    title: "Today's meals",
    description: "Each meal today: the dish, who cooks, who's away, calories and rating.",
    size: [2, 1],
    refresh: 300,
    params: [{ name: "day", label: "Day", type: "select", options: [{ value: "", label: "Today" }].concat(WEEKDAYS_AR.map((d) => ({ value: d, label: d }))), default: "" }],
    render(el, d) {
      const meals = d.meals || [];
      if (!meals.length) return el.appendChild(empty("No meals planned."));
      el.appendChild(
        h(
          "div",
          { class: "meals" },
          meals.map((m) =>
            h(
              "div",
              { class: "meal", dir: dirFor(m.dish || m.slot, "ltr") },
              h("div", { class: "meal-slot" }, auto(m.slot)),
              h("div", { class: "meal-dish" }, auto(m.dish || (m.orderedOut ? "طلب من الخارج" : "—"))),
              h(
                "div",
                { class: "meal-meta" },
                m.cook ? badge(m.cook, m.cookStatus === "cooked" ? "good" : "neutral", m.cookStatus === "cooked" ? "check" : null) : null,
                m.calories ? h("span", { text: m.calories + " kcal" }) : null,
                m.rating ? h("span", { text: "★ " + m.rating.average.toFixed(1) + " (" + m.rating.count + ")" }) : null
              ),
              m.notAttending && m.notAttending.length ? h("div", { class: "meal-away" }, auto("غائب: " + m.notAttending.join("، "))) : null
            )
          )
        )
      );
    },
  },
  "meals.week": {
    group: "Family meals",
    source: "meals",
    endpoint: "week",
    title: "This week's plan",
    description: "The active week, day by day and meal by meal. Today is highlighted.",
    size: [4, 2],
    refresh: 1800,
    render(el, d) {
      const days = d.days || [];
      if (!days.length) return el.appendChild(empty(d.note || "No weekly plan yet."));
      const slots = days[0].meals.map((m) => m.slot);
      const todayIdx = (new Date(Date.now() + 3 * 3600000).getUTCDay() + 1) % 7; // Saturday = 0
      const todayName = WEEKDAYS_AR[todayIdx];
      el.appendChild(
        h(
          "div",
          { class: "table-wrap" },
          h(
            "table",
            { class: "week", dir: dirFor(days[0].day, "ltr") },
            h("thead", null, h("tr", null, h("th", null, ""), slots.map((s) => h("th", null, auto(s))))),
            h(
              "tbody",
              null,
              days.map((day) =>
                h(
                  "tr",
                  { class: day.day === todayName ? "today" : "" },
                  h("th", null, auto(day.day)),
                  day.meals.map((m) => h("td", null, auto(m.dish || "—", "dish"), m.cook ? h("small", null, auto(m.cook)) : null))
                )
              )
            )
          )
        )
      );
    },
  },
  "meals.shopping": {
    group: "Family meals",
    source: "meals",
    endpoint: "shopping",
    title: "Shopping list",
    description: "This week's list, grouped by category, with what's still to buy first.",
    size: [1, 2],
    refresh: 300,
    params: [{ name: "bought", label: "Show bought items", type: "select", options: [{ value: "no", label: "No" }, { value: "yes", label: "Yes" }], default: "no" }],
    render(el, d, cfg) {
      let items = d.items || [];
      const left = items.filter((i) => i.status === "pending").length;
      if (cfg.params.bought !== "yes") items = items.filter((i) => i.status === "pending");
      el.appendChild(h("div", { class: "hero-line" }, h("span", { class: "hero-num", text: String(left) }), h("span", { class: "hero-cap", text: "to buy" + (d.source === "shopping-trip" ? " · shopping now" : "") })));
      if (!items.length) return el.appendChild(h("div", { class: "empty good" }, icon("check"), " Everything's bought."));
      const groups = {};
      items.forEach((i) => {
        (groups[i.category || "أخرى"] = groups[i.category || "أخرى"] || []).push(i);
      });
      el.appendChild(
        h(
          "div",
          { class: "groups" },
          Object.keys(groups).map((g) =>
            h("section", { class: "group", dir: dirFor(g, "ltr") }, h("div", { class: "group-head" }, auto(g, "group-title")), list(groups[g].map((i) => row(i.name, null, i.amount, { cls: i.status === "pending" ? "" : "done" }))))
          )
        )
      );
    },
  },
  "meals.inventory": {
    group: "Family meals",
    source: "meals",
    endpoint: "inventory",
    title: "Pantry",
    description: "What's run out, and what's in the house.",
    size: [2, 2],
    refresh: 900,
    params: [{ name: "stock", label: "List items in stock", type: "select", options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], default: "yes" }],
    render(el, d, cfg) {
      const inStock = d.inStock || [];
      const out = d.outOfStock || [];
      el.appendChild(tiles([{ label: "In stock", value: num(inStock.length) }, { label: "Run out", value: num(out.length), tone: out.length ? "warning" : null, icon: out.length ? "alert" : null }]));
      if (out.length) el.appendChild(h("div", { class: "chips", dir: dirFor(out[0], "ltr") }, out.map((n) => h("span", { class: "chip warn" }, auto(n)))));
      if (cfg.params.stock !== "no" && inStock.length) el.appendChild(list(inStock.map((i) => row(i.name, i.category, num(i.quantity) + " " + (i.unit || ""), { rightCls: "num" }))));
    },
  },
  "meals.voting": {
    group: "Family meals",
    source: "meals",
    endpoint: "voting",
    title: "Meal vote",
    description: "Who has voted, and how each ballot is going.",
    size: [2, 2],
    refresh: 120,
    render(el, d) {
      if (!d.status || d.status === "none") return el.appendChild(empty("No vote right now."));
      el.appendChild(h("div", { class: "hero-line" }, h("span", { class: "hero-num", text: d.voted + "/" + d.members }), h("span", { class: "hero-cap", text: "voted · " + d.status })));
      el.appendChild(meter(d.members ? d.voted / d.members : 0));
      (d.ballots || []).forEach((b) => {
        el.appendChild(h("div", { class: "ballot-title", dir: dirFor(b.meal, "ltr") }, auto(b.meal), b.winner ? badge(b.winner, "good", "check") : null));
        el.appendChild(bars((b.options || []).map((o) => ({ label: o.dish, value: o.votes, highlight: b.winner === o.dish })), (v) => String(v)));
      });
    },
  },
  "meals.scores": {
    group: "Family meals",
    source: "meals",
    endpoint: "scores",
    title: "Scoreboard",
    description: "Points this month, cooks by rating and the top dishes. Pick the sections.",
    size: [2, 2],
    refresh: 1800,
    params: [{ name: "month", label: "Month (YYYY-MM, empty = this month)", type: "text", default: "" }],
    fields: [
      { key: "points", label: "Points" },
      { key: "cooks", label: "Cooks by rating" },
      { key: "topDishes", label: "Top dishes", default: false },
    ],
    render(el, d, cfg, def) {
      const show = picked(cfg, def);
      if (show.indexOf("points") >= 0) {
        el.appendChild(h("div", { class: "section-title", text: "Points · " + (d.month || "") }));
        el.appendChild((d.points || []).length ? bars(d.points.map((p, i) => ({ label: p.member, value: p.points, highlight: i === 0 })), (v) => String(v)) : empty("No points yet."));
      }
      if (show.indexOf("cooks") >= 0 && (d.cooks || []).length) {
        el.appendChild(h("div", { class: "section-title", text: "Cooks by rating" }));
        el.appendChild(list(d.cooks.map((c) => row(c.cook, c.meals + " meals · " + c.ratings + " ratings", "★ " + Number(c.average).toFixed(1)))));
      }
      if (show.indexOf("topDishes") >= 0 && (d.topDishes || []).length) {
        el.appendChild(h("div", { class: "section-title", text: "Top dishes" }));
        el.appendChild(list(d.topDishes.map((x) => row(x.dish, "served " + x.served + "×", "★ " + Number(x.average).toFixed(1)))));
      }
    },
  },
  "meals.announcements": {
    group: "Family meals",
    source: "meals",
    endpoint: "announcements",
    title: "Announcements",
    description: "Recent family announcements, newest first.",
    size: [2, 2],
    refresh: 300,
    params: [LIMIT(6, 100)],
    render(el, d) {
      const items = d.items || [];
      if (!items.length) return el.appendChild(empty("No announcements."));
      el.appendChild(list(items.map((a) => row(a.message, [a.by, ago(a.at)].filter(Boolean).join(" · "), null, { cls: "wrap" }))));
    },
  },
  "meals.members": {
    group: "Family meals",
    source: "meals",
    endpoint: "members",
    title: "Family members",
    description: "Names and roles.",
    size: [1, 1],
    refresh: 3600,
    render(el, d) {
      el.appendChild(h("div", { class: "chips", dir: dirFor((d.members || [])[0] && d.members[0].name, "ltr") }, (d.members || []).map((m) => h("span", { class: "chip" + (m.role === "admin" ? " strong" : "") }, auto(m.name)))));
    },
  },

  // ---------------------------------------------------------------- generic
  "custom.value": {
    group: "Custom",
    title: "Single value",
    description: "Any one figure from any endpoint, as a big number. Pick the field from a live sample.",
    custom: true,
    size: [1, 1],
    refresh: 300,
    params: [
      { name: "label", label: "Label", type: "text", default: "" },
      { name: "format", label: "Format", type: "select", options: [{ value: "number", label: "Number" }, { value: "money", label: "Money (SAR)" }, { value: "compact", label: "Compact (12.9K)" }, { value: "percent", label: "Percent (0.42 → 42%)" }, { value: "text", label: "Text" }], default: "number" },
    ],
    render(el, d, cfg) {
      const v = pick(d, cfg.path);
      const f = cfg.params.format;
      const shown = v === undefined || v === null ? "—" : f === "money" ? money(v) : f === "compact" ? compact(v) : f === "percent" ? Math.round(Number(v) * 100) + "%" : f === "text" ? String(v) : num(v);
      el.appendChild(h("div", { class: "big-value" }, h("div", { class: "big-num" }, auto(shown)), h("div", { class: "big-label", text: cfg.params.label || cfg.path || "" })));
    },
  },
  "custom.raw": {
    group: "Custom",
    title: "Raw data",
    description: "Everything an endpoint returns, as a readable tree. Handy for exploring what's there.",
    custom: true,
    size: [2, 2],
    refresh: 600,
    render(el, d, cfg) {
      el.appendChild(tree(cfg.path ? pick(d, cfg.path) : d, 0));
    },
  },
};

/** WMO weather code (as Open-Meteo reports it) → words and an icon. */
function weatherInfo(code, isDay) {
  const n = Number(code);
  const clear = isDay === 0 ? "moon" : "sun";
  if (n === 0) return { label: "Clear sky", icon: clear };
  if (n === 1) return { label: "Mainly clear", icon: clear };
  if (n === 2) return { label: "Partly cloudy", icon: isDay === 0 ? "cloud" : "partly" };
  if (n === 3) return { label: "Overcast", icon: "cloud" };
  if (n === 45 || n === 48) return { label: "Fog", icon: "fog" };
  if (n >= 51 && n <= 55) return { label: "Drizzle", icon: "rain" };
  if (n === 56 || n === 57) return { label: "Freezing drizzle", icon: "rain" };
  if (n === 61) return { label: "Light rain", icon: "rain" };
  if (n === 63) return { label: "Rain", icon: "rain" };
  if (n === 65) return { label: "Heavy rain", icon: "rain" };
  if (n === 66 || n === 67) return { label: "Freezing rain", icon: "rain" };
  if (n >= 71 && n <= 77) return { label: n === 77 ? "Snow grains" : "Snow", icon: "snow" };
  if (n >= 80 && n <= 82) return { label: n === 82 ? "Violent showers" : "Rain showers", icon: "rain" };
  if (n === 85 || n === 86) return { label: "Snow showers", icon: "snow" };
  if (n === 95) return { label: "Thunderstorm", icon: "storm" };
  if (n === 96 || n === 99) return { label: "Thunderstorm with hail", icon: "storm" };
  return { label: "—", icon: "cloud" };
}

function tree(v, depth) {
  if (v === null || typeof v !== "object") return h("span", { class: "tree-val", dir: "auto", text: v === null ? "null" : String(v) });
  const keys = Object.keys(v);
  if (!keys.length) return h("span", { class: "tree-val", text: Array.isArray(v) ? "[]" : "{}" });
  if (depth > 5) return h("span", { class: "tree-val", text: "…" });
  return h(
    "ul",
    { class: "tree" },
    keys.slice(0, 60).map((k) => h("li", null, h("span", { class: "tree-key", text: k + ": " }), tree(v[k], depth + 1)))
  );
}

/** Starter board for a tenant with no boards yet, from what it has connected. */
export function starterLayout(sources) {
  const org = sources.organizer && sources.organizer.connected;
  const meals = sources.meals && sources.meals.connected;
  // Laid out to fill a 4-column screen row by row without gaps.
  const w = [{ type: "clock" }];
  if (meals) w.push({ type: "meals.today" });
  if (org) w.push({ type: "custom.value", source: "organizer", endpoint: "summary", path: "data.cash_in_personal_accounts", params: { label: "Cash in personal accounts", format: "money" } });
  if (org) w.push({ type: "org.summary" }, { type: "org.needs" }, { type: "org.transactions" }, { type: "org.spending" }, { type: "org.upcoming" });
  if (meals) w.push({ type: "meals.shopping", w: 1 }, { type: "meals.voting" }, { type: "meals.announcements", w: 1 });
  if (!org && !meals) w.push({ type: "custom.raw", source: "organizer", endpoint: "me", w: 3 });
  return {
    columns: 4,
    theme: "dark",
    widgets: w.map((x, i) => {
      const n = newWidget(x.type, x, i);
      if (x.w) n.w = x.w;
      if (x.params) Object.assign(n.params, x.params);
      return n;
    }),
  };
}

export function newWidget(type, extra, seq) {
  const def = CATALOG[type];
  const params = {};
  (def.params || []).forEach((p) => (params[p.name] = p.default));
  const w = {
    id: "w" + Date.now().toString(36) + (seq || 0) + Math.random().toString(36).slice(2, 6),
    type,
    title: "",
    w: def.size[0],
    h: def.size[1],
    refresh: def.refresh,
    params,
  };
  if (def.defaults) Object.assign(params, def.defaults);
  if (def.fields) w.fields = def.fields.filter((f) => f.default !== false).map((f) => f.key);
  if (def.custom) {
    w.source = (extra && extra.source) || "organizer";
    w.endpoint = (extra && extra.endpoint) || "summary";
    w.path = (extra && extra.path) || "";
  }
  return w;
}

/** The data URL a widget reads, or null for local widgets. */
export function dataUrl(w) {
  const def = CATALOG[w.type];
  if (!def || def.local) return null;
  const source = def.custom ? w.source : def.source;
  const endpoint = def.custom ? w.endpoint : def.endpoint;
  const q = [];
  if (def.query) {
    const extra = def.query(w);
    Object.keys(extra).forEach((k) => q.push(encodeURIComponent(k) + "=" + encodeURIComponent(extra[k])));
  }
  (def.params || []).forEach((p) => {
    if (p.local || def.custom) return;
    const v = w.params ? w.params[p.name] : undefined;
    if (v !== undefined && v !== null && v !== "") q.push(encodeURIComponent(p.name) + "=" + encodeURIComponent(v));
  });
  return "/api/data/" + source + "/" + endpoint + (q.length ? "?" + q.join("&") : "");
}
