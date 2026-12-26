import { Scale } from "lucide-react";
import { WalletLogo } from "@/components/wallet-logo";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AsOf, formatAsOf } from "@/components/as-of";
import { PriceAutoRefresh } from "@/components/investments/price-auto-refresh";
import { Badge, Card, CardTitle, cx, EmptyState, PageHeader, PageSkeleton, StatusPill } from "@/components/ui";
import { coingeckoKey } from "@/lib/coingecko";
import { hasStaleCrypto } from "@/lib/crypto-prices";
import { getDisplay, getProfile, getRefData, requireUser, unwrap } from "@/lib/data";
import { formatMoney, formatNumber, formatPct } from "@/lib/format";
import { type Display, revalueHoldings } from "@/lib/display";
import { nowMs } from "@/lib/dates";
import { buildNetWorth, normalizeHolding, ratesNeedRefresh, type Line } from "@/lib/net-worth";

export const metadata: Metadata = { title: "Net worth" };

export default function NetWorthPage() {
  return (
    <>
      <PageHeader
        title="Net worth"
        description="Everything you own and owe in one currency: wallets, PH stocks & REITs, US stocks and crypto, each next to its original currency."
      />
      <Suspense fallback={<PageSkeleton cards={4} />}>
        <NetWorthContent />
      </Suspense>
    </>
  );
}

async function NetWorthContent() {
  const { supabase } = await requireUser();
  const [ref, profile, d] = await Promise.all([getRefData(), getProfile(), getDisplay()]);
  const [holdingsRes, debtsRes] = await Promise.all([
    supabase.from("investment_holdings").select("*"),
    supabase.from("debts_receivables").select("id, counterparty, direction, remaining_balance, currency_code").eq("status", "Open"),
  ]);
  const rawHoldings = unwrap(holdingsRes, "investments") as unknown as Record<string, unknown>[];
  const debts = unwrap(debtsRes, "debts");
  const tz = profile?.timezone ?? "Asia/Manila";
  const now = nowMs();

  // Valued at today's rate here, so it's right whether or not the database view is up to date.
  const usdRate = Number(ref.currencies.find((c) => c.code === "USD")?.fx_rate_to_php) || null;
  const holdings = revalueHoldings(rawHoldings as unknown as Parameters<typeof revalueHoldings>[0], usdRate).map((h) =>
    normalizeHolding(h as unknown as Record<string, unknown>),
  );
  const cryptoLive = Boolean(coingeckoKey()) && holdings.some((h) => h.asset_type === "Crypto");
  const currencies = ref.currencies.map((c) => ({
    code: c.code,
    fx_rate_to_php: Number(c.fx_rate_to_php),
    // Before the migration there's no rate_as_of: the row's last update is the best we know.
    rate_as_of: c.rate_as_of ?? c.updated_at,
    rate_source: c.rate_source ?? ("manual" as const),
  }));

  const nw = buildNetWorth({
    accounts: ref.accounts,
    holdings,
    debts: debts.map((d) => ({ id: d.id, name: d.counterparty, direction: d.direction, remaining_balance: Number(d.remaining_balance), currency_code: d.currency_code })),
    currencies,
    now,
    cryptoLive,
  });
  const usedCodes = new Set(nw.groups.flatMap((g) => g.lines.map((l) => l.currency)));
  const fxStale = ratesNeedRefresh(currencies, usedCodes, now);
  const cryptoStale = cryptoLive && hasStaleCrypto(holdings);
  const hasPse = holdings.some((h) => h.asset_type === "PH Stock");
  const assetGroups = nw.groups.filter((g) => g.side === "asset");
  const liabilityGroups = nw.groups.filter((g) => g.side === "liability");

  if (nw.groups.length === 0) {
    return (
      <EmptyState icon={Scale} title="Nothing to add up yet">
        Add a wallet balance or a holding and your net worth shows up here, in pesos.
      </EmptyState>
    );
  }

  return (
    <div className="space-y-5">
      <Card className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs text-muted">Net worth ({d.code})</p>
            <p className={cx("tabular text-3xl font-semibold tracking-tight", nw.netWorth < 0 && "text-critical")}>{d.money(nw.netWorth)}</p>
            <p className="mt-0.5 text-xs text-muted">
              {nw.oldestAsOf ? <>Built from prices and rates as of {formatAsOf(nw.oldestAsOf, tz)} or newer · </> : null}
              computed {formatAsOf(new Date(now).toISOString(), tz)}
            </p>
          </div>
          <dl className="grid grid-cols-3 gap-4 text-right">
            <Figure label="Own" value={d.money(nw.assets)} />
            <Figure label="Owe" value={d.money(nw.liabilities)} />
            <Figure
              label="Investment gain"
              value={d.money(nw.investments.gain, { signed: true })}
              tone={nw.investments.gain < 0 ? "critical" : nw.investments.gain > 0 ? "good" : undefined}
            />
          </dl>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {nw.staleCount === 0 && nw.problems.length === 0 ? (
            <StatusPill tone="good">All prices and rates are current</StatusPill>
          ) : null}
          {nw.staleCount > 0 ? (
            <StatusPill tone="warning">
              Updating {nw.staleCount} price{nw.staleCount === 1 ? "" : "s"} or rate{nw.staleCount === 1 ? "" : "s"}…
            </StatusPill>
          ) : null}
          {nw.problems.map((p) => (
            <StatusPill key={p} tone="critical">
              {p}
            </StatusPill>
          ))}
          <PriceAutoRefresh cryptoStale={cryptoStale} pse={hasPse} fxStale={fxStale} showStatus />
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardTitle>Where your money sits, by currency</CardTitle>
          <ul className="space-y-2.5" aria-label="Assets by currency">
            {nw.exposure.map((e) => (
              <li key={e.currency}>
                <div className="mb-1 flex justify-between gap-2 text-xs">
                  <span className="font-medium">{e.currency}</span>
                  <span className="tabular text-muted">
                    {d.money(e.valuePhp)} · {formatPct(e.pct)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  <div className="progress-fill h-full rounded-full bg-series-1" style={{ width: `${Math.max(e.pct, 0.5)}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardTitle>
            <Link href="/settings#currencies" className="hover:underline">
              Rates used
            </Link>
          </CardTitle>
          {nw.rates.length === 0 ? (
            <p className="text-sm text-muted">Everything is already in pesos. No conversion needed.</p>
          ) : (
            <ul className="divide-y divide-border">
              {nw.rates.map((r) => (
                <li key={r.code} className="flex items-start justify-between gap-3 py-2 text-sm">
                  <span>
                    <span className="font-medium">1 {r.code}</span> = <span className="tabular">₱{formatNumber(r.fx_rate_to_php, 4)}</span>
                    <AsOf
                      iso={r.rate_as_of}
                      timeZone={tz}
                      source={r.rate_source === "api" ? "auto-updated" : "set by you"}
                      freshness={r.freshness}
                    />
                  </span>
                  <span className="text-xs text-muted">
                    {r.usedBy} item{r.usedBy === 1 ? "" : "s"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {nw.investments.cost > 0 ? (
            <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3 text-xs">
              <Figure label="Invested (cost)" value={d.money(nw.investments.cost)} small />
              <Figure label="From prices" value={d.money(nw.investments.priceGain, { signed: true })} small />
              <Figure label="From the peso" value={d.money(nw.investments.fxGain, { signed: true })} small />
            </dl>
          ) : null}
        </Card>
      </div>

      {[
        { title: "What you own", groups: assetGroups, total: nw.assets, pctOf: "of assets" },
        { title: "What you owe", groups: liabilityGroups, total: nw.liabilities, pctOf: "of debts" },
      ].map((side) =>
        side.groups.length ? (
          <Card key={side.title} className="overflow-x-auto p-0 sm:p-0">
            <table className="w-full min-w-[52rem] text-sm">
              <caption className="px-4 pt-4 pb-2 text-left">
                <span className="text-sm font-semibold">{side.title}</span>{" "}
                <span className="tabular text-sm text-muted">{d.money(side.total)}</span>
              </caption>
              <thead className="border-y border-border text-left text-xs text-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 font-medium">Item</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Original</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Rate</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Value ({d.code})</th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">Gain / loss</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Share</th>
                </tr>
              </thead>
              {side.groups.map((g) => (
                <tbody key={g.key} className="divide-y divide-border border-b border-border">
                  <tr className="bg-surface-2/60">
                    <th scope="rowgroup" colSpan={3} className="px-4 py-1.5 text-left text-xs font-semibold">
                      {g.label}
                    </th>
                    <td className="tabular px-2 py-1.5 text-right text-xs font-semibold">{d.money(g.totalPhp)}</td>
                    <td />
                    <td className="tabular px-4 py-1.5 text-right text-xs font-semibold">
                      {formatPct(g.pct)} <span className="sr-only">{side.pctOf}</span>
                    </td>
                  </tr>
                  {g.lines.map((l) => (
                    <LineRow key={l.key} line={l} tz={tz} money={d.money} />
                  ))}
                </tbody>
              ))}
            </table>
          </Card>
        ) : null,
      )}

      <p className="text-xs text-muted">
        Foreign amounts all use one current rate per currency (Settings → Currencies), refreshed automatically when a rate is
        over 12 hours old. Investment gain is value today minus what you paid in pesos; for USD assets it splits into the
        asset&apos;s price move and the peso&apos;s move. PH stock prices come from your PSE quotes table.
      </p>
    </div>
  );
}

function LineRow({ line: l, tz, money }: { line: Line; tz: string; money: Display["money"] }) {
  const foreign = l.currency !== "PHP";
  return (
    <tr>
      <th scope="row" className="px-4 py-2 text-left font-normal">
        {l.wallet ? (
          <WalletLogo institution={l.wallet.institution} name={l.name} type={l.wallet.type} size="sm" className="mr-2 inline-block align-[-5px]" />
        ) : null}
        <span className="font-medium">{l.name}</span>
        {l.detail ? <span className="ml-1.5 text-xs text-muted">{l.detail}</span> : null}
      </th>
      <td className="tabular px-2 text-right">
        {formatMoney(l.original, l.currency)}
        {foreign ? <Badge className="ml-1">{l.currency}</Badge> : null}
      </td>
      <td className="tabular px-2 text-right text-xs text-muted">
        {foreign ? (
          l.rate === null ? (
            <StatusPill tone="critical">No rate</StatusPill>
          ) : (
            <>
              ₱{formatNumber(l.rate, 4)}
              {l.rateAsOf ? <span className="block text-[10px]">{formatAsOf(l.rateAsOf, tz)}</span> : null}
            </>
          )
        ) : (
          "—"
        )}
      </td>
      <td className="tabular px-2 text-right font-medium">{l.valuePhp === null ? "—" : money(l.valuePhp)}</td>
      <td className={cx("tabular px-2 text-right", l.gainPhp !== null && (l.gainPhp < 0 ? "text-critical" : l.gainPhp > 0 ? "text-good" : ""))}>
        {l.gainPhp === null ? (
          <span className="text-muted">—</span>
        ) : (
          <>
            {money(l.gainPhp, { signed: true })}
            <span className="block text-xs">{l.gainPct !== null ? formatPct(l.gainPct, 2) : "—"}</span>
            {foreign && l.fxGainPhp ? (
              <span className="block text-[10px] text-muted">
                price {money(l.priceGainPhp, { signed: true })} · peso {money(l.fxGainPhp, { signed: true })}
              </span>
            ) : null}
          </>
        )}
      </td>
      <td className="tabular px-4 text-right">{formatPct(l.pct)}</td>
    </tr>
  );
}

function Figure({ label, value, tone, small }: { label: string; value: string; tone?: "good" | "critical"; small?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd
        className={cx(
          "tabular font-semibold",
          small ? "text-sm" : "text-base",
          tone === "good" && "text-good",
          tone === "critical" && "text-critical",
        )}
      >
        {value}
      </dd>
    </div>
  );
}
