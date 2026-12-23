import { LineChart, Pencil, Plus, RefreshCw, Tag, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { InvestmentForm, PriceForm } from "@/components/forms/investment-forms";
import { Badge, Card, CardTitle, EmptyState, PageHeader, PageSkeleton } from "@/components/ui";
import { PriceAutoRefresh } from "@/components/investments/price-auto-refresh";
import { AsOf } from "@/components/as-of";
import { deleteInvestment, refreshCryptoPrices, refreshPsePrices } from "@/lib/actions/investments";
import { coingeckoKey } from "@/lib/coingecko";
import { COINGECKO_ATTRIBUTION_URL, CRYPTO_STALE_MINUTES, hasStaleCrypto } from "@/lib/crypto-prices";
import { getDisplay, getProfile, getRefData, requireUser, unwrap } from "@/lib/data";
import type { InvestmentHolding } from "@/lib/database.types";
import { nowMs } from "@/lib/dates";
import { formatNumber, formatPct } from "@/lib/format";
import { type Display, revalueHoldings } from "@/lib/display";
import { ratesNeedRefresh } from "@/lib/net-worth";

export const metadata: Metadata = { title: "Investments" };

export default function InvestmentsPage() {
  return (
    <Suspense
      fallback={
        <>
          <PageHeader title="Investments" />
          <PageSkeleton cards={4} />
        </>
      }
    >
      <InvestmentsContent />
    </Suspense>
  );
}

function AllocationBars({
  rows,
  label,
  money,
}: {
  rows: { name: string; pct: number; value: number }[];
  label: string;
  money: Display["money"];
}) {
  return (
    <ul className="space-y-2.5" aria-label={label}>
      {rows.map((r) => (
        <li key={r.name}>
          <div className="mb-1 flex justify-between gap-2 text-xs">
            <span className="font-medium">{r.name}</span>
            <span className="tabular text-muted">
              {money(r.value, { compact: true })} · {formatPct(r.pct)}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            <div className="progress-fill h-full rounded-full bg-series-1" style={{ width: `${Math.max(r.pct, 0.5)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

async function InvestmentsContent() {
  const { supabase } = await requireUser();
  const [ref, profile, d] = await Promise.all([getRefData(), getProfile(), getDisplay()]);
  const usd = ref.currencies.find((c) => c.code === "USD");
  const usdRate = usd ? Number(usd.fx_rate_to_php) : null;
  // Valued at today's rate here, so it's right whether or not the database view is up to date.
  const holdings = revalueHoldings(
    unwrap(await supabase.from("investment_holdings").select("*"), "investments") as InvestmentHolding[],
    usdRate,
  );
  const accounts = ref.accounts.filter((a) => !a.is_archived).map((a) => ({ id: a.id, name: a.name }));

  const value = holdings.reduce((s, h) => s + Number(h.market_value_php), 0);
  const cost = holdings.reduce((s, h) => s + Number(h.cost_basis_php), 0);
  const gain = value - cost;
  const rateNow = (h: (typeof holdings)[number]) => h.fx_rate_current;
  const fxGainOf = (h: (typeof holdings)[number]) => h.fx_gain_php;
  const fxGain = holdings.reduce((s, h) => s + fxGainOf(h), 0);
  const crypto = holdings.filter((h) => h.asset_type === "Crypto");
  const phStocks = holdings.filter((h) => h.asset_type === "PH Stock");
  const liveCrypto = Boolean(coingeckoKey()) && crypto.length > 0;
  const cryptoStale = liveCrypto && hasStaleCrypto(crypto);
  const tz = profile?.timezone ?? "Asia/Manila";
  const now = nowMs();
  const usdRow = usd
    ? { ...usd, fx_rate_to_php: Number(usd.fx_rate_to_php), rate_as_of: usd.rate_as_of ?? usd.updated_at, rate_source: usd.rate_source ?? ("manual" as const) }
    : undefined;
  const hasUsd = holdings.some((h) => h.quote_currency === "USD");
  // USD-priced holdings follow today's rate: fetch a new one in the background when it's 12+ h old.
  const fxStale = hasUsd && usdRow ? ratesNeedRefresh([usdRow], ["USD"], now) : false;

  const TYPE_LABEL = { "US Stock": "US Stocks", "PH Stock": "PH Stocks", Crypto: "Crypto" } as const;
  const byType = (["US Stock", "PH Stock", "Crypto"] as const)
    .map((t) => {
      const v = holdings.filter((h) => h.asset_type === t).reduce((s, h) => s + Number(h.market_value_php), 0);
      return { name: TYPE_LABEL[t], value: v, pct: value > 0 ? (v / value) * 100 : 0 };
    })
    .filter((r) => r.value > 0);

  return (
    <>
      <PageHeader
        title="Investments"
        description="US stocks, PH stocks (PSE) and crypto, all valued at today's rates."
        actions={
          <>
            {liveCrypto ? (
              <ActionButton action={refreshCryptoPrices.bind(null, false)} variant="secondary" size="md">
                <RefreshCw aria-hidden className="size-4" /> Refresh crypto prices
              </ActionButton>
            ) : null}
            {phStocks.length ? (
              <ActionButton action={refreshPsePrices.bind(null, false)} variant="secondary" size="md">
                <RefreshCw aria-hidden className="size-4" /> Refresh PSE prices
              </ActionButton>
            ) : null}
            <Dialog title="Add holding" trigger={<><Plus aria-hidden className="size-4" /> Add holding</>}>
              <InvestmentForm accounts={accounts} usdRate={usdRate} />
            </Dialog>
          </>
        }
      />

      {liveCrypto || phStocks.length || fxStale ? (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          {liveCrypto ? (
            <span>
              Crypto prices update automatically every {CRYPTO_STALE_MINUTES} minutes. Data provided by{" "}
              <a href={COINGECKO_ATTRIBUTION_URL} target="_blank" rel="noopener noreferrer" className="underline">
                CoinGecko
              </a>
              .
            </span>
          ) : null}
          {phStocks.length ? <span>PH stock prices use the latest close in your PSE quotes table.</span> : null}
          <PriceAutoRefresh cryptoStale={cryptoStale} pse={phStocks.length > 0} fxStale={fxStale} showStatus />
        </div>
      ) : null}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <p className="text-xs text-muted">Portfolio value</p>
          <p className="tabular mt-1 text-lg font-semibold">{d.money(value)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Cost basis (what you paid)</p>
          <p className="tabular mt-1 text-lg font-semibold">{d.money(cost)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Unrealized gain/loss</p>
          <p className={`tabular mt-1 text-lg font-semibold ${gain < 0 ? "text-critical" : "text-good"}`}>
            {d.money(gain, { signed: true })}
          </p>
          <p className="tabular text-xs text-muted">{cost > 0 ? formatPct((gain / cost) * 100, 2) : "—"}</p>
          {hasUsd && Math.abs(fxGain) >= 0.005 ? (
            <p className="tabular text-[11px] text-muted">
              price {d.money(gain - fxGain, { signed: true })} · peso {d.money(fxGain, { signed: true })}
            </p>
          ) : null}
        </Card>
        <Card>
          <p className="text-xs text-muted">USD → PHP today</p>
          <p className="tabular mt-1 text-lg font-semibold">{usdRate ? `₱${usdRate.toFixed(4)}` : "Not set"}</p>
          {usdRow ? (
            <AsOf
              iso={usdRow.rate_as_of}
              timeZone={tz}
              source={usdRow.rate_source === "api" ? "updates automatically" : "set by you"}
              className="block text-[11px] text-muted"
            />
          ) : null}
        </Card>
      </div>

      {holdings.length === 0 ? (
        <EmptyState icon={LineChart} title="No holdings yet">
          Add US stocks, PH stocks or crypto with your average buy price; update prices anytime.
        </EmptyState>
      ) : (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <Card className="overflow-x-auto p-0 sm:p-0">
            <table className="w-full min-w-[46rem] text-sm">
              <caption className="sr-only">Holdings</caption>
              <thead className="border-b border-border text-left text-xs text-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Holding</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Qty</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Avg / Price</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Value ({d.code})</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Gain/Loss</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Alloc.</th>
                  <th scope="col" className="px-2 py-2"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {holdings.map((h) => {
                  const g = Number(h.gain_loss_php);
                  const qc = h.quote_currency === "PHP" ? "PHP" : "USD";
                  // Everything in pesos: average at the rate you bought at, price at today's rate.
                  const avgPhp = Number(h.avg_buy_price_usd) * (qc === "USD" ? Number(h.fx_rate_usd_to_php) : 1);
                  const pricePhp = Number(h.current_price_usd) * (qc === "USD" ? rateNow(h) : 1);
                  return (
                    <tr key={h.id}>
                      <th scope="row" className="px-4 py-2.5 text-left font-normal">
                        <span className="font-semibold">{h.ticker}</span> <Badge>{h.asset_type}</Badge>
                        {h.name ? <span className="block text-xs text-muted">{h.name}</span> : null}
                      </th>
                      <td className="tabular px-2 text-right">{formatNumber(h.quantity, 8)}</td>
                      <td className="tabular px-2 text-right">
                        <span className="text-muted">{d.money(avgPhp)}</span>
                        <span className="block">{d.money(pricePhp)}</span>
                      </td>
                      <td className="tabular px-2 text-right">
                        <span className="font-medium">{d.money(h.market_value_php)}</span>
                      </td>
                      <td className={`tabular px-2 text-right ${g < 0 ? "text-critical" : "text-good"}`}>
                        {d.money(g, { signed: true })}
                        <span className="block text-xs">{h.gain_loss_pct !== null ? formatPct(h.gain_loss_pct, 2) : "—"}</span>
                        {qc === "USD" && Math.abs(fxGainOf(h)) >= 0.005 ? (
                          <span className="block text-[10px] text-muted">
                            peso {d.money(fxGainOf(h), { signed: true })}
                          </span>
                        ) : null}
                      </td>
                      <td className="tabular px-2 text-right">{formatPct(h.allocation_pct)}</td>
                      <td className="px-2">
                        <div className="flex justify-end">
                          <Dialog title={`Update ${h.ticker} price`} trigger={<Tag aria-hidden className="size-3.5" />} triggerLabel="Update price" triggerVariant="ghost" triggerSize="sm">
                            <PriceForm id={h.id} ticker={h.ticker} current={h.current_price_usd} currency={qc} />
                          </Dialog>
                          <Dialog title={`Edit ${h.ticker}`} trigger={<Pencil aria-hidden className="size-3.5" />} triggerLabel="Edit holding" triggerVariant="ghost" triggerSize="sm">
                            <InvestmentForm accounts={accounts} usdRate={usdRate} initial={h} />
                          </Dialog>
                          <ActionButton action={deleteInvestment.bind(null, h.id)} confirm={`Remove ${h.ticker}?`} label="Remove holding">
                            <Trash2 aria-hidden className="size-3.5" />
                          </ActionButton>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
          <div className="space-y-5">
            <Card>
              <CardTitle>Allocation by holding</CardTitle>
              <AllocationBars
                money={d.money}
                label="Allocation by holding"
                rows={holdings.map((h) => ({ name: h.ticker, value: Number(h.market_value_php), pct: Number(h.allocation_pct) }))}
              />
            </Card>
            {byType.length > 1 ? (
              <Card>
                <CardTitle>By asset type</CardTitle>
                <AllocationBars money={d.money} label="Allocation by asset type" rows={byType} />
              </Card>
            ) : null}
          </div>
        </div>
      )}
    </>
  );
}
