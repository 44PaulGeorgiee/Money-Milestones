/**
 * Thousands separators while typing an amount: "10043" → "10,043", "1234567.891" → "1,234,567.891".
 * Works inside calculator expressions ("20000+1500" → "20,000+1,500", "20k" stays). Text with other letters
 * (a Quick Add phrase like "grab 1500 gcash 2026") is left alone. Commas are display-only: the calculator
 * (`evaluateExpression`) and the server's `num()` ignore them.
 */
const AMOUNT_CHARS = /^[\d\s.,+\-*/()×÷xXkKmM₱$]*$/;

export function groupDigits(text: string): string {
  if (!AMOUNT_CHARS.test(text)) return text;
  // Each number: integer digits (commas allowed), optional decimal part. Only the integer part is grouped.
  return text.replace(/\d[\d,]*(\.\d*)?/g, (match) => {
    const dot = match.indexOf(".");
    const int = (dot === -1 ? match : match.slice(0, dot)).replace(/,/g, "");
    const dec = dot === -1 ? "" : match.slice(dot);
    return int.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + dec;
  });
}

/** Formats `text` and moves the caret so it stays after the same character the user was typing. */
export function formatAmountInput(text: string, caret: number): { value: string; caret: number } {
  const value = groupDigits(text);
  if (value === text) return { value, caret };
  const kept = text.slice(0, caret).replace(/,/g, "").length;
  let seen = 0;
  let pos = 0;
  while (pos < value.length && seen < kept) {
    if (value[pos] !== ",") seen++;
    pos++;
  }
  return { value, caret: pos };
}
