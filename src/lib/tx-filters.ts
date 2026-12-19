import { TX_STATUSES, TX_TYPES } from "./constants";
import type { TxStatus, TxType } from "./database.types";
import { isISODate } from "./dates";

export type TxFilters = {
  q?: string;
  type?: TxType;
  status?: TxStatus;
  account?: string;
  category?: string;
  from?: string;
  to?: string;
  page: number;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function get(params: Params, key: string): string | undefined {
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
  const v = params[key];
  return (Array.isArray(v) ? v[0] : v) || undefined;
}

/** Validates untrusted query-string filters; invalid values are dropped. */
export function parseTxFilters(params: Params): TxFilters {
  const type = get(params, "type");
  const status = get(params, "status");
  const account = get(params, "account");
  const category = get(params, "category");
  const from = get(params, "from");
  const to = get(params, "to");
  // PostgREST `or` filters use , ( ) as syntax; strip them and wildcard chars from search text.
  const q = get(params, "q")?.replace(/[,()%*\\]/g, " ").trim().slice(0, 80);
  const page = Math.max(1, Math.min(1000, Number.parseInt(get(params, "page") ?? "1", 10) || 1));
  return {
    q: q || undefined,
    type: type && (TX_TYPES as string[]).includes(type) ? (type as TxType) : undefined,
    status: status && (TX_STATUSES as string[]).includes(status) ? (status as TxStatus) : undefined,
    account: account && UUID_RE.test(account) ? account : undefined,
    category: category === "none" || (category && UUID_RE.test(category)) ? category : undefined,
    from: from && isISODate(from) ? from : undefined,
    to: to && isISODate(to) ? to : undefined,
    page,
  };
}

/** Minimal structural type of a PostgREST filter builder. */
export interface Filterable<Self> {
  eq(column: string, value: string): Self;
  gte(column: string, value: string): Self;
  lte(column: string, value: string): Self;
  is(column: string, value: null): Self;
  or(filters: string): Self;
}

export function applyTxFilters<Q extends Filterable<Q>>(query: Q, f: TxFilters): Q {
  let q = query;
  if (f.type) q = q.eq("tx_type", f.type);
  if (f.status) q = q.eq("status", f.status);
  if (f.account) q = q.or(`account_id.eq.${f.account},to_account_id.eq.${f.account}`);
  if (f.category === "none") q = q.is("category_id", null);
  else if (f.category) q = q.eq("category_id", f.category);
  if (f.from) q = q.gte("tx_date", f.from);
  if (f.to) q = q.lte("tx_date", f.to);
  if (f.q) q = q.or(`description.ilike.*${f.q}*,notes.ilike.*${f.q}*`);
  return q;
}

export function filtersToQuery(f: Partial<TxFilters>, overrides: Partial<TxFilters> = {}): string {
  const merged = { ...f, ...overrides };
  const sp = new URLSearchParams();
  for (const key of ["q", "type", "status", "account", "category", "from", "to"] as const) {
    const v = merged[key];
    if (v) sp.set(key, v);
  }
  if (merged.page && merged.page > 1) sp.set("page", String(merged.page));
  const s = sp.toString();
  return s ? `?${s}` : "";
}
