import { NextResponse, type NextRequest } from "next/server";
import { toCSV } from "@/lib/csv";
import { todayISO } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { applyTxFilters, parseTxFilters } from "@/lib/tx-filters";

const TABLES = [
  "config_currencies",
  "accounts",
  "categories",
  "subcategories",
  "transactions",
  "budgets",
  "recurring_items",
  "savings_goals",
  "debts_receivables",
  "investments",
] as const;
type Table = (typeof TABLES)[number];

/**
 * GET /api/export?dataset=<table|all>&format=<csv|json>[&transaction filters]
 * Reads with the caller's session, so RLS limits the export to their rows.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const dataset = params.get("dataset") ?? "transactions";
  const format = params.get("format") === "json" ? "json" : "csv";

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const stamp = todayISO();
  const headers = (name: string, type: string) => ({
    "Content-Type": type,
    "Content-Disposition": `attachment; filename="${name}"`,
    "Cache-Control": "no-store",
  });

  if (dataset === "all") {
    const entries = await Promise.all(
      TABLES.map(async (t) => {
        const { data, error } = await supabase.from(t).select("*").limit(50000);
        return [t, error ? { error: error.message } : data] as const;
      }),
    );
    const profile = await supabase.from("profiles").select("*").maybeSingle();
    const backup = {
      app: "tarsi-budget-tracker",
      version: 1,
      exported_at: new Date().toISOString(),
      profile: profile.data,
      ...Object.fromEntries(entries),
    };
    return new NextResponse(JSON.stringify(backup, null, 2), {
      headers: headers(`tarsi-backup-${stamp}.json`, "application/json; charset=utf-8"),
    });
  }

  if (!(TABLES as readonly string[]).includes(dataset)) {
    return NextResponse.json({ error: "Unknown dataset" }, { status: 400 });
  }
  const table = dataset as Table;

  let rows: Record<string, unknown>[];
  if (table === "transactions") {
    const filters = parseTxFilters(params);
    const [txs, accounts, categories, subcategories] = await Promise.all([
      applyTxFilters(supabase.from("transactions").select("*"), filters)
        .order("tx_date", { ascending: false })
        .limit(50000),
      supabase.from("accounts").select("id, name"),
      supabase.from("categories").select("id, name"),
      supabase.from("subcategories").select("id, name"),
    ]);
    if (txs.error) return NextResponse.json({ error: txs.error.message }, { status: 500 });
    const name = (list: { id: string; name: string }[] | null) => new Map((list ?? []).map((x) => [x.id, x.name]));
    const acc = name(accounts.data);
    const cat = name(categories.data);
    const sub = name(subcategories.data);
    rows = (txs.data ?? []).map((t) => ({
      date: t.tx_date,
      type: t.tx_type,
      description: t.description,
      account: t.account_id ? acc.get(t.account_id) : null,
      to_account: t.to_account_id ? acc.get(t.to_account_id) : null,
      category: t.category_id ? cat.get(t.category_id) : null,
      subcategory: t.subcategory_id ? sub.get(t.subcategory_id) : null,
      amount: t.amount,
      currency: t.currency_code,
      fx_rate_used: t.fx_rate_used,
      amount_php: t.amount_php,
      status: t.status,
      notes: t.notes,
      has_receipt: Boolean(t.receipt_url),
      id: t.id,
    }));
  } else {
    const { data, error } = await supabase.from(table).select("*").limit(50000);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    rows = (data ?? []).map((r: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(r).filter(([key]) => key !== "user_id")),
    );
  }

  if (format === "json") {
    return new NextResponse(JSON.stringify(rows, null, 2), {
      headers: headers(`tarsi-${table}-${stamp}.json`, "application/json; charset=utf-8"),
    });
  }
  return new NextResponse(toCSV(rows), { headers: headers(`tarsi-${table}-${stamp}.csv`, "text/csv; charset=utf-8") });
}
