"use client";

import { ArrowRight, Check, Plus, Sparkles, TriangleAlert, Zap } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { ActionForm, safeAction, SubmitButton } from "@/components/action-form";
import { ControlledDialog, useDialog } from "@/components/dialog";
import { useToast } from "@/components/toast";
import type { TxRef } from "@/components/transactions/transaction-form";
import { Button, cx, Input, Select } from "@/components/ui";
import { addPresetWallets, logBuyOrder, undoBuyOrder, type BuyUndo } from "@/lib/actions/quick-add";
import { saveTransaction, undoTransaction } from "@/lib/actions/transactions";
import { evaluateExpression } from "@/lib/calc";
import { ACCOUNT_TEMPLATES, QUICK_WALLET_PRESETS } from "@/lib/constants";
import { WalletLogo } from "@/components/wallet-logo";
import { formatAmountInput, groupDigits } from "@/lib/amount-input";
import { addDays } from "@/lib/dates";
import { formatMoney } from "@/lib/format";
import { parseQuickEntry, type ParsedTransaction } from "@/lib/parser";
import {
  buildPresets,
  buyTotal,
  defaultAccountId,
  estimateBuyFees,
  guessAssetType,
  rankAccountsFor,
  rankCategories,
  readSmartInput,
  type Preset,
  type QuickAssetType,
  type QuickMode,
  type QuickTxType,
  type RecentTx,
} from "@/lib/quick-add";
import { QUICK_ADD_EVENT, registerQuickAddHost, type QuickAddRequest } from "./bus";

/** Same key the full transaction form uses, so both remember the last wallet. */
const LAST_ACCOUNT_KEY = "tarsi:last-account";
const MODES: QuickMode[] = ["Expense", "Income", "Transfer", "Buy"];
const ASSETS: QuickAssetType[] = ["PH Stock", "US Stock", "Crypto"];

export type QuickHolding = { ticker: string; asset_type: string };

function readLastAccount(): string | null {
  try {
    return window.localStorage.getItem(LAST_ACCOUNT_KEY);
  } catch {
    return null;
  }
}
function rememberAccount(id: string) {
  try {
    window.localStorage.setItem(LAST_ACCOUNT_KEY, id);
  } catch {
    // private mode: nothing to remember
  }
}

/** True when the key press happened while typing somewhere. */
function isTyping(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)));
}

/**
 * Mounted once in the app layout. Opens the Quick Add sheet on request (FAB,
 * header button, dashboard) or with the N key, on any page, without leaving it.
 */
export function QuickAddHost({ data, recent, holdings }: { data: TxRef; recent: RecentTx[]; holdings: QuickHolding[] }) {
  const [open, setOpen] = useState<{ n: number; mode?: QuickMode } | null>(null);

  useEffect(() => {
    const unregister = registerQuickAddHost();
    const onRequest = (e: Event) =>
      setOpen((cur) => ({ n: (cur?.n ?? 0) + 1, mode: (e as CustomEvent<QuickAddRequest>).detail?.mode }));
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "n" && e.key !== "N") return;
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target) || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      setOpen((cur) => ({ n: (cur?.n ?? 0) + 1 }));
    };
    window.addEventListener(QUICK_ADD_EVENT, onRequest);
    window.addEventListener("keydown", onKey);
    return () => {
      unregister();
      window.removeEventListener(QUICK_ADD_EVENT, onRequest);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <ControlledDialog open={open !== null} onClose={() => setOpen(null)} title="Quick add">
      {open ? <QuickAddPanel key={open.n} data={data} recent={recent} holdings={holdings} initialMode={open.mode} /> : null}
    </ControlledDialog>
  );
}

// ---------------------------------------------------------------------------

type Picked = {
  account_id: string;
  to_account_id: string;
  category_id: string;
  subcategory_id: string;
  description: string;
  tx_date: string;
};

function QuickAddPanel({
  data,
  recent,
  holdings,
  initialMode,
}: {
  data: TxRef;
  recent: RecentTx[];
  holdings: QuickHolding[];
  initialMode?: QuickMode;
}) {
  const [mode, setMode] = useState<QuickMode>(initialMode ?? "Expense");
  // Once you pick a tab, the phrase parser stops switching it for you.
  const [modeLocked, setModeLocked] = useState(Boolean(initialMode));
  const [lastUsed] = useState(readLastAccount);
  const [walletsOpen, setWalletsOpen] = useState(false);

  const activeAccounts = data.accounts.filter((a) => !a.is_archived);
  const ranked = useMemo(() => rankAccountsFor(data.accounts, recent, mode), [data.accounts, recent, mode]);

  if (activeAccounts.length === 0) {
    return (
      <div className="space-y-3">
        <p className="text-sm">
          <span className="font-semibold">Pick the wallets you use</span>. One tap each; set balances later in Wallets.
        </p>
        <WalletPicker accounts={data.accounts} onDone={() => undefined} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="What are you logging?" className="grid grid-cols-4 gap-1 rounded-2xl bg-surface-2 p-1">
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              setMode(m);
              setModeLocked(true);
            }}
            className={cx(
              "rounded-lg px-2 py-1.5 text-sm transition",
              mode === m ? "bg-surface font-semibold shadow-sm" : "text-muted hover:text-text",
            )}
          >
            {m}
          </button>
        ))}
      </div>

      {mode === "Buy" ? (
        <BuyForm data={data} ranked={ranked} lastUsed={lastUsed} holdings={holdings} onAddWallet={() => setWalletsOpen((v) => !v)} />
      ) : (
        <EntryForm
          mode={mode}
          setMode={setMode}
          modeLocked={modeLocked}
          lockMode={() => setModeLocked(true)}
          data={data}
          recent={recent}
          ranked={ranked}
          lastUsed={lastUsed}
          onAddWallet={() => setWalletsOpen((v) => !v)}
        />
      )}

      {walletsOpen ? (
        <div className="rounded-2xl border border-border p-3">
          <WalletPicker accounts={data.accounts} onDone={() => setWalletsOpen(false)} />
        </div>
      ) : null}

      <CloseLink />
    </div>
  );
}

function CloseLink() {
  const dialog = useDialog();
  return (
    <p className="text-center text-xs text-muted">
      <kbd className="rounded border border-border px-1">Enter</kbd> saves ·{" "}
      <Link href="/transactions#add" onClick={() => dialog?.close()} className="text-brand hover:underline">
        Full form (notes, receipt, other types) <ArrowRight aria-hidden className="inline size-3" />
      </Link>
    </p>
  );
}

// ---------------------------------------------------------------------------
// Expense / Income / Transfer

function EntryForm({
  mode,
  setMode,
  modeLocked,
  lockMode,
  data,
  recent,
  ranked,
  lastUsed,
  onAddWallet,
}: {
  mode: QuickTxType;
  setMode: (m: QuickMode) => void;
  modeLocked: boolean;
  lockMode: () => void;
  data: TxRef;
  recent: RecentTx[];
  ranked: TxRef["accounts"];
  lastUsed: string | null;
  onAddWallet: () => void;
}) {
  const { notify } = useToast();
  const dialog = useDialog();
  const amountRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const another = useRef(false);
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<ParsedTransaction | null>(null);
  const [picked, setPicked] = useState<Picked>({
    account_id: "",
    to_account_id: "",
    category_id: "",
    subcategory_id: "",
    description: "",
    tx_date: data.today,
  });
  const [touched, setTouched] = useState<Set<keyof Picked>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const accountIds = useMemo(() => new Set(ranked.map((a) => a.id)), [ranked]);
  const presets = useMemo(() => buildPresets(recent, accountIds), [recent, accountIds]);
  const kind = mode === "Income" ? "income" : "expense";
  const categories = useMemo(() => rankCategories(data.categories, recent, kind), [data.categories, recent, kind]);
  const rates = useMemo(() => Object.fromEntries(data.currencies.map((c) => [c.code, c.fx_rate_to_php])), [data.currencies]);

  // A category of the other kind (after switching Expense ↔ Income) is dropped, never sent.
  const categoryId = categories.some((c) => c.id === picked.category_id) ? picked.category_id : "";
  const subcategoryId = categoryId ? picked.subcategory_id : "";
  const accountId = accountIds.has(picked.account_id) ? picked.account_id : defaultAccountId(ranked, lastUsed);
  const account = ranked.find((a) => a.id === accountId);
  const toAccountId = accountIds.has(picked.to_account_id) && picked.to_account_id !== accountId ? picked.to_account_id : "";
  const smart = readSmartInput(text, (s) => evaluateExpression(s));
  const amount = smart.kind === "amount" ? smart.amount : smart.kind === "phrase" ? (parsed?.amount ?? null) : null;
  // A currency typed in the phrase ("$25 steam") wins; otherwise the wallet's currency.
  const currency = smart.kind === "phrase" && parsed && parsed.currency_code !== "PHP" ? parsed.currency_code : (account?.currency_code ?? "PHP");
  const fx = currency === "PHP" ? 1 : (rates[currency] ?? 0);

  const problem =
    amount === null
      ? smart.kind === "phrase"
        ? "Add an amount, like 320"
        : smart.kind === "invalid"
          ? "Enter an amount greater than 0"
          : "Enter an amount"
      : !account
        ? "Pick a wallet"
        : mode === "Transfer" && !toAccountId
          ? "Pick where the money goes"
          : currency !== "PHP" && !fx
            ? `Add ${currency} in Settings → Currencies`
            : null;

  useEffect(() => {
    amountRef.current?.focus();
  }, []);

  function pick(patch: Partial<Picked>) {
    setPicked((p) => ({ ...p, ...patch }));
    setTouched((t) => new Set([...t, ...(Object.keys(patch) as (keyof Picked)[])]));
    setError(null);
  }

  /** The smart field: a number, or a phrase the offline parser reads as you type. */
  function onText(value: string) {
    setText(value);
    setError(null);
    if (readSmartInput(value, (s) => evaluateExpression(s)).kind !== "phrase") {
      setParsed(null);
      return;
    }
    const p = parseQuickEntry(value, {
      accounts: ranked,
      categories: data.categories.filter((c) => !c.is_archived),
      subcategories: data.subcategories.filter((s) => !s.is_archived),
      today: data.today,
    });
    setParsed(p);
    // Fill what the phrase names, but never override a choice you tapped.
    setPicked((cur) => {
      const next = { ...cur };
      if (p.account_id && !touched.has("account_id")) next.account_id = p.account_id;
      if (p.to_account_id && !touched.has("to_account_id")) next.to_account_id = p.to_account_id;
      if (p.category_id && !touched.has("category_id")) {
        next.category_id = p.category_id;
        next.subcategory_id = p.subcategory_id ?? "";
      }
      if (!touched.has("description")) next.description = p.description;
      if (!touched.has("tx_date")) next.tx_date = p.tx_date;
      return next;
    });
    if (!modeLocked && (p.tx_type === "Expense" || p.tx_type === "Income" || p.tx_type === "Transfer") && p.tx_type !== mode) {
      setMode(p.tx_type);
    }
  }

  function applyPreset(p: Preset) {
    if (p.tx_type !== mode) setMode(p.tx_type);
    lockMode();
    setText(groupDigits(String(p.amount)));
    setParsed(null);
    setPicked({
      account_id: p.account_id,
      to_account_id: p.to_account_id ?? "",
      category_id: p.category_id ?? "",
      subcategory_id: p.subcategory_id ?? "",
      description: p.description ?? "",
      tx_date: data.today,
    });
    setTouched(new Set(["account_id", "to_account_id", "category_id", "description"]));
    setError(null);
    // Amount selected: type a new one, or just press Enter to save.
    window.requestAnimationFrame(() => amountRef.current?.select());
  }

  function onSuccess(result: { ok: true; data?: Record<string, unknown> } | { ok: false }) {
    if (!result.ok || amount === null) return;
    rememberAccount(accountId);
    const id = typeof result.data?.id === "string" ? result.data.id : null;
    const what = picked.description || categories.find((c) => c.id === categoryId)?.name || mode;
    notify(
      `Saved ${formatMoney(amount, currency)} · ${what} · ${account?.name ?? ""}`,
      "success",
      id
        ? {
            label: "Undo",
            onClick: async () => {
              const r = await safeAction(() => undoTransaction(id));
              notify(r.ok ? "Undone" : r.error, r.ok ? "success" : "error");
            },
          }
        : undefined,
    );
    if (another.current) {
      setText("");
      setParsed(null);
      setPicked((p) => ({ ...p, description: "", category_id: "", subcategory_id: "" }));
      setTouched((t) => new Set([...t].filter((k) => k === "account_id" || k === "tx_date")));
      amountRef.current?.focus();
    } else {
      dialog?.close();
    }
  }

  const visibleCats = categories.slice(0, 7);
  const catLabel = (c: (typeof categories)[number]) => `${c.icon ? `${c.icon} ` : ""}${c.name}`;

  return (
    <div
      onSubmitCapture={(e) => {
        // "+ Another" submits with no submitter; Save and the Enter key use the Save button.
        another.current = !(e.nativeEvent as SubmitEvent).submitter;
        // Never send an incomplete entry: say what's missing instead.
        if (problem) {
          e.preventDefault();
          e.stopPropagation();
          setError(problem);
          amountRef.current?.focus();
        }
      }}
    >
    <ActionForm action={saveTransaction} onSuccess={onSuccess} keepOpen quiet formRef={formRef} className="space-y-4">
      <input type="hidden" name="tx_type" value={mode} />
      <input type="hidden" name="amount" value={amount ?? ""} />
      <input type="hidden" name="currency_code" value={currency} />
      <input type="hidden" name="fx_rate_used" value={currency === "PHP" ? "" : String(fx || "")} />
      <input type="hidden" name="status" value="Paid" />
      <input type="hidden" name="account_id" value={accountId} />
      <input type="hidden" name="to_account_id" value={mode === "Transfer" ? toAccountId : ""} />
      <input type="hidden" name="category_id" value={mode === "Transfer" ? "" : categoryId} />
      <input type="hidden" name="subcategory_id" value={mode === "Transfer" ? "" : subcategoryId} />
      <input type="hidden" name="tx_date" value={picked.tx_date} />

      {presets.length ? (
        <Section label="One tap" icon={<Zap aria-hidden className="size-3.5" />}>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {presets.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => applyPreset(p)}
                className="shrink-0 rounded-2xl border border-border bg-surface px-3 py-1.5 text-left hover:border-brand hover:bg-brand-soft"
              >
                <span className="block text-sm font-medium">
                  {p.description ?? data.categories.find((c) => c.id === p.category_id)?.name ?? p.tx_type}
                  <span className="tabular ml-1.5 text-muted">{formatMoney(p.amount, p.currency_code)}</span>
                </span>
                <span className="block text-[11px] text-muted">
                  {data.accounts.find((a) => a.id === p.account_id)?.name}
                  {p.to_account_id ? ` → ${data.accounts.find((a) => a.id === p.to_account_id)?.name}` : ""}
                </span>
              </button>
            ))}
          </div>
        </Section>
      ) : null}

      <div>
        <label htmlFor="qa-amount" className="sr-only">
          Amount, or describe it
        </label>
        <div className="flex items-center gap-2 rounded-2xl border border-border bg-surface px-3 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/25">
          <span aria-hidden className="text-2xl font-semibold text-muted">
            {currency === "PHP" ? "₱" : currency}
          </span>
          <input
            id="qa-amount"
            ref={amountRef}
            value={text}
            onChange={(e) => {
              const el = e.target;
              const next = formatAmountInput(el.value, el.selectionStart ?? el.value.length);
              if (next.value !== el.value) {
                el.value = next.value;
                el.setSelectionRange(next.caret, next.caret);
              }
              onText(next.value);
            }}
            placeholder='320 or "grab 320 gcash"'
            autoComplete="off"
            autoCapitalize="off"
            enterKeyHint="done"
            aria-invalid={Boolean(error)}
            aria-describedby="qa-amount-help"
            className="tabular min-w-0 flex-1 bg-transparent py-3 text-2xl font-semibold outline-none placeholder:text-base placeholder:font-normal placeholder:text-muted/70"
          />
        </div>
        <div id="qa-amount-help" aria-live="polite" className="mt-1 min-h-4 text-xs">
          {error ? (
            <span className="text-critical">{error}</span>
          ) : smart.kind === "phrase" && parsed ? (
            <span className="flex flex-wrap items-center gap-1 text-muted">
              <Sparkles aria-hidden className="size-3 text-brand" />
              {amount !== null ? <span className="tabular font-medium text-text">{formatMoney(amount, currency)}</span> : "No amount yet"}
              {parsed.hints.slice(0, 3).map((h) => (
                <span key={h} className="rounded-full bg-surface-2 px-1.5">
                  {h}
                </span>
              ))}
            </span>
          ) : smart.kind === "amount" && /[^\d.,\s]/.test(text) ? (
            <span className="tabular text-muted">= {formatMoney(smart.amount, currency)}</span>
          ) : currency !== "PHP" && amount !== null && fx ? (
            <span className="tabular text-muted">≈ {formatMoney(amount * fx)}</span>
          ) : null}
        </div>
      </div>

      <Section label={mode === "Income" ? "Into" : mode === "Transfer" ? "From" : "Paid with"}>
        <WalletChoice
          name="from"
          accounts={ranked}
          value={accountId}
          onChange={(id) => pick({ account_id: id })}
          change={amount !== null && amount > 0 ? (mode === "Income" ? 1 : -1) * convert(amount, currency, account?.currency_code ?? "PHP", rates) : null}
          extra={
            <button
              type="button"
              onClick={onAddWallet}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-border px-3 py-1.5 text-sm text-muted hover:text-text"
            >
              <Plus aria-hidden className="size-3.5" /> Wallet
            </button>
          }
        />
      </Section>

      {mode === "Transfer" ? (
        <Section label="To">
          <WalletChoice
            name="to"
            accounts={ranked.filter((a) => a.id !== accountId)}
            value={toAccountId}
            onChange={(id) => pick({ to_account_id: id })}
            change={
              amount !== null && amount > 0 && toAccountId
                ? convert(amount, currency, ranked.find((a) => a.id === toAccountId)?.currency_code ?? "PHP", rates)
                : null
            }
          />
        </Section>
      ) : (
        <Section label="Category" hint="optional">
          <ChipRow
            name="category"
            max={7}
            options={categories.map((c) => ({ id: c.id, label: catLabel(c) }))}
            value={categoryId}
            onChange={(id) => pick({ category_id: id === categoryId ? "" : id, subcategory_id: "" })}
            allowNone
          />
          {subcategoryId ? (
            <p className="mt-1 text-[11px] text-muted">
              › {data.subcategories.find((s) => s.id === subcategoryId)?.name}
            </p>
          ) : null}
          {visibleCats.length === 0 ? <p className="text-xs text-muted">No {kind} categories yet. Add them in Settings.</p> : null}
        </Section>
      )}

      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <Input
          name="description"
          value={picked.description}
          onChange={(e) => pick({ description: e.target.value })}
          placeholder="What for? (optional)"
          maxLength={200}
          aria-label="Description"
        />
        <DateChips today={data.today} value={picked.tx_date} onChange={(d) => pick({ tx_date: d })} />
      </div>

      <div className="flex gap-2">
        <SubmitButton className="flex-1">
          {amount !== null ? `Save ${formatMoney(amount, currency)}` : "Save"}
        </SubmitButton>
        <Button
          variant="secondary"
          onClick={() => {
            formRef.current?.requestSubmit();
          }}
          title="Save and log another"
        >
          + Another
        </Button>
      </div>
    </ActionForm>
    </div>
  );
}


// ---------------------------------------------------------------------------
// Buy order

function BuyForm({
  data,
  ranked,
  lastUsed,
  holdings,
  onAddWallet,
}: {
  data: TxRef;
  ranked: TxRef["accounts"];
  lastUsed: string | null;
  holdings: QuickHolding[];
  onAddWallet: () => void;
}) {
  const { notify } = useToast();
  const tickerRef = useRef<HTMLInputElement>(null);
  const [ticker, setTicker] = useState("");
  const [shares, setShares] = useState("");
  const [price, setPrice] = useState("");
  const [fees, setFees] = useState<string | null>(null); // null = use the estimate
  const [asset, setAsset] = useState<QuickAssetType | null>(null); // null = guess
  const [accountPick, setAccountPick] = useState("");
  const [date, setDate] = useState(data.today);
  const [updateHolding, setUpdateHolding] = useState(true);

  useEffect(() => {
    tickerRef.current?.focus();
  }, []);

  const firstInvestment = ranked.find((a) => a.account_type === "Investment");
  const accountId = ranked.some((a) => a.id === accountPick)
    ? accountPick
    : (firstInvestment?.id ?? defaultAccountId(ranked, lastUsed));
  const account = ranked.find((a) => a.id === accountId);
  const assetType = asset ?? guessAssetType(ticker, holdings, account?.currency_code);
  const quote = assetType === "PH Stock" ? "PHP" : "USD";
  const qty = evaluateExpression(shares, 8);
  const px = evaluateExpression(price, 6);
  const gross = qty !== null && px !== null ? qty * px : 0;
  const estimate = estimateBuyFees(gross, assetType);
  const feeValue = fees === null ? estimate : evaluateExpression(fees);
  const total = qty !== null && px !== null && feeValue !== null ? buyTotal(qty, px, feeValue) : null;
  const usd = data.currencies.find((c) => c.code === "USD")?.fx_rate_to_php ?? 0;
  const buyRates = useMemo(() => Object.fromEntries(data.currencies.map((c) => [c.code, c.fx_rate_to_php])), [data.currencies]);
  const tickers = [...new Set(holdings.map((h) => h.ticker.toUpperCase()))].sort();

  function onSuccess(result: { ok: true; data?: Record<string, unknown> } | { ok: false }) {
    if (!result.ok) return;
    rememberAccount(accountId);
    const d = result.data;
    const undo =
      d && typeof d.txId === "string"
        ? ({
            txId: d.txId,
            holdingId: typeof d.holdingId === "string" ? d.holdingId : null,
            created: d.created === true,
            prevQty: Number(d.prevQty ?? 0),
            prevAvg: Number(d.prevAvg ?? 0),
            prevRate: typeof d.prevRate === "number" ? d.prevRate : undefined,
          } satisfies BuyUndo)
        : null;
    notify(
      `Bought ${qty} ${ticker.toUpperCase()} · ${total !== null ? formatMoney(total, quote) : ""}${updateHolding ? " · holding updated" : ""}`,
      "success",
      undo
        ? {
            label: "Undo",
            onClick: async () => {
              const r = await safeAction(() => undoBuyOrder(undo));
              notify(r.ok ? "Undone" : r.error, r.ok ? "success" : "error");
            },
          }
        : undefined,
    );
  }

  return (
    <ActionForm action={logBuyOrder} onSuccess={onSuccess} quiet className="space-y-4">
      <input type="hidden" name="asset_type" value={assetType} />
      <input type="hidden" name="account_id" value={accountId} />
      <input type="hidden" name="tx_date" value={date} />
      <input type="hidden" name="fees" value={feeValue ?? ""} />

      <div className="grid grid-cols-3 gap-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Ticker
          <Input
            ref={tickerRef}
            name="ticker"
            value={ticker}
            onChange={(e) => setTicker(e.target.value.toUpperCase())}
            list="qa-tickers"
            placeholder="AREIT"
            autoComplete="off"
            autoCapitalize="characters"
            required
            className="uppercase"
          />
          <datalist id="qa-tickers">
            {tickers.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Shares
          <Input name="shares" value={shares} onChange={(e) => setShares(e.target.value)} inputMode="decimal" placeholder="100" required className="tabular" />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Price ({quote === "PHP" ? "₱" : "$"})
          <Input name="price" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="33.00" required className="tabular" />
        </label>
      </div>

      <Section label="Asset">
        <ChipRow name="asset" options={ASSETS.map((a) => ({ id: a, label: a }))} value={assetType} onChange={(a) => setAsset(a as QuickAssetType)} />
      </Section>

      <Section label="Paid from">
        <WalletChoice
          name="buy-from"
          accounts={ranked}
          value={accountId}
          onChange={setAccountPick}
          change={total !== null && total > 0 ? -convert(total, quote, account?.currency_code ?? "PHP", buyRates) : null}
          extra={
            <button
              type="button"
              onClick={onAddWallet}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-border px-3 py-1.5 text-sm text-muted hover:text-text"
            >
              <Plus aria-hidden className="size-3.5" /> Broker
            </button>
          }
        />
      </Section>

      <div className="grid grid-cols-[1fr_auto] items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted">
          Fees ({quote === "PHP" ? "₱" : "$"}) {fees === null && estimate > 0 ? <span className="font-normal">· estimated, edit if your receipt differs</span> : null}
          <Input
            value={fees ?? (estimate ? estimate.toFixed(2) : "")}
            onChange={(e) => setFees(e.target.value)}
            inputMode="decimal"
            placeholder="0"
            className="tabular"
          />
        </label>
        <DateChips today={data.today} value={date} onChange={setDate} />
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="update_holding" checked={updateHolding} onChange={(e) => setUpdateHolding(e.target.checked)} className="size-4 accent-[var(--brand)]" />
        Add the shares to my holdings (Investments)
      </label>

      <SubmitButton className="w-full">
        {total !== null && total > 0 ? `Log buy · ${formatMoney(total, quote)}` : "Log buy"}
        {total !== null && quote === "USD" && usd ? <span className="font-normal opacity-80">≈ {formatMoney(total * usd)}</span> : null}
      </SubmitButton>
    </ActionForm>
  );
}

// ---------------------------------------------------------------------------
// Shared bits

function Section({ label, hint, icon, children }: { label: string; hint?: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 flex items-center gap-1 text-xs font-medium text-muted">
        {icon}
        {label}
        {hint ? <span className="font-normal">· {hint}</span> : null}
      </p>
      {children}
    </div>
  );
}

/** Converts an amount between currencies through PHP; unknown rates leave it unconverted. */
function convert(amount: number, from: string, to: string, rates: Record<string, number>): number {
  if (from === to) return amount;
  const a = from === "PHP" ? 1 : rates[from];
  const b = to === "PHP" ? 1 : rates[to];
  return a && b ? (amount * a) / b : amount;
}

/** How a wallet's balance reads: cards show what's owed, everything else what's in it. */
function balanceText(a: TxRef["accounts"][number], value: number): string {
  if (a.account_type === "Credit Card") return value < 0 ? `${formatMoney(-value, a.currency_code)} owed` : formatMoney(value, a.currency_code);
  return formatMoney(value, a.currency_code);
}

/**
 * Wallet cards with each wallet's live balance. The selected one also shows the
 * balance after this entry (change = signed amount in the wallet's currency) and
 * warns when a non-card wallet would go below zero. Extra wallets sit in "More…".
 */
function WalletChoice({
  name,
  accounts,
  value,
  onChange,
  change,
  max = 6,
  extra,
}: {
  name: string;
  accounts: TxRef["accounts"];
  value: string;
  onChange: (id: string) => void;
  change: number | null;
  max?: number;
  extra?: ReactNode;
}) {
  const visible = accounts.slice(0, max);
  const rest = accounts.slice(max);
  const hiddenSelected = rest.find((a) => a.id === value);
  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label={name} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {(hiddenSelected ? [...visible, hiddenSelected] : visible).map((a) => {
          const on = a.id === value;
          const balance = a.balance ?? 0;
          const after = on && change !== null ? Math.round((balance + change) * 100) / 100 : null;
          const short = after !== null && after < 0 && a.account_type !== "Credit Card";
          return (
            <button
              key={a.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(a.id)}
              title={a.name}
              className={cx(
                "flex min-w-0 flex-col gap-2 rounded-2xl border p-3 text-left transition",
                on ? "border-tile bg-tile text-tile-fg shadow-sm" : "border-border bg-surface hover:bg-surface-2",
              )}
            >
              <span className="flex items-start justify-between gap-2">
                <WalletLogo institution={a.institution} name={a.name} type={a.account_type} size="md" />
                {on ? (
                  <span className="grid size-5 place-items-center rounded-full bg-tile-fg text-tile">
                    <Check aria-hidden className="size-3.5" strokeWidth={3} />
                  </span>
                ) : null}
              </span>
              <span className="min-w-0">
                <span className="line-clamp-2 break-words text-sm font-semibold leading-tight">{a.name}</span>
                <span className={cx("tabular mt-0.5 block text-sm leading-snug", on ? "text-tile-muted" : "text-muted")}>
                  {balanceText(a, balance)}
                </span>
                {after !== null ? (
                  <span className={cx("tabular mt-0.5 block text-xs font-medium leading-snug", short ? "text-amber-200" : "text-tile-fg")}>
                    After: {balanceText(a, after)}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
      {(() => {
        const sel = accounts.find((a) => a.id === value);
        const after = sel && change !== null ? (sel.balance ?? 0) + change : null;
        return sel && after !== null && after < 0 && sel.account_type !== "Credit Card" ? (
          <p role="status" className="flex items-start gap-1.5 text-xs text-warning">
            <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
            Heads up: {sel.name} has {formatMoney(sel.balance ?? 0, sel.currency_code)}, so this takes it below zero.
          </p>
        ) : null;
      })()}
      {rest.length || extra ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {rest.length ? (
            <Select
              aria-label={`More ${name} wallets`}
              value=""
              onChange={(e) => e.target.value && onChange(e.target.value)}
              className="w-auto rounded-full py-1.5 text-sm"
            >
              <option value="">More wallets…</option>
              {rest.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {balanceText(a, a.balance ?? 0)}
                </option>
              ))}
            </Select>
          ) : null}
          {extra}
        </div>
      ) : null}
    </div>
  );
}

/** One-tap choices; the rest sit in a "More" select so nothing is ever out of reach. */
function ChipRow({
  name,
  options,
  value,
  onChange,
  max = 6,
  extra,
  allowNone = false,
}: {
  name: string;
  options: { id: string; label: string; icon?: ReactNode }[];
  value: string;
  onChange: (id: string) => void;
  max?: number;
  extra?: ReactNode;
  allowNone?: boolean;
}) {
  const visible = options.slice(0, max);
  const rest = options.slice(max);
  const hiddenSelected = rest.find((o) => o.id === value);
  return (
    <div role="radiogroup" aria-label={name} className="flex flex-wrap gap-1.5">
      {(hiddenSelected ? [...visible, hiddenSelected] : visible).map((o) => {
        const on = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.id)}
            className={cx(
              "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm transition",
              on ? "border-tile bg-tile text-tile-fg" : "border-border hover:bg-surface-2",
            )}
          >
            {on ? <Check aria-hidden className="size-3.5" /> : null}
            {o.icon}
            {o.label}
          </button>
        );
      })}
      {rest.length ? (
        <Select
          aria-label={`More ${name} options`}
          value=""
          onChange={(e) => e.target.value && onChange(e.target.value)}
          className="w-auto rounded-full py-1.5 text-sm"
        >
          <option value="">More…</option>
          {rest.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </Select>
      ) : null}
      {allowNone && value ? (
        <button type="button" onClick={() => onChange(value)} className="rounded-full px-2 py-1.5 text-xs text-muted hover:text-text">
          Clear
        </button>
      ) : null}
      {extra}
    </div>
  );
}

function DateChips({ today, value, onChange }: { today: string; value: string; onChange: (d: string) => void }) {
  const yesterday = addDays(today, -1);
  return (
    <div className="flex items-center gap-1.5">
      {[
        [today, "Today"],
        [yesterday, "Yesterday"],
      ].map(([d, label]) => (
        <button
          key={d}
          type="button"
          aria-pressed={value === d}
          onClick={() => onChange(d)}
          className={cx(
            "rounded-full border px-3 py-1.5 text-sm",
            value === d ? "border-brand bg-brand-soft font-medium text-brand" : "border-border hover:bg-surface-2",
          )}
        >
          {label}
        </button>
      ))}
      <input
        type="date"
        aria-label="Other date"
        value={value}
        max={today}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        className={cx(
          "w-9 rounded-full border bg-surface px-1.5 py-1.5 text-sm text-transparent [&::-webkit-calendar-picker-indicator]:m-0",
          value !== today && value !== yesterday ? "w-auto border-brand text-text" : "border-border",
        )}
      />
    </div>
  );
}

/** One-tap wallet setup from the common PH presets. */
function WalletPicker({ accounts, onDone }: { accounts: TxRef["accounts"]; onDone: () => void }) {
  const { notify } = useToast();
  const [pending, start] = useTransition();
  const have = new Set(accounts.map((a) => a.name.trim().toLowerCase()));
  const options = QUICK_WALLET_PRESETS.filter((l) => !have.has(l.toLowerCase()));
  const [chosen, setChosen] = useState<Set<string>>(new Set());

  if (!options.length) {
    return (
      <p className="text-sm text-muted">
        You have all the quick presets. Add any other wallet in{" "}
        <Link href="/wallets" className="text-brand hover:underline">
          Wallets
        </Link>
        .
      </p>
    );
  }

  const groups: [string, string[]][] = [
    ["E-wallets & cash", options.filter((l) => ["E-Wallet", "Cash"].includes(typeOf(l)))],
    ["Banks", options.filter((l) => typeOf(l) === "Bank")],
    ["Investing", options.filter((l) => typeOf(l) === "Investment")],
  ];

  return (
    <div className="space-y-3">
      {groups.map(([title, labels]) =>
        labels.length ? (
          <div key={title}>
            <p className="mb-1.5 text-xs font-medium text-muted">{title}</p>
            <div className="flex flex-wrap gap-1.5">
              {labels.map((l) => {
                const on = chosen.has(l);
                const usd = ACCOUNT_TEMPLATES.find((t) => t.label === l)?.currency === "USD";
                return (
                  <button
                    key={l}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      setChosen((c) => {
                        const n = new Set(c);
                        if (n.has(l)) n.delete(l);
                        else n.add(l);
                        return n;
                      })
                    }
                    className={cx(
                      "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm",
                      on ? "border-tile bg-tile text-tile-fg" : "border-border hover:bg-surface-2",
                    )}
                  >
                    {on ? <Check aria-hidden className="size-3.5" /> : <Plus aria-hidden className="size-3.5" />}
                    <WalletLogo name={l} type={typeOf(l)} size="sm" />
                    {l}
                    {usd ? <span className="text-[11px] opacity-80">USD</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null,
      )}
      <Button
        className="w-full"
        disabled={!chosen.size || pending}
        onClick={() =>
          start(async () => {
            const r = await safeAction(() => addPresetWallets([...chosen]));
            if (r.ok) {
              notify(r.message ?? "Wallets added");
              setChosen(new Set());
              onDone();
            } else notify(r.error, "error");
          })
        }
      >
        {pending ? "Adding…" : chosen.size ? `Add ${chosen.size} wallet${chosen.size === 1 ? "" : "s"}` : "Tap the wallets you use"}
      </Button>
    </div>
  );
}

function typeOf(label: string) {
  return ACCOUNT_TEMPLATES.find((t) => t.label === label)?.type ?? "Other";
}
