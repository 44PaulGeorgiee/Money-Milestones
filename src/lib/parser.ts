/**
 * "Talk to Tarsi" Lite — an offline, rule-based parser that turns short
 * phrases into prefilled transaction fields. Runs entirely in the browser: no
 * network calls, no model.
 *
 *   "Grab 320 GCash"                -> Expense ₱320, Transportation › Grab / Taxi, GCash
 *   "Salary 30k BPI"                -> Income ₱30,000, Salary, BPI
 *   "transfer 2,000 bpi to gcash"   -> Transfer BPI -> GCash
 *   "jollibee 285 cash kahapon"     -> Expense, yesterday
 *   "$25 steam wise"                -> Expense USD 25
 *   "You have sent PHP 500.00 to JUAN via GCash"  (pasted SMS) -> Expense ₱500
 *
 * Self-contained (no imports) so it can be unit-tested with `node --test`.
 */

export type TxTypeName =
  | "Expense"
  | "Income"
  | "Transfer"
  | "Debt Payment"
  | "Lending"
  | "Repayment"
  | "Investment Buy"
  | "Investment Sell";

export type ParserAccount = {
  id: string;
  name: string;
  institution: string | null;
  account_type: string;
  currency_code: string;
};
export type ParserCategory = { id: string; name: string; kind: "expense" | "income" };
export type ParserSubcategory = { id: string; name: string; category_id: string };

export type ParserContext = {
  accounts: ParserAccount[];
  categories: ParserCategory[];
  subcategories: ParserSubcategory[];
  today: string; // YYYY-MM-DD in the user's timezone
};

export type ParsedTransaction = {
  tx_type: TxTypeName;
  amount: number | null;
  currency_code: string;
  description: string;
  account_id: string | null;
  to_account_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  tx_date: string;
  status: "Paid" | "Planned" | "Pending";
  /** Human-readable notes about what was recognised, for UI chips. */
  hints: string[];
};

// ---------------------------------------------------------------------------
// Keyword knowledge (PH-centric). Category/subcategory names must match the
// defaults seeded by bootstrap_user(); unknown names are simply skipped.
// ---------------------------------------------------------------------------

type Rule = { words: string[]; category: string; subcategory?: string; kind?: "expense" | "income" };

const KEYWORD_RULES: Rule[] = [
  { words: ["grab", "angkas", "joyride", "move it", "taxi", "uber", "indrive"], category: "Transportation", subcategory: "Grab / Taxi" },
  { words: ["jeep", "jeepney", "bus", "mrt", "lrt", "tricycle", "trike", "beep", "p2p", "fare", "pamasahe"], category: "Transportation", subcategory: "Jeep / Bus / MRT" },
  { words: ["gas", "fuel", "petron", "shell", "caltex", "seaoil", "gasolina"], category: "Transportation", subcategory: "Fuel" },
  { words: ["parking", "toll", "autosweep", "easytrip", "rfid"], category: "Transportation", subcategory: "Parking & Tolls" },
  { words: ["grocery", "groceries", "sm supermarket", "puregold", "s&r", "landers", "robinsons supermarket", "palengke", "market", "savemore", "walter mart", "alfamart", "7-eleven", "7eleven", "711"], category: "Food & Dining", subcategory: "Groceries" },
  { words: ["jollibee", "mcdo", "mcdonalds", "kfc", "chowking", "mang inasal", "greenwich", "lunch", "dinner", "breakfast", "merienda", "kain", "samgyup", "restaurant", "resto", "pizza", "shakeys", "max's", "yellow cab"], category: "Food & Dining", subcategory: "Restaurants" },
  { words: ["coffee", "starbucks", "kape", "tim hortons", "coffee bean", "seattle's best", "bo's", "milk tea", "milktea"], category: "Food & Dining", subcategory: "Coffee" },
  { words: ["foodpanda", "grabfood", "food delivery", "delivery"], category: "Food & Dining", subcategory: "Food Delivery" },
  { words: ["meralco", "electricity", "kuryente", "veco", "davao light"], category: "Bills & Utilities", subcategory: "Electricity" },
  { words: ["maynilad", "manila water", "water bill", "tubig"], category: "Bills & Utilities", subcategory: "Water" },
  { words: ["pldt", "converge", "globe at home", "sky fiber", "internet", "wifi", "starlink"], category: "Bills & Utilities", subcategory: "Internet" },
  { words: ["load", "smart", "globe", "dito", "tnt", "tm", "postpaid", "prepaid"], category: "Bills & Utilities", subcategory: "Mobile" },
  { words: ["rent", "upa", "renta"], category: "Housing", subcategory: "Rent" },
  { words: ["dues", "association", "condo dues", "hoa"], category: "Housing", subcategory: "Association Dues" },
  { words: ["shopee", "lazada", "tiktok shop", "zalora", "uniqlo", "h&m", "clothes", "damit", "shoes"], category: "Shopping", subcategory: "Clothing" },
  { words: ["gadget", "phone", "laptop", "headphones", "iphone", "samsung", "charger"], category: "Shopping", subcategory: "Gadgets" },
  { words: ["ace hardware", "handyman", "ikea", "household"], category: "Shopping", subcategory: "Household" },
  { words: ["mercury", "watsons", "medicine", "gamot", "pharmacy", "botika", "southstar"], category: "Health", subcategory: "Medicine" },
  { words: ["doctor", "checkup", "check-up", "consult", "clinic", "hospital", "dentist"], category: "Health", subcategory: "Consultation" },
  { words: ["hmo", "maxicare", "intellicare", "philhealth", "insurance"], category: "Health", subcategory: "HMO / Insurance" },
  { words: ["netflix", "spotify", "disney", "youtube premium", "hbo", "prime video", "viu", "apple music", "icloud"], category: "Entertainment", subcategory: "Streaming" },
  { words: ["movie", "sine", "cinema", "concert", "ticket"], category: "Entertainment", subcategory: "Movies & Events" },
  { words: ["steam", "playstation", "psn", "nintendo", "mobile legends", "diamonds", "genshin"], category: "Entertainment", subcategory: "Games" },
  { words: ["haircut", "gupit", "salon", "barber", "spa", "massage"], category: "Personal Care" },
  { words: ["tuition", "school", "books", "course", "udemy"], category: "Education" },
  { words: ["padala", "remittance", "nanay", "tatay", "allowance", "baon"], category: "Family & Gifts", subcategory: "Padala / Remittance" },
  { words: ["gift", "regalo", "birthday"], category: "Family & Gifts", subcategory: "Gifts" },
  { words: ["flight", "cebu pacific", "cebupac", "pal", "airasia", "hotel", "airbnb", "agoda", "booking"], category: "Travel" },
  { words: ["bank fee", "service fee", "transfer fee", "instapay fee", "convenience fee"], category: "Fees & Charges", subcategory: "Bank Fees" },
  { words: ["salary", "sahod", "sweldo", "payroll", "paycheck"], category: "Salary", kind: "income" },
  { words: ["freelance", "client", "commission", "project", "upwork", "raket"], category: "Freelance", kind: "income" },
  { words: ["13th month", "bonus"], category: "Bonus & 13th Month", kind: "income" },
  { words: ["interest", "dividend", "dividends"], category: "Interest & Dividends", kind: "income" },
  { words: ["sales", "benta", "business income"], category: "Business", kind: "income" },
];

const TYPE_RULES: { type: TxTypeName; patterns: RegExp[] }[] = [
  { type: "Transfer", patterns: [/\b(transfer(?:red)?|xfer|move[d]?|cash[- ]?in|top[- ]?up|withdraw(?:al)?)\b/i] },
  { type: "Lending", patterns: [/\b(lent|lend|pautang|pinautang|nagpautang|loaned to|utang ni)\b/i] },
  { type: "Repayment", patterns: [/\b(repaid|paid back|bayad ni|binayaran ni|nagbayad si|received from|repayment from)\b/i] },
  { type: "Debt Payment", patterns: [/\b(card payment|pay(?:ment)? (?:to )?(?:card|cc|loan)|loan payment|amortization|paid (?:my )?(?:card|cc|loan))\b/i] },
  { type: "Investment Buy", patterns: [/\b(bought|buy) (?:\d+(?:\.\d+)? )?(?:shares? of |units? of )?[A-Z]{2,5}\b/] },
  { type: "Investment Sell", patterns: [/\b(sold|sell) (?:\d+(?:\.\d+)? )?(?:shares? of |units? of )?[A-Z]{2,5}\b/] },
  { type: "Income", patterns: [/\b(income|received|natanggap|got paid|earned|refund|cashback)\b/i, /^\s*\+/] },
];

const CURRENCY_ALIASES: Record<string, string> = {
  "₱": "PHP", php: "PHP", p: "PHP", peso: "PHP", pesos: "PHP",
  $: "USD", usd: "USD", "us$": "USD", dollar: "USD", dollars: "USD",
  "s$": "SGD", sgd: "SGD",
  "€": "EUR", eur: "EUR", euro: "EUR", euros: "EUR",
  "¥": "JPY", jpy: "JPY", yen: "JPY",
};

const GENERIC_ACCOUNT_ALIASES: Record<string, string[]> = {
  Cash: ["cash", "cash on hand", "wallet", "pitaka"],
  "Credit Card": ["credit card", "card", "cc"],
  "E-Wallet": [],
  Bank: [],
  Investment: [],
  Other: [],
};

const INSTITUTION_ALIASES: Record<string, string[]> = {
  gcash: ["gcash", "g-cash", "gc"],
  maya: ["maya", "paymaya"],
  bpi: ["bpi"],
  bdo: ["bdo"],
  unionbank: ["unionbank", "union bank", "ub"],
  metrobank: ["metrobank", "metro bank"],
  "security bank": ["security bank", "secbank"],
  landbank: ["landbank", "land bank"],
  pnb: ["pnb"],
  rcbc: ["rcbc"],
  chinabank: ["chinabank", "china bank"],
  eastwest: ["eastwest", "east west"],
  gotyme: ["gotyme", "go tyme"],
  seabank: ["seabank", "sea bank"],
  cimb: ["cimb"],
  tonik: ["tonik"],
  wise: ["wise"],
  shopeepay: ["shopeepay", "spay"],
  grabpay: ["grabpay"],
  "coins.ph": ["coins.ph", "coinsph", "coins ph"],
  dragonfi: ["dragonfi", "dragon fi"],
  "col financial": ["col financial", "colfinancial", "col"],
  "bpi trade": ["bpi trade", "bpitrade"],
  firstmetrosec: ["firstmetrosec", "first metro", "fmsec"],
  gotrade: ["gotrade", "go trade"],
};

const STOP_WORDS = new Set([
  "via", "using", "from", "to", "at", "sa", "with", "on", "for", "the", "a", "an", "my", "ko", "ng",
  "paid", "pay", "spent", "bought", "you", "have", "has", "sent", "your", "account", "ref", "no",
  "reference", "transaction", "successfully", "amount", "of", "and", "is", "was", "in",
]);

// ---------------------------------------------------------------------------

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wordRe(phrase: string): RegExp {
  // word-ish boundaries that also work around symbols like "&" and "-"
  return new RegExp(`(^|[^a-z0-9])${escapeRe(phrase.toLowerCase())}(?=$|[^a-z0-9])`, "i");
}

type Span = { start: number; end: number };

function findPhrase(haystack: string, phrase: string): Span | null {
  const m = wordRe(phrase).exec(haystack);
  if (!m) return null;
  const start = m.index + m[1].length;
  return { start, end: start + phrase.length };
}

function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function titleCase(s: string): string {
  return s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length <= 3 && /^[A-Z0-9&]+$/.test(w) ? w : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join(" ");
}

type AmountMatch = { amount: number; currency: string | null; span: Span };

const AMOUNT_RE =
  /(₱|php|us\$|s\$|\$|€|¥|usd|sgd|eur|jpy|p(?=\s?\d))?\s?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s?(k|m)?(?![\d/:-])(?:\s?(php|pesos?|usd|dollars?|sgd|eur|euros?|jpy|yen))?(?![a-z])/gi;

function findAmount(text: string): AmountMatch | null {
  AMOUNT_RE.lastIndex = 0;
  let best: AmountMatch | null = null;
  let m: RegExpExecArray | null;
  while ((m = AMOUNT_RE.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 1), m.index);
    // skip things like dates (12/05), times (3:30), phone/ref numbers glued to letters
    if (/[\d/:-]$/.test(before)) continue;
    const raw = m[2].replace(/,/g, "");
    let amount = Number(raw);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const mult = m[3]?.toLowerCase();
    if (mult === "k") amount *= 1_000;
    if (mult === "m") amount *= 1_000_000;
    const curToken = (m[1] ?? m[4] ?? "").toLowerCase();
    const currency = curToken ? CURRENCY_ALIASES[curToken] ?? null : null;
    // reference numbers are long digit runs without currency markers; skip them
    if (!currency && !mult && /^\d{7,}$/.test(raw)) continue;
    const candidate: AmountMatch = {
      amount: Math.round(amount * 100) / 100,
      currency,
      span: { start: m.index, end: m.index + m[0].length },
    };
    // Prefer an explicitly-marked currency amount (e.g. "PHP 500.00" in an SMS).
    if (!best || (candidate.currency && !best.currency)) best = candidate;
    if (best.currency) break;
  }
  return best;
}

function findDate(text: string, today: string): { date: string; span: Span } | null {
  const rules: { re: RegExp; resolve: (m: RegExpExecArray) => string | null }[] = [
    { re: /\b(today|ngayon|kanina)\b/i, resolve: () => today },
    { re: /\b(yesterday|kahapon)\b/i, resolve: () => addDaysISO(today, -1) },
    { re: /\b(tomorrow|bukas)\b/i, resolve: () => addDaysISO(today, 1) },
    { re: /\b(\d{1,2}) days? ago\b/i, resolve: (m) => addDaysISO(today, -Number(m[1])) },
    { re: /\b(\d{4})-(\d{2})-(\d{2})\b/, resolve: (m) => `${m[1]}-${m[2]}-${m[3]}` },
    {
      // M/D or M/D/YYYY (Philippine usage is month-first)
      re: /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/,
      resolve: (m) => {
        const month = Number(m[1]);
        const day = Number(m[2]);
        if (month < 1 || month > 12 || day < 1 || day > 31) return null;
        let year = m[3] ? Number(m[3]) : Number(today.slice(0, 4));
        if (year < 100) year += 2000;
        return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      },
    },
  ];
  for (const { re, resolve } of rules) {
    const m = re.exec(text);
    if (m) {
      const date = resolve(m);
      if (date) return { date, span: { start: m.index, end: m.index + m[0].length } };
    }
  }
  return null;
}

function accountAliases(a: ParserAccount): string[] {
  const aliases = new Set<string>();
  const name = a.name.toLowerCase().replace(/\[.*?\]/g, "").trim();
  if (name) aliases.add(name);
  const inst = (a.institution ?? "").toLowerCase().trim();
  if (inst) {
    aliases.add(inst);
    for (const alias of INSTITUTION_ALIASES[inst] ?? []) aliases.add(alias);
  }
  for (const [key, list] of Object.entries(INSTITUTION_ALIASES)) {
    if (name.includes(key)) list.forEach((x) => aliases.add(x));
  }
  for (const alias of GENERIC_ACCOUNT_ALIASES[a.account_type] ?? []) aliases.add(alias);
  // A credit card named "BDO Credit Card" should match "bdo card".
  if (a.account_type === "Credit Card" && inst) {
    aliases.add(`${inst} card`);
    aliases.add(`${inst} cc`);
  }
  return [...aliases].filter((x) => x.length >= 2);
}

type AccountHit = { account: ParserAccount; span: Span; alias: string };

function findAccounts(text: string, accounts: ParserAccount[]): AccountHit[] {
  const hits: AccountHit[] = [];
  for (const account of accounts) {
    let best: AccountHit | null = null;
    for (const alias of accountAliases(account)) {
      const span = findPhrase(text, alias);
      if (span && (!best || alias.length > best.alias.length)) best = { account, span, alias };
    }
    if (best) hits.push(best);
  }
  // Resolve overlaps: longer alias wins ("bdo card" beats "bdo"/"card").
  hits.sort((a, b) => b.alias.length - a.alias.length);
  const kept: AccountHit[] = [];
  for (const h of hits) {
    if (!kept.some((k) => h.span.start < k.span.end && k.span.start < h.span.end)) kept.push(h);
  }
  return kept.sort((a, b) => a.span.start - b.span.start);
}

function findCategory(
  text: string,
  ctx: ParserContext,
  preferKind: "expense" | "income" | null,
): { category: ParserCategory; sub: ParserSubcategory | null; span: Span | null } | null {
  const byName = (name: string, kind?: "expense" | "income") =>
    ctx.categories.find((c) => c.name.toLowerCase() === name.toLowerCase() && (!kind || c.kind === kind));

  // 1) explicit subcategory or category names typed by the user
  for (const sub of ctx.subcategories) {
    const span = findPhrase(text, sub.name);
    if (span) {
      const category = ctx.categories.find((c) => c.id === sub.category_id);
      if (category && (!preferKind || category.kind === preferKind)) return { category, sub, span };
    }
  }
  for (const category of ctx.categories) {
    const span = findPhrase(text, category.name);
    if (span && (!preferKind || category.kind === preferKind)) return { category, sub: null, span };
  }

  // 2) merchant / keyword rules (longest keyword wins)
  let best: { rule: Rule; span: Span; len: number } | null = null;
  for (const rule of KEYWORD_RULES) {
    if (preferKind && (rule.kind ?? "expense") !== preferKind) continue;
    for (const word of rule.words) {
      const span = findPhrase(text, word);
      if (span && (!best || word.length > best.len)) best = { rule, span, len: word.length };
    }
  }
  if (best) {
    const category = byName(best.rule.category, best.rule.kind ?? "expense");
    if (category) {
      const sub = best.rule.subcategory
        ? ctx.subcategories.find(
            (s) => s.category_id === category.id && s.name.toLowerCase() === best.rule.subcategory!.toLowerCase(),
          ) ?? null
        : null;
      return { category, sub, span: best.span };
    }
  }
  return null;
}

/** Extract "to MERALCO" / "at JOLLIBEE" style merchants from pasted SMS text. */
function findMerchant(text: string): string | null {
  const m =
    /\b(?:paid|sent|payment)\b.*?\bto\s+([A-Z0-9][A-Za-z0-9&.' -]{1,40}?)(?=\s+(?:via|on|using|with|from|ref|account|\d)|[.,]|$)/i.exec(text) ??
    /\b(?:at|sa)\s+([A-Z][A-Za-z0-9&.' -]{1,40}?)(?=\s+(?:via|on|using|with|ref|\d)|[.,]|$)/.exec(text) ??
    /\breceived\b.*?\bfrom\s+([A-Z0-9][A-Za-z0-9&.' -]{1,40}?)(?=\s+(?:via|on|ref|\d)|[.,]|$)/i.exec(text);
  return m ? m[1].trim() : null;
}

export function parseQuickEntry(input: string, ctx: ParserContext): ParsedTransaction {
  const text = input.replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase();
  const hints: string[] = [];
  const consumed: Span[] = [];

  // --- amount & currency
  const amountMatch = findAmount(text);
  let currency = "PHP";
  if (amountMatch) {
    consumed.push(amountMatch.span);
    if (amountMatch.currency) currency = amountMatch.currency;
  }

  // --- date
  let txDate = ctx.today;
  const dateMatch = findDate(text, ctx.today);
  if (dateMatch && (!amountMatch || dateMatch.span.end <= amountMatch.span.start || dateMatch.span.start >= amountMatch.span.end)) {
    txDate = dateMatch.date;
    consumed.push(dateMatch.span);
    if (txDate !== ctx.today) hints.push(`Date: ${txDate}`);
  }

  // --- status
  let status: ParsedTransaction["status"] = "Paid";
  const statusMatch = /\b(planned|plan|scheduled|upcoming|pending|pa-?deliver|on hold)\b/i.exec(text);
  if (statusMatch) {
    status = /pending|deliver|hold/i.test(statusMatch[1]) ? "Pending" : "Planned";
    consumed.push({ start: statusMatch.index, end: statusMatch.index + statusMatch[0].length });
    hints.push(`Status: ${status}`);
  }

  // --- transaction type
  let txType: TxTypeName = "Expense";
  for (const rule of TYPE_RULES) {
    const hit = rule.patterns.map((re) => re.exec(text)).find(Boolean);
    if (hit) {
      txType = rule.type;
      if (rule.type !== "Investment Buy" && rule.type !== "Investment Sell") {
        consumed.push({ start: hit.index, end: hit.index + hit[0].length });
      }
      break;
    }
  }

  // --- accounts
  const accountHits = findAccounts(lower, ctx.accounts);
  let accountId: string | null = null;
  let toAccountId: string | null = null;
  if (accountHits.length > 0) {
    const toHit = accountHits.find((h) => /\b(to|into|papunta sa|->|→)\s*$/i.test(lower.slice(0, h.span.start)));
    if (accountHits.length >= 2 && (toHit || txType === "Transfer")) {
      const dest = toHit ?? accountHits[1];
      const src = accountHits.find((h) => h !== dest) ?? accountHits[0];
      accountId = src.account.id;
      toAccountId = dest.account.id;
      if (txType === "Expense") txType = "Transfer";
      if (dest.account.account_type === "Credit Card" && txType === "Transfer") txType = "Debt Payment";
    } else {
      accountId = accountHits[0].account.id;
    }
    accountHits.forEach((h) => consumed.push(h.span));
    if (!amountMatch?.currency) {
      const src = ctx.accounts.find((a) => a.id === accountId);
      if (src && src.currency_code !== "PHP") currency = src.currency_code;
    }
  }

  // --- category (expense/income only)
  let categoryId: string | null = null;
  let subcategoryId: string | null = null;
  if (txType === "Expense" || txType === "Income") {
    const prefer = txType === "Income" ? "income" : null;
    const cat = findCategory(text, ctx, prefer);
    if (cat) {
      // an income keyword ("salary") flips a default Expense to Income
      if (cat.category.kind === "income" && txType === "Expense") txType = "Income";
      if (cat.category.kind === (txType === "Income" ? "income" : "expense")) {
        categoryId = cat.category.id;
        subcategoryId = cat.sub?.id ?? null;
        // The matched merchant word ("Grab", "Jollibee") stays in the description.
      }
    }
  }

  // --- description: merchant from SMS, else leftover words
  let description = findMerchant(text) ?? "";
  if (!description) {
    const keep: string[] = [];
    let cursor = 0;
    const spans = [...consumed].sort((a, b) => a.start - b.start);
    for (const s of spans) {
      if (s.start > cursor) keep.push(text.slice(cursor, s.start));
      cursor = Math.max(cursor, s.end);
    }
    keep.push(text.slice(cursor));
    description = keep
      .join(" ")
      .split(/\s+/)
      .filter((w) => w && !STOP_WORDS.has(w.toLowerCase().replace(/[^a-z]/g, "")) && !/^[+\-→>.,:;]+$/.test(w))
      .join(" ")
      .replace(/^[,.\s]+|[,.\s]+$/g, "");
  }
  if (!description) {
    const cat = ctx.categories.find((c) => c.id === categoryId);
    const sub = ctx.subcategories.find((s) => s.id === subcategoryId);
    description = sub?.name ?? cat?.name ?? (txType === "Expense" ? "" : txType);
  }
  description = titleCase(description).slice(0, 80);

  if (txType !== "Expense") hints.unshift(`Type: ${txType}`);
  if (currency !== "PHP") hints.push(`Currency: ${currency}`);
  if (!amountMatch) hints.push("No amount found");

  return {
    tx_type: txType,
    amount: amountMatch?.amount ?? null,
    currency_code: currency,
    description,
    account_id: accountId,
    to_account_id: toAccountId,
    category_id: categoryId,
    subcategory_id: subcategoryId,
    tx_date: txDate,
    status,
    hints,
  };
}
