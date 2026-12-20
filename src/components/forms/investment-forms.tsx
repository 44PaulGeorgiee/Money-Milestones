"use client";

import { useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui";
import { saveInvestment, updatePrice } from "@/lib/actions/investments";
import { evaluateExpression } from "@/lib/calc";
import { ASSET_TYPES } from "@/lib/constants";
import type { AssetType } from "@/lib/database.types";
import { formatMoney } from "@/lib/format";

type Acct = { id: string; name: string };

export type InvestmentInitial = {
  id: string;
  ticker: string;
  name: string | null;
  asset_type: AssetType;
  account_id: string | null;
  quantity: number;
  avg_buy_price_usd: number;
  current_price_usd: number;
  fx_rate_usd_to_php: number;
  notes: string | null;
};

export function InvestmentForm({
  accounts,
  usdRate,
  initial,
}: {
  accounts: Acct[];
  usdRate: number | null;
  initial?: InvestmentInitial;
}) {
  const [qty, setQty] = useState(initial ? String(initial.quantity) : "");
  const [price, setPrice] = useState(initial ? String(initial.current_price_usd) : "");
  const [avg, setAvg] = useState(initial ? String(initial.avg_buy_price_usd) : "");
  const [paid, setPaid] = useState("");
  const [fx, setFx] = useState(String(initial?.fx_rate_usd_to_php ?? usdRate ?? ""));
  const [logBuy, setLogBuy] = useState(false);
  const p = initial?.id ?? "new";
  // Same precision the server and the database keep: quantity 8 decimals, prices and rates 6.
  const q = evaluateExpression(qty, 8);
  const pr = evaluateExpression(price, 6);
  const r = evaluateExpression(fx, 6);
  const a = evaluateExpression(avg, 6);
  const valuePhp = q !== null && r !== null && (pr ?? a) !== null ? q * (pr ?? a)! * r : null;
  const costPhp = q !== null && a !== null && r !== null ? q * a * r : null;

  // "Total paid (₱)" fills in the average buy price: total ÷ quantity ÷ USD rate.
  // Re-run whenever total, quantity or rate changes, in whatever order they're typed.
  function fillAvg(paidText: string, qtyText: string, fxText: string) {
    const total = evaluateExpression(paidText);
    const quantity = evaluateExpression(qtyText, 8);
    const rate = evaluateExpression(fxText, 6);
    if (total !== null && total > 0 && quantity !== null && quantity > 0 && rate !== null && rate > 0) {
      setAvg(String(Math.round((total / quantity / rate) * 1e6) / 1e6));
    }
  }

  return (
    <ActionForm action={saveInvestment}>
      {initial ? <input type="hidden" name="id" value={initial.id} /> : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Ticker" htmlFor={`${p}-tic`}>
          <Input
            id={`${p}-tic`}
            name="ticker"
            defaultValue={initial?.ticker}
            placeholder="AAPL, VOO, BTC"
            required
            maxLength={15}
            className="uppercase"
            autoCapitalize="characters"
          />
        </Field>
        <Field label="Asset type" htmlFor={`${p}-type`}>
          <Select id={`${p}-type`} name="asset_type" defaultValue={initial?.asset_type ?? "US Stock"}>
            {ASSET_TYPES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="Name (optional)" htmlFor={`${p}-name`} className="col-span-2">
          <Input id={`${p}-name`} name="name" defaultValue={initial?.name ?? ""} maxLength={100} />
        </Field>
        <Field label="Quantity" htmlFor={`${p}-qty`}>
          <Input id={`${p}-qty`} name="quantity" inputMode="decimal" value={qty}
            onChange={(e) => {
              setQty(e.target.value);
              fillAvg(paid, e.target.value, fx);
            }} required />
        </Field>
        <Field label="Avg buy price (USD)" htmlFor={`${p}-avg`}>
          <Input id={`${p}-avg`} name="avg_buy_price_usd" inputMode="decimal" value={avg} onChange={(e) => setAvg(e.target.value)} required />
        </Field>
        <Field
          label="Total paid (₱, optional)"
          htmlFor={`${p}-paid`}
          hint="Fills in the avg buy price from quantity and USD rate"
          className="col-span-2"
        >
          <Input
            id={`${p}-paid`}
            inputMode="decimal"
            placeholder="e.g. 3,797"
            value={paid}
            onChange={(e) => {
              setPaid(e.target.value);
              fillAvg(e.target.value, qty, fx);
            }}
          />
        </Field>
        <Field label="Current price (USD)" htmlFor={`${p}-price`} hint="Blank = same as buy price">
          <Input id={`${p}-price`} name="current_price_usd" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <Field label="USD → PHP rate" htmlFor={`${p}-fx`}>
          <Input id={`${p}-fx`} name="fx_rate_usd_to_php" inputMode="decimal" value={fx}
            onChange={(e) => {
              setFx(e.target.value);
              fillAvg(paid, qty, e.target.value);
            }} />
        </Field>
        <Field label="Held in (optional)" htmlFor={`${p}-acct`} className="col-span-2">
          <Select id={`${p}-acct`} name="account_id" defaultValue={initial?.account_id ?? ""}>
            <option value="">— None —</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {valuePhp !== null || costPhp !== null ? (
        <p className="tabular text-sm text-muted">
          {costPhp !== null ? (
            <>
              Cost ≈ <strong className="text-text">{formatMoney(costPhp)}</strong>
            </>
          ) : null}
          {costPhp !== null && valuePhp !== null ? " · " : null}
          {valuePhp !== null ? (
            <>
              Market value ≈ <strong className="text-text">{formatMoney(valuePhp)}</strong>
            </>
          ) : null}
        </p>
      ) : null}
      {!initial ? (
        <div className="space-y-2 rounded-xl bg-surface-2 p-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="log_buy" checked={logBuy} onChange={(e) => setLogBuy(e.target.checked)} className="size-4 accent-[var(--brand)]" />
            Log an Investment Buy transaction (qty × avg price, in USD)
          </label>
          {logBuy ? (
            <Select name="funding_account_id" aria-label="Paid from account" defaultValue="" required>
              <option value="">— Paid from —</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          ) : null}
        </div>
      ) : null}
      <Field label="Notes" htmlFor={`${p}-notes`}>
        <Textarea id={`${p}-notes`} name="notes" defaultValue={initial?.notes ?? ""} maxLength={1000} />
      </Field>
      <div className="flex justify-end">
        <SubmitButton>{initial ? "Save holding" : "Add holding"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function PriceForm({ id, ticker, current }: { id: string; ticker: string; current: number }) {
  return (
    <ActionForm action={updatePrice}>
      <input type="hidden" name="id" value={id} />
      <Field label={`${ticker} price (USD)`} htmlFor={`price-${id}`}>
        <Input id={`price-${id}`} name="current_price_usd" inputMode="decimal" defaultValue={current} required autoFocus />
      </Field>
      <div className="flex justify-end">
        <SubmitButton>Update price</SubmitButton>
      </div>
    </ActionForm>
  );
}
