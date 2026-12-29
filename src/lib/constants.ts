import type {
  AccountType,
  AssetType,
  DebtDirection,
  Frequency,
  RecurringType,
  TxStatus,
  TxType,
} from "./database.types";

export const TX_TYPES: TxType[] = [
  "Expense",
  "Income",
  "Transfer",
  "Debt Payment",
  "Lending",
  "Repayment",
  "Investment Buy",
  "Investment Sell",
];

export const TX_TYPE_HELP: Record<TxType, string> = {
  Expense: "Money spent from an account",
  Income: "Money received into an account",
  Transfer: "Move money between your own accounts",
  "Debt Payment": "Pay a loan or credit card (optionally into the card account)",
  Lending: "You lent money (utang owed to you)",
  Repayment: "Someone paid back what they owed you",
  "Investment Buy": "Cash used to buy stocks or crypto",
  "Investment Sell": "Cash received from selling stocks or crypto",
};

/** +1 adds to account_id, -1 subtracts. Mirrors the account_balances view. */
export function txSign(type: TxType): 1 | -1 {
  return type === "Income" || type === "Repayment" || type === "Investment Sell" ? 1 : -1;
}

export const TX_NEEDS_CATEGORY: TxType[] = ["Expense", "Income"];
export const TX_USES_TO_ACCOUNT: TxType[] = ["Transfer", "Debt Payment"];

export const TX_STATUSES: TxStatus[] = ["Paid", "Planned", "Pending"];

export const ACCOUNT_TYPES: AccountType[] = ["Cash", "Bank", "E-Wallet", "Credit Card", "Investment", "Other"];

export type AccountTemplate = { label: string; institution: string; type: AccountType; currency?: string };

export const ACCOUNT_TEMPLATES: AccountTemplate[] = [
  { label: "Cash on Hand", institution: "Cash", type: "Cash" },
  { label: "BPI Savings", institution: "BPI", type: "Bank" },
  { label: "BDO Savings", institution: "BDO", type: "Bank" },
  { label: "UnionBank", institution: "UnionBank", type: "Bank" },
  { label: "Metrobank", institution: "Metrobank", type: "Bank" },
  { label: "Security Bank", institution: "Security Bank", type: "Bank" },
  { label: "Landbank", institution: "Landbank", type: "Bank" },
  { label: "PNB Savings", institution: "PNB", type: "Bank" },
  { label: "Chinabank", institution: "Chinabank", type: "Bank" },
  { label: "RCBC", institution: "RCBC", type: "Bank" },
  { label: "GoTyme", institution: "GoTyme", type: "Bank" },
  { label: "SeaBank", institution: "SeaBank", type: "Bank" },
  { label: "CIMB", institution: "CIMB", type: "Bank" },
  { label: "Tonik", institution: "Tonik", type: "Bank" },
  { label: "Maya Savings", institution: "Maya", type: "Bank" },
  { label: "GCash", institution: "GCash", type: "E-Wallet" },
  { label: "Maya Wallet", institution: "Maya", type: "E-Wallet" },
  { label: "ShopeePay", institution: "ShopeePay", type: "E-Wallet" },
  { label: "GrabPay", institution: "GrabPay", type: "E-Wallet" },
  { label: "Coins.ph", institution: "Coins.ph", type: "E-Wallet" },
  { label: "BPI Credit Card", institution: "BPI", type: "Credit Card" },
  { label: "BDO Credit Card", institution: "BDO", type: "Credit Card" },
  { label: "Metrobank Credit Card", institution: "Metrobank", type: "Credit Card" },
  { label: "UnionBank Credit Card", institution: "UnionBank", type: "Credit Card" },
  { label: "Security Bank Credit Card", institution: "Security Bank", type: "Credit Card" },
  { label: "RCBC Credit Card", institution: "RCBC", type: "Credit Card" },
  { label: "Wise USD", institution: "Wise", type: "Bank", currency: "USD" },
  { label: "DragonFi", institution: "DragonFi", type: "Investment" },
  { label: "COL Financial", institution: "COL Financial", type: "Investment" },
  { label: "BPI Trade", institution: "BPI Trade", type: "Investment" },
  { label: "FirstMetroSec", institution: "FirstMetroSec", type: "Investment" },
  { label: "GoTrade", institution: "GoTrade", type: "Investment", currency: "USD" },
  { label: "Brokerage (USD)", institution: "Broker", type: "Investment", currency: "USD" },
  { label: "Crypto Exchange", institution: "Exchange", type: "Investment", currency: "USD" },
];

/** One-tap wallet setup in Quick Add: the most common PH wallets, in display order. */
export const QUICK_WALLET_PRESETS = [
  "GCash",
  "Maya Wallet",
  "Cash on Hand",
  "BPI Savings",
  "BDO Savings",
  "PNB Savings",
  "UnionBank",
  "GoTyme",
  "SeaBank",
  "Maya Savings",
  "DragonFi",
  "COL Financial",
  "GoTrade",
  "Coins.ph",
] as const;

export const RECURRING_TYPES: RecurringType[] = ["Bill", "Subscription", "Installment", "Income"];
export const FREQUENCIES: Frequency[] = ["Weekly", "Biweekly", "Monthly", "Days of month", "Quarterly", "Yearly", "Once"];

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** "15th & 30th of the month", "Monthly", …; the form's option label for "Days of month" when no days are given. */
export function frequencyLabel(frequency: Frequency, days?: readonly number[] | null): string {
  if (frequency !== "Days of month") return frequency;
  const list = [...new Set(days ?? [])].sort((a, b) => a - b);
  if (!list.length) return "Specific days of the month";
  const names = list.map((d) => (d === 31 ? "last day" : ordinal(d)));
  return `${names.length > 1 ? `${names.slice(0, -1).join(", ")} & ${names.at(-1)}` : names[0]} of the month`;
}
export const ASSET_TYPES: AssetType[] = ["US Stock", "PH Stock", "Crypto"];

/** Currency an asset type is priced in. PH stocks (PSE) trade in pesos; the rest in USD. */
export function quoteCurrency(assetType: AssetType): "PHP" | "USD" {
  return assetType === "PH Stock" ? "PHP" : "USD";
}
export const DEBT_DIRECTIONS: DebtDirection[] = ["Debt Owed", "Receivable"];

/** Budget thresholds; must match the budget_status view. */
export const BUDGET_NEAR_LIMIT_PCT = 80;
