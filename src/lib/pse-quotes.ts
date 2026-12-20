/**
 * Pure helpers for PH stock (PSE) prices read from the shared
 * "market_quotes_PSEI" table. No imports: unit-tested in pse-quotes.test.ts.
 * The database reads live in lib/actions/investments.ts.
 */

export const PSE_QUOTES_TABLE = "market_quotes_PSEI";

export type PseQuoteRow = {
  symbol: string;
  quote_date: string;
  close_value: number | null;
  currency: string | null;
};

export type PseQuote = {
  /** Closing price in PHP, rounded to 4 decimals (PSE's smallest tick). */
  price: number;
  /** ISO timestamp stored as the holding's price_updated_at: noon Manila on the quote date. */
  asOf: string;
};

/**
 * A usable PHP quote, or null. Rejects missing, zero, negative or non-numeric
 * closes, non-PHP currencies and malformed dates, so a holding is never
 * re-priced to 0 or to a wrong currency.
 */
export function toPseQuote(row: PseQuoteRow | null | undefined): PseQuote | null {
  if (!row) return null;
  const close = Number(row.close_value);
  if (row.close_value === null || !Number.isFinite(close) || close <= 0) return null;
  const currency = (row.currency ?? "").trim().toUpperCase();
  if (currency !== "" && currency !== "PHP") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.quote_date ?? "")) return null;
  const asOf = Date.parse(`${row.quote_date}T12:00:00+08:00`);
  if (!Number.isFinite(asOf)) return null;
  // close_value is a `real` (float4): round away float noise like 32.4500007.
  return { price: Math.round(close * 1e4) / 1e4, asOf: new Date(asOf).toISOString() };
}

/**
 * True when the quote should replace the holding's price: the quote is newer
 * than the price on file, or it is the same quote date with a different close
 * (the table was corrected). A price typed in by hand after the latest quote
 * is kept until a newer quote arrives.
 */
export function needsPseUpdate(
  holding: { current_price_usd: number; price_updated_at: string | null },
  quote: PseQuote,
): boolean {
  const held = holding.price_updated_at ? Date.parse(holding.price_updated_at) : NaN;
  const q = Date.parse(quote.asOf);
  if (!Number.isFinite(held) || q > held) return true;
  return q === held && Number(holding.current_price_usd) !== quote.price;
}
