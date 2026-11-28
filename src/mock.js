/**
 * Made-up answers in the exact shapes of both APIs, used only when the MOCK var is "1"
 * (local `wrangler dev` with .dev.vars). Lets the UI be built and tried without real keys.
 */

const now = () => new Date().toISOString();
const day = (offset) => new Date(Date.now() + offset * 86400000 + 3 * 3600000).toISOString().slice(0, 10);
const at = (minsAgo) => new Date(Date.now() - minsAgo * 60000).toISOString().replace("T", " ").slice(0, 19);
const jitter = (n, pct = 0.04) => Math.round(n * (1 + (Math.random() - 0.5) * pct) * 100) / 100;

const ORG = {
  me: () => ({ data: { account: { id: "demo", plan: "free", member_since: "2026-01-04", month_starts_on_day: 27 }, key: { name: "Dashboard", scopes: ["read"], created_at: "2026-11-27 12:40:00", expires_at: null } } }),
  summary: () => ({ data: { period: { from: day(-1).slice(0, 8) + "01", to: day(0) }, money_in: 18450, money_out: jitter(9312.4), net: 0, between_your_accounts: 6200, cash_in_personal_accounts: jitter(42318.77, 0.01), needs_you: 3, due_next_14_days: 2, currency: "SAR" } }),
  banks: () => ({ data: [
    { id: "b1", name: "Al Rajhi", type: "bank", your_money: 31250.4, currency: "SAR", balances_known: 2, balances_missing: 0, credit_cards: { available: 12400, left_to_pay: 2310.5 }, accounts: [
      { id: "a1", name: "Current", type: "current", usage: "personal", currency: "SAR", balance: 28750.4, balance_source: "stated_by_bank", is_credit_card: false, numbers: [{ last_digits: "4421", type: "account" }] },
      { id: "a2", name: "Savings", type: "savings", usage: "personal", currency: "SAR", balance: 2500, balance_source: "counted_from_your_entry", is_credit_card: false, numbers: [] },
      { id: "a3", name: "Visa Signature", type: "credit_card", usage: "personal", currency: "SAR", balance: 12400, is_credit_card: true, available_credit: 12400, left_to_pay_on_statement: 2310.5, numbers: [{ last_digits: "9012", type: "card" }] } ], cards_not_linked: [] },
    { id: "b2", name: "SNB", type: "bank", your_money: 11068.37, currency: "SAR", balances_known: 1, balances_missing: 0, credit_cards: { available: 0, left_to_pay: 0 }, accounts: [
      { id: "a4", name: "Salary", type: "current", usage: "personal", currency: "SAR", balance: 11068.37, balance_source: "stated_by_bank", is_credit_card: false, numbers: [{ last_digits: "0087", type: "account" }] } ], cards_not_linked: [] },
    { id: "b3", name: "Derayah", type: "investment_platform", your_money: 15400, currency: "SAR", balances_known: 1, balances_missing: 0, credit_cards: { available: 0, left_to_pay: 0 }, accounts: [
      { id: "w1", name: "محفظة دراية", type: "investment", usage: "personal", currency: "SAR", balance: 15400, balance_source: "counted_from_your_entry", balance_note: "cash counted forward from the figure you entered for 2026-10-01, through 6 movements", is_credit_card: false, numbers: [] } ], cards_not_linked: [] },
    { id: "b5", name: "Sukuk Platform", type: "investment_platform", your_money: 5200, currency: "SAR", balances_known: 1, balances_missing: 0, credit_cards: { available: 0, left_to_pay: 0 }, accounts: [
      { id: "w2", name: "Sukuk", type: "investment", usage: "personal", currency: "SAR", balance: 5200, balance_source: "counted_from_your_entry", is_credit_card: false, numbers: [] } ], cards_not_linked: [] },
    { id: "b4", name: "Riyad Bank", type: "bank", your_money: null, currency: "SAR", balances_known: 0, balances_missing: 1, credit_cards: { available: 0, left_to_pay: 0 }, accounts: [
      { id: "a5", name: "Company account", type: "current", usage: "business", currency: "SAR", balance: null, balance_source: null, is_credit_card: false, numbers: [{ last_digits: "7730", type: "account" }] } ], cards_not_linked: [] } ] }),
  transactions: () => ({ data: [
    { id: 912, at: at(14), direction: "out", amount: 86.5, currency: "SAR", account: { id: "a3", name: "Visa Signature" }, description: "Starbucks", category: { id: "coffee", name: "Coffee", name_ar: "قهوة" }, counted: true },
    { id: 911, at: at(95), direction: "out", amount: 412.75, currency: "SAR", account: { id: "a1", name: "Current" }, description: "Panda", category: { id: "groceries", name: "Groceries", name_ar: "بقالة" }, counted: true },
    { id: 905, at: at(300), direction: "in", amount: 1500, currency: "SAR", account: { id: "a1", name: "Current" }, description: "Transfer from Ahmed", category: null, counted: true },
    { id: 899, at: at(1440), direction: "out", amount: 230, currency: "SAR", account: { id: "a4", name: "Salary" }, description: "STC Bill", category: { id: "bills", name: "Bills", name_ar: "فواتير" }, counted: true },
    { id: 893, at: at(1900), direction: "out", amount: 64, currency: "SAR", account: { id: "a3", name: "Visa Signature" }, description: "Careem", category: { id: "transport", name: "Transport", name_ar: "مواصلات" }, counted: true },
    { id: 880, at: at(2800), direction: "out", amount: 1200, currency: "SAR", account: { id: "a1", name: "Current" }, description: "Nahdi Pharmacy", category: { id: "health", name: "Health", name_ar: "صحة" }, counted: true } ],
    meta: { count: 6, total_matching: 6 } }),
  spending: () => ({ data: [
    { category: "groceries", name: "Groceries", name_ar: "بقالة", total: 3120.4, payments: 14, places: [{ name: "Panda", total: 1820.4, payments: 8 }, { name: "Tamimi", total: 1300, payments: 6 }] },
    { category: "dining", name: "Restaurants", name_ar: "مطاعم", total: 1842, payments: 11, places: [] },
    { category: "bills", name: "Bills", name_ar: "فواتير", total: 1510, payments: 4, places: [] },
    { category: "transport", name: "Transport", name_ar: "مواصلات", total: 980.5, payments: 19, places: [] },
    { category: "health", name: "Health", name_ar: "صحة", total: 1200, payments: 1, places: [] },
    { category: "coffee", name: "Coffee", name_ar: "قهوة", total: 659.5, payments: 22, places: [] } ],
    meta: { total: 9312.4, currency: "SAR" } }),
  loans: () => ({ data: [
    { id: "l1", name: "Car loan", lender: "Abdul Latif Jameel", status: "active", left_to_pay: 38400, amount_borrowed: 96000, paid_off_share: 0.6, usual_payment: 1600, next_payment_expected: day(6), next_payment_late: false, payments_left: 24, ends_around: day(730), currency: "SAR" },
    { id: "l2", name: "Personal finance", lender: "Al Rajhi", status: "active", left_to_pay: 12150, amount_borrowed: 30000, paid_off_share: 0.595, usual_payment: 1350, next_payment_expected: day(-1), next_payment_late: true, payments_left: 9, ends_around: day(270), currency: "SAR" } ] }),
  investments: () => ({ data: [
    { id: "w1", name: "Derayah wallet", platform: "Derayah", cash: 15400, currency: "SAR", in_period: { put_in: 2000, returns: 184.2, invested: 1500, taken_out: 0 } },
    { id: "w2", name: "Sukuk", platform: "Sukuk Platform", cash: 5200, currency: "SAR", in_period: { put_in: 0, returns: 61.3, invested: 0, taken_out: 0 } } ] }),
  messages: () => ({ data: [
    { id: 914, at: at(5), sender: "STC", kind: "needs_action", category_name: "Bill due", text: "فاتورتك بمبلغ 230 ريال مستحقة في 2026-12-02", deadline: day(5) },
    { id: 913, at: at(40), sender: "AlRajhi", kind: "information", category_name: "Purchase", text: "شراء عبر نقاط البيع 86.50 ريال" },
    { id: 908, at: at(200), sender: "Absher", kind: "needs_action", category_name: "Renewal", text: "تذكير: تجديد رخصة القيادة قبل 2026-12-20", deadline: day(23) } ] }),
  needs: () => ({ data: [
    { type: "overdue", message_id: 870, sender: "SEC", category: "bill_due", deadline: day(-2), task: "Pay electricity bill (318 SAR)" },
    { type: "deadline", message_id: 914, sender: "STC", category: "bill_due", deadline: day(5), task: "Pay STC bill (230 SAR)" },
    { type: "credit_card_to_pay", account: { id: "a3", name: "Visa Signature" }, left_to_pay: 2310.5, statement_date: day(-8) },
    { type: "message", message_id: 908, sender: "Absher", task: "Renew driving licence" } ] }),
  upcoming: () => ({ data: [
    { type: "deadline", date: day(5), sender: "STC", task: "STC bill", amount: 230 },
    { type: "loan_payment", date: day(6), loan: { id: "l1", name: "Car loan" }, amount: 1600 },
    { type: "deadline", date: day(23), sender: "Absher", task: "Renew driving licence", amount: null },
    { type: "loan_payment", date: day(27), loan: { id: "l2", name: "Personal finance" }, amount: 1350 } ] }),
  feed: () => ({ data: [
    { id: 880, at: at(300), type: "advert", sender: "Jarir", text: "خصم 20٪ على الأجهزة اللوحية هذا الأسبوع" },
    { id: 895, at: at(240), type: "passcode", sender: "AlRajhi", code: "482913", text: "رمز التحقق لعملية الشراء: 482913. لا تشاركه مع أحد." },
    { id: 905, at: at(180), type: "transaction", sender: "SNB", amount: { value: 1500, currency: "SAR", direction: "in" }, place: "Transfer from Ahmed", text: "حوالة واردة 1500 ريال" },
    { id: 908, at: at(120), type: "deadline", sender: "Absher", deadline: "2026-12-20", text: "تذكير: تجديد رخصة القيادة قبل 2026-12-20" },
    { id: 910, at: at(60), type: "passcode", sender: "Absher", code: "7731", text: "Your Absher verification code is 7731" },
    { id: 912, at: at(14), type: "transaction", sender: "AlRajhi", amount: { value: 86.5, currency: "SAR", direction: "out" }, place: "Starbucks", text: "شراء عبر نقاط البيع 86.50 ريال" },
    { id: 913, at: at(12), type: "passcode", sender: "Nafath", code: "55", text: "Nafath: choose number 55 in the app" },
    { id: 914, at: at(5), type: "bill", sender: "STC", text: "فاتورتك بمبلغ 230 ريال مستحقة" },
    { id: 915, at: at(1), type: "passcode", sender: "AlRajhi", code: "639204", text: "رمز التحقق 639204 لعملية شراء بقيمة 249.00 ريال من NOON. لا تشارك الرمز مع أحد." } ] }),
};
ORG.passcodes = () => {
  const data = ORG.feed().data.filter((e) => e.type === "passcode").reverse().map((e) => ({ id: e.id, at: e.at, sender: e.sender, code: e.code, text: e.text, amount: null }));
  return { data, meta: { count: data.length, codes_included: true, latest_id: data.length ? data[0].id : null } };
};
ORG.accounts = () => {
  const data = [];
  ORG.banks().data.forEach((b) => b.accounts.forEach((a) => data.push(Object.assign({}, a, { balance: a.is_credit_card || a.balance === null ? a.balance : jitter(a.balance, 0.01), bank: { id: b.id, name: b.name } }))));
  return { data, meta: { count: data.length } };
};
ORG.summary = ((base) => () => { const r = base(); r.data.net = Math.round((r.data.money_in - r.data.money_out) * 100) / 100; return r; })(ORG.summary);

const meal = (slot, dish, cook, status, cal, away, rating) => ({ slot, dish, recipe: null, ingredients: [], calories: cal, orderedOut: false, cook, cookStatus: status, notAttending: away, rating });
const MEALS = {
  today: () => ({ date: day(0), day: "الجمعة", meals: [
    meal("الغداء", "كبسة دجاج", "أم عبدالله", "cooked", 720, [], { average: 4.6, count: 5 }),
    meal("العشاء", "شوربة عدس وسلطة", "سارة", "assigned", 380, ["محمد"], null) ] }),
  week: () => ({ weekStartDate: day(-6), days: ["السبت", "الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس"].map((d, i) => ({ day: d, meals: [
    meal("الغداء", ["مقلوبة", "مندي لحم", "مكرونة بالبشاميل", "سمك مشوي", "جريش", "برياني"][i], ["سارة", "أبو عبدالله", "نورة", "أم عبدالله", "سارة", "محمد"][i], "cooked", 650, [], null),
    meal("العشاء", ["شكشوكة", "فول وتميس", "سلطة سيزر", "بيتزا", "ساندويتشات", "طلب من الخارج"][i], null, null, 420, [], null) ] })) }),
  shopping: () => ({ source: "planned", items: [
    { name: "أرز بسمتي", amount: "2 كيلو", category: "حبوب", status: "pending" },
    { name: "دجاج", amount: "3 حبات", category: "لحوم", status: "pending" },
    { name: "طماطم", amount: "1.5 كيلو", category: "خضار", status: "bought" },
    { name: "بصل", amount: "1 كيلو", category: "خضار", status: "pending" },
    { name: "حليب", amount: "4 لتر", category: "ألبان", status: "pending" },
    { name: "لبن زبادي", amount: "2 علبة", category: "ألبان", status: "bought" },
    { name: "عدس أحمر", amount: "500 جم", category: "حبوب", status: "pending" } ] }),
  inventory: () => ({ inStock: [
    { name: "أرز", quantity: 3, unit: "كيلو", category: "حبوب" }, { name: "زيت زيتون", quantity: 1, unit: "لتر", category: "زيوت" },
    { name: "بيض", quantity: 12, unit: "حبة", category: "ألبان" }, { name: "معكرونة", quantity: 4, unit: "كيس", category: "حبوب" } ],
    outOfStock: ["حليب", "سكر", "قهوة عربية"] }),
  voting: () => ({ status: "open", voted: 3, members: 5, ballots: [
    { meal: "السبت · الغداء", options: [{ dish: "مندي", votes: 2 }, { dish: "مظبي", votes: 1 }, { dish: "كبسة لحم", votes: 0 }], winner: null },
    { meal: "الأحد · العشاء", options: [{ dish: "برجر منزلي", votes: 3 }, { dish: "شاورما", votes: 0 }], winner: null } ] }),
  scores: () => ({ month: day(0).slice(0, 7), points: [
    { member: "سارة", points: 42, allTime: 310 }, { member: "محمد", points: 35, allTime: 260 }, { member: "نورة", points: 28, allTime: 190 }, { member: "عبدالله", points: 12, allTime: 95 } ],
    cooks: [{ cook: "أم عبدالله", meals: 9, average: 4.7, ratings: 38 }, { cook: "سارة", meals: 6, average: 4.4, ratings: 22 }],
    topDishes: [{ dish: "كبسة دجاج", average: 4.8, served: 3, cooks: ["أم عبدالله"] }, { dish: "جريش", average: 4.6, served: 2, cooks: ["سارة"] }] }),
  announcements: () => ({ items: [
    { at: at(30), type: "vote", message: "بدأ التصويت على وجبات الأسبوع القادم", by: "أبو عبدالله" },
    { at: at(400), type: "cooked", message: "تم تجهيز الغداء: كبسة دجاج", by: "أم عبدالله" },
    { at: at(1500), type: "shopping", message: "تم شراء نصف قائمة المشتريات", by: "محمد" } ] }),
  members: () => ({ members: [{ name: "أبو عبدالله", role: "admin" }, { name: "أم عبدالله", role: "admin" }, { name: "سارة", role: "member" }, { name: "محمد", role: "member" }, { name: "نورة", role: "member" }] }),
};
MEALS.summary = () => {
  const s = MEALS.scores();
  const shop = MEALS.shopping();
  const inv = MEALS.inventory();
  const v = MEALS.voting();
  return { family: "عائلة الخليف", today: MEALS.today(), weekStartDate: day(-6), voting: { status: v.status, voted: v.voted, members: v.members },
    shopping: { toBuy: shop.items.filter((i) => i.status === "pending").length, total: shop.items.length },
    inventory: { inStock: inv.inStock.length, outOfStock: inv.outOfStock.length }, leader: s.points[0] };
};

export function mockAnswer(source, endpoint, params) {
  if (source === "organizer") {
    const fn = ORG[endpoint];
    if (!fn) return null;
    const out = fn();
    const acc = params && params.get ? params.get("account") : null;
    if (endpoint === "transactions" && acc) out.data = out.data.filter((t) => t.account && t.account.id === acc);
    out.meta = Object.assign({}, out.meta || {}, { generated_at: now() });
    return out;
  }
  const fn = MEALS[endpoint];
  return fn ? Object.assign({ generatedAt: now() }, fn()) : null;
}
