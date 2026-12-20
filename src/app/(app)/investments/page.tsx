import { LineChart, Pencil, Plus, RefreshCw, Tag, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionButton } from "@/components/action-form";
import { Dialog } from "@/components/dialog";
import { InvestmentForm, PriceForm } from "@/components/forms/investment-forms";
import { Badge, Card, CardTitle, EmptyState, PageHeader, PageSkeleton } from "@/components/ui";
import { PriceAutoRefresh } from "@/components/investments/price-auto-refresh";
import { applyUsdRateToHoldings, deleteInvestment, refreshCryptoPrices, refreshPsePrices } from "@/lib/actions/investments";
import { coingeckoKey } from "@/lib/coingecko";
import { COINGECKO_ATTRIBUTION_URL, CRYPTO_STALE_MINUTES, hasStaleCrypto } from "@/lib/crypto-prices";
import { getProfile, getRefData, requireUser, unwrap } from "@/lib/data";
import { type DisplayCurrency, fromPhp, isFxStale, resolveDisplayCurrency, unitPriceIn } from "@/lib/display-currency";
import type { InvestmentHolding } from "@/lib/database.types";
import { formatMoney, formatNumber, formatPct, formatPHP } from "@/lib/format";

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
  display,
}: {
  rows: { name: string; pct: number; value: number }[];
  label: string;
  display: DisplayCurrency;
}) {
  return (
    <ul className="space-y-2.5" aria-label={label}>
      {rows.map((r) => (
        <li key={r.name}>
          <div className="mb-1 flex justify-between gap-2 text-xs">
            <span className="font-medium">{r.name}</span>
            <span className="tabular text-muted">
              {formatMoney(fromPhp(r.value, display), display.code, { compact: true })} · {formatPct(r.pct)}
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
  const [ref, profile] = await Promise.all([getRefData(), getProfile()]);
  const holdings = unwrap(
    await supabase.from("investment_holdings").select("*").order("market_value_php", { ascending: false }),
    "investments",
  ) as InvestmentHolding[];

  const usd = ref.currencies.find((c) => c.code === "USD");
  const usdRate = usd ? Number(usd.fx_rate_to_php) : null;
  const accounts = ref.accounts.filter((a) => !a.is_archived).map((a) => ({ id: a.id, name: a.name }));
  // Everything is calculated in pesos; this only chooses the currency it is shown in (Settings, default PHP).
  const display = resolveDisplayCurrency(profile?.display_currency, ref.currencies);
  const inPhp = display.code === "PHP";
  const money = (php: number | null | undefined, opts?: { signed?: boolean }) =>
    formatMoney(fromPhp(php, display), display.code, opts);
  const fxStale = isFxStale(display);

  const value = holdings.reduce((s, h) => s + Number(h.market_value_php), 0);
  const cost = holdings.reduce((s, h) => s + Number(h.cost_basis_php), 0);
  const gain = value - cost;
  // Whole portfolio (incl. peso-priced PH stocks) expressed in USD at the Settings rate.
  const valueUsd = usdRate ? value / usdRate : null;
  const crypto = holdings.filter((h) => h.asset_type === "Crypto");
  const phStocks = holdings.filter((h) => h.asset_type === "PH Stock");
  const liveCrypto = Boolean(coingeckoKey()) && crypto.length > 0;
  const cryptoStale = liveCrypto && hasStaleCrypto(crypto);
  // Price timestamps in the user's timezone (a UTC date can be a day behind in Manila).
  const priceTime = (iso: string, withTime: boolean) =>
    new Intl.DateTimeFormat("en-PH", {
      month: "short",
      day: "numeric",
      ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
      timeZone: profile?.timezone ?? "Asia/Manila",
    } as const).format(new Date(iso));
  // PH stocks are priced in pesos (rate 1) and are never re-valued at the USD rate.
  const staleFx =
    usdRate !== null &&
    holdings.some((h) => h.quote_currency === "USD" && Math.abs(Number(h.fx_rate_usd_to_php) - usdRate) > 0.0001);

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
        description="US stocks, PH stocks (PSE) and crypto, all valued in pesos."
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
            {staleFx ? (
              <ActionButton action={applyUsdRateToHoldings} variant="secondary" size="md">
                <RefreshCw aria-hidden className="size-4" /> Re-value at ₱{usdRate?.toFixed(2)}/USD
              </ActionButton>
            ) : null}
            <Dialog title="Add holding" trigger={<><Plus aria-hidden className="size-4" /> Add holding</>}>
              <InvestmentForm accounts={accounts} usdRate={usdRate} />
            </Dialog>
          </>
        }
      />

      {liveCrypto || phStocks.length ? (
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
      {!inPhp ? (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span>
            Amounts shown in {display.code} at {formatPHP(display.rate)} per 1 {display.code}
            {display.updatedAt ? ` (rate updated ${priceTime(display.updatedAt, true)})` : ""}. Change this in{" "}
            <a href="/settings" className="underline">
              Settings → Currencies
            </a>
            .
          </span>
          {!liveCrypto && !phStocks.length ? (
            <PriceAutoRefresh cryptoStale={false} pse={false} fxStale={fxStale} showStatus />
          ) : null}
        </div>
      ) : null}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <p className="text-xs text-muted">Portfolio value</p>
          <p className="tabular mt-1 text-lg font-semibold">{money(value)}</p>
          {inPhp ? (
            valueUsd !== null ? <p className="tabular text-xs text-muted">≈ {formatMoney(valueUsd, "USD")}</p> : null
          ) : (
            <p className="tabular text-xs text-muted">≈ {formatPHP(value)}</p>
          )}
        </Card>
        <Card>
          <p className="text-xs text-muted">Cost basis</p>
          <p className="tabular mt-1 text-lg font-semibold">{money(cost)}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">Unrealized gain/loss</p>
          <p className={`tabular mt-1 text-lg font-semibold ${gain < 0 ? "text-critical" : "text-good"}`}>
            {money(gain, { signed: true })}
          </p>
          <p className="tabular text-xs text-muted">{cost > 0 ? formatPct((gain / cost) * 100, 2) : "—"}</p>
        </Card>
        <Card>
          <p className="text-xs text-muted">USD → PHP (Settings)</p>
          <p className="tabular mt-1 text-lg font-semibold">{usdRate ? `₱${usdRate.toFixed(4)}` : "Not set"}</p>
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
                  <th scope="col" className="px-2 py-2 text-right font-medium">Value ({display.code})</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Gain/Loss</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Alloc.</th>
                  <th scope="col" className="px-2 py-2"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {holdings.map((h) => {
                  const g = Number(h.gain_loss_php);
                  const qc = h.quote_currency === "PHP" ? "PHP" : "USD";
                  return (
                    <tr key={h.id}>
                      <th scope="row" className="px-4 py-2.5 text-left font-normal">
                        <span className="font-semibold">{h.ticker}</span> <Badge>{h.asset_type}</Badge>
                        {h.name ? <span className="block text-xs text-muted">{h.name}</span> : null}
                      </th>
                      <td className="tabular px-2 text-right">{formatNumber(h.quantity, 8)}</td>
                      <td className="tabular px-2 text-right">
                        <span className="text-muted">
                          {formatMoney(unitPriceIn(h.avg_buy_price_usd, qc, h.fx_rate_usd_to_php, display), display.code)}
                        </span>
                        <span className="block">
                          {formatMoney(unitPriceIn(h.current_price_usd, qc, h.fx_rate_usd_to_php, display), display.code)}
                        </span>
                        <span className="block text-[10px] text-muted">
                          as of{" "}
                          {priceTime(h.price_updated_at, h.asset_type === "Crypto" && liveCrypto)}
                        </span>
                      </td>
                      <td className="tabular px-2 text-right">
                        {money(h.market_value_php)}
                        {qc === "USD" && inPhp ? (
                          <span className="block text-[10px] text-muted">@ ₱{Number(h.fx_rate_usd_to_php).toFixed(2)}</span>
                        ) : null}
                      </td>
                      <td className={`tabular px-2 text-right ${g < 0 ? "text-critical" : "text-good"}`}>
                        {money(g, { signed: true })}
                        <span className="block text-xs">{h.gain_loss_pct !== null ? formatPct(h.gain_loss_pct, 2) : "—"}</span>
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
                display={display}
                label="Allocation by holding"
                rows={holdings.map((h) => ({ name: h.ticker, value: Number(h.market_value_php), pct: Number(h.allocation_pct) }))}
              />
            </Card>
            {byType.length > 1 ? (
              <Card>
                <CardTitle>By asset type</CardTitle>
                <AllocationBars display={display} label="Allocation by asset type" rows={byType} />
              </Card>
            ) : null}
          </div>
        </div>
      )}
    </>
  );
}
