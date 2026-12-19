/** RFC 4180 CSV with a UTF-8 BOM so Excel shows ₱ correctly. */
export function toCSV(rows: Record<string, unknown>[], columns?: string[]): string {
  const cols = columns ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const escape = (value: unknown): string => {
    if (value === null || value === undefined) return "";
    let s = typeof value === "object" ? JSON.stringify(value) : String(value);
    // Neutralise spreadsheet formula injection (=, +, -, @ at the start of text).
    if (/^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s))) s = `'${s}`;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.map(escape).join(","), ...rows.map((r) => cols.map((c) => escape(r[c])).join(","))];
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
