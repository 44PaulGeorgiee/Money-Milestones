/**
 * Safe arithmetic evaluator for the quick calculator in amount fields.
 * Supports + - * / ( ), unary minus, decimals, thousands commas and k/m
 * suffixes ("1.5k" = 1500). No eval(); returns null on any invalid input.
 */

type Token = { kind: "num"; value: number } | { kind: "op"; value: string };

function tokenize(input: string): Token[] | null {
  const src = input.replace(/[₱$,\s]/g, "").replace(/×|x/gi, "*").replace(/÷/g, "/");
  const tokens: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      const raw = src.slice(i, j);
      if ((raw.match(/\./g) ?? []).length > 1) return null;
      let value = Number(raw);
      if (Number.isNaN(value)) return null;
      const suffix = src[j]?.toLowerCase();
      if (suffix === "k") {
        value *= 1_000;
        j++;
      } else if (suffix === "m") {
        value *= 1_000_000;
        j++;
      }
      tokens.push({ kind: "num", value });
      i = j;
    } else if ("+-*/()%".includes(ch)) {
      tokens.push({ kind: "op", value: ch });
      i++;
    } else {
      return null;
    }
  }
  return tokens;
}

/** Recursive-descent parser: expr := term (('+'|'-') term)* ; term := factor (('*'|'/') factor)* */
export function evaluateExpression(input: string, decimals = 2): number | null {
  if (!input || !input.trim()) return null;
  const tokens = tokenize(input);
  if (!tokens || tokens.length === 0) return null;
  let pos = 0;

  const peek = () => tokens[pos];
  const isOp = (v: string) => {
    const t = peek();
    return t?.kind === "op" && t.value === v;
  };

  function factor(): number | null {
    if (isOp("-")) {
      pos++;
      const v = factor();
      return v === null ? null : -v;
    }
    if (isOp("+")) {
      pos++;
      return factor();
    }
    if (isOp("(")) {
      pos++;
      const v = expr();
      if (v === null || !isOp(")")) return null;
      pos++;
      return postfix(v);
    }
    const t = peek();
    if (t?.kind === "num") {
      pos++;
      return postfix(t.value);
    }
    return null;
  }

  function postfix(v: number): number {
    // "15%" -> 0.15 (useful for "1200*12%")
    if (isOp("%")) {
      pos++;
      return v / 100;
    }
    return v;
  }

  function term(): number | null {
    let left = factor();
    while (left !== null && (isOp("*") || isOp("/"))) {
      const op = (peek() as { value: string }).value;
      pos++;
      const right = factor();
      if (right === null) return null;
      if (op === "/" && right === 0) return null;
      left = op === "*" ? left * right : left / right;
    }
    return left;
  }

  function expr(): number | null {
    let left = term();
    while (left !== null && (isOp("+") || isOp("-"))) {
      const op = (peek() as { value: string }).value;
      pos++;
      const right = term();
      if (right === null) return null;
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  const result = expr();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) return null;
  const f = 10 ** decimals;
  return Math.round((result + Number.EPSILON) * f) / f;
}

/** True when the string contains an operator (so the UI can show a preview). */
export function looksLikeExpression(input: string): boolean {
  return /\d\s*[-+*/x×÷%]\s*[\d(]/i.test(input) || /\d(\.\d+)?k\b/i.test(input);
}
