const formatters = new Map<string, Intl.NumberFormat>();

function currencyFormatter(code: string, compact: boolean): Intl.NumberFormat {
  const key = `${code}:${compact}`;
  let f = formatters.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: code,
        notation: compact ? "compact" : "standard",
        maximumFractionDigits: compact ? 1 : code === "JPY" ? 0 : 2,
        minimumFractionDigits: compact ? 0 : code === "JPY" ? 0 : 2,
      });
    } catch {
      // Unknown ISO code: fall back to a plain number with the code prefix.
      const plain = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
      f = { format: (n: number) => `${code} ${plain.format(n)}` } as Intl.NumberFormat;
    }
    formatters.set(key, f);
  }
  return f;
}

/** ₱1,234.56 by default; any ISO currency code supported by Intl. */
export function formatMoney(
  amount: number | null | undefined,
  code: string = "PHP",
  opts: { compact?: boolean; signed?: boolean } = {},
): string {
  const n = Number(amount ?? 0);
  const text = currencyFormatter(code, Boolean(opts.compact)).format(Math.abs(n));
  if (n < 0) return `−${text}`;
  if (opts.signed && n > 0) return `+${text}`;
  return text;
}

export const formatPHP = (amount: number | null | undefined, opts?: { compact?: boolean; signed?: boolean }) =>
  formatMoney(amount, "PHP", opts);

export function formatNumber(n: number | null | undefined, maxDigits = 2): string {
  return new Intl.NumberFormat("en-PH", { maximumFractionDigits: maxDigits }).format(Number(n ?? 0));
}

export function formatPct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return `${Number(n).toFixed(digits)}%`;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
