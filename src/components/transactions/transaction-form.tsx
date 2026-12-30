"use client";

import { Calculator, ClipboardPaste, Loader2, Paperclip, Sparkles, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { useToast } from "@/components/toast";
import { Button, cx, Field, Input, Select, Textarea } from "@/components/ui";
import { discardReceipt, saveTransaction } from "@/lib/actions/transactions";
import { evaluateExpression, looksLikeExpression } from "@/lib/calc";
import { TX_NEEDS_CATEGORY, TX_STATUSES, TX_TYPES, TX_TYPE_HELP, TX_USES_TO_ACCOUNT } from "@/lib/constants";
import type { TxStatus, TxType } from "@/lib/database.types";
import { formatMoney } from "@/lib/format";
import { parseQuickEntry } from "@/lib/parser";
import { createClient } from "@/lib/supabase/client";

export type FormAccount = {
  id: string;
  name: string;
  institution: string | null;
  account_type: string;
  currency_code: string;
  is_archived: boolean;
  /** Live balance in the wallet's own currency (Paid transactions only). */
  balance?: number;
};
export type FormCategory = { id: string; name: string; kind: "expense" | "income"; icon: string | null; is_archived: boolean };
export type FormSubcategory = { id: string; name: string; category_id: string; is_archived: boolean };
export type FormCurrency = { code: string; fx_rate_to_php: number };

export type TxRef = {
  accounts: FormAccount[];
  categories: FormCategory[];
  subcategories: FormSubcategory[];
  currencies: FormCurrency[];
  today: string;
  userId: string;
};

export type TxDraft = {
  id?: string;
  tx_type: TxType;
  amount: string;
  currency_code: string;
  fx_rate_used: string;
  tx_date: string;
  status: TxStatus;
  account_id: string;
  to_account_id: string;
  category_id: string;
  subcategory_id: string;
  description: string;
  notes: string;
  receipt_url: string;
};

const LAST_ACCOUNT_KEY = "tarsi:last-account";

function subscribeStorage(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

export function emptyDraft(ref: TxRef): TxDraft {
  return {
    tx_type: "Expense",
    amount: "",
    currency_code: "PHP",
    fx_rate_used: "",
    tx_date: ref.today,
    status: "Paid",
    account_id: "",
    to_account_id: "",
    category_id: "",
    subcategory_id: "",
    description: "",
    notes: "",
    receipt_url: "",
  };
}

/** Event other components use to prefill the quick-add form ("Duplicate"). */
export const PREFILL_EVENT = "tarsi:prefill-transaction";
export function requestPrefill(draft: Partial<TxDraft>) {
  window.dispatchEvent(new CustomEvent(PREFILL_EVENT, { detail: draft }));
}

const KEYPAD = ["7", "8", "9", "÷", "4", "5", "6", "×", "1", "2", "3", "−", "0", ".", "⌫", "+"];

function QuickCalculator({ value, onChange, onClose }: { value: string; onChange: (v: string) => void; onClose: () => void }) {
  const result = evaluateExpression(value);
  const press = (key: string) => {
    if (key === "⌫") onChange(value.slice(0, -1));
    else onChange(value + ({ "÷": "/", "×": "*", "−": "-" }[key] ?? key));
  };
  return (
    <div className="mt-2 rounded-2xl border border-border bg-surface-2 p-2" role="group" aria-label="Quick calculator">
      <div className="mb-2 flex items-center justify-between px-1 text-sm">
        <span className="tabular truncate text-muted">{value || "0"}</span>
        <span className="tabular font-semibold">= {result === null ? "…" : result.toLocaleString("en-PH")}</span>
      </div>
      <div className="grid grid-cols-4 gap-1">
        {KEYPAD.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => press(k)}
            className="rounded-lg bg-surface py-2 text-sm font-medium hover:bg-bg"
            aria-label={k === "⌫" ? "Backspace" : k}
          >
            {k}
          </button>
        ))}
        <button type="button" onClick={() => onChange("")} className="col-span-2 rounded-lg bg-surface py-2 text-xs hover:bg-bg">
          Clear
        </button>
        <button
          type="button"
          disabled={result === null}
          onClick={() => {
            if (result !== null) onChange(String(result));
            onClose();
          }}
          className="col-span-2 rounded-lg bg-brand py-2 text-xs font-medium text-brand-fg disabled:opacity-50"
        >
          Use result
        </button>
      </div>
    </div>
  );
}

export function TransactionForm({
  data: refData,
  initial,
  showParser = true,
  onSaved,
}: {
  data: TxRef;
  initial?: TxDraft;
  showParser?: boolean;
  onSaved?: () => void;
}) {
  const isEdit = Boolean(initial?.id);
  const [draft, setDraft] = useState<TxDraft>(() => initial ?? emptyDraft(refData));
  const [phrase, setPhrase] = useState("");
  const [hints, setHints] = useState<string[]>([]);
  const [calcOpen, setCalcOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [receiptName, setReceiptName] = useState<string | null>(initial?.receipt_url ? "Attached receipt" : null);
  const [formKey, setFormKey] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { notify } = useToast();

  // Last-used account (new entries only), read hydration-safely from localStorage.
  const remembered = useSyncExternalStore(
    subscribeStorage,
    () => (isEdit ? null : window.localStorage.getItem(LAST_ACCOUNT_KEY)),
    () => null,
  );
  const rememberedValid = remembered && refData.accounts.some((a) => a.id === remembered && !a.is_archived) ? remembered : "";
  const accountId = draft.account_id || rememberedValid;

  const activeAccounts = useMemo(
    () => refData.accounts.filter((a) => !a.is_archived || a.id === accountId || a.id === draft.to_account_id),
    [refData.accounts, accountId, draft.to_account_id],
  );
  const rates = useMemo(() => Object.fromEntries(refData.currencies.map((c) => [c.code, Number(c.fx_rate_to_php)])), [refData.currencies]);

  // Accept prefill requests (Duplicate button, deep links).
  useEffect(() => {
    if (isEdit) return;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<Partial<TxDraft>>).detail;
      setDraft({ ...emptyDraft(refData), ...detail, id: undefined, receipt_url: "", tx_date: refData.today });
      setReceiptName(null);
      containerRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      notify("Copied into the form. Adjust and save.");
    };
    window.addEventListener(PREFILL_EVENT, handler);
    return () => window.removeEventListener(PREFILL_EVENT, handler);
  }, [isEdit, refData, notify]);

  const set = <K extends keyof TxDraft>(key: K, value: TxDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  /** Changing type clears a category of the wrong kind (expense vs income). */
  const changeType = (type: TxType) =>
    setDraft((d) => {
      const kindOf = (t: TxType) => (t === "Income" ? "income" : "expense");
      const keepCategory = kindOf(type) === kindOf(d.tx_type);
      return { ...d, tx_type: type, ...(keepCategory ? {} : { category_id: "", subcategory_id: "" }) };
    });

  const needsCategory = TX_NEEDS_CATEGORY.includes(draft.tx_type);
  const usesTo = TX_USES_TO_ACCOUNT.includes(draft.tx_type);
  const categoryKind = draft.tx_type === "Income" ? "income" : "expense";
  const categories = refData.categories.filter((c) => c.kind === categoryKind && (!c.is_archived || c.id === draft.category_id));
  const subcategories = refData.subcategories.filter(
    (s) => s.category_id === draft.category_id && (!s.is_archived || s.id === draft.subcategory_id),
  );

  const amountValue = evaluateExpression(draft.amount);
  const fx = draft.currency_code === "PHP" ? 1 : Number(String(draft.fx_rate_used || rates[draft.currency_code] || 0).replace(/,/g, ""));
  const phpPreview = amountValue !== null && fx > 0 ? amountValue * fx : null;

  function applyParsed(text: string) {
    if (!text.trim()) return;
    const parsed = parseQuickEntry(text, {
      accounts: refData.accounts.filter((a) => !a.is_archived),
      categories: refData.categories.filter((c) => !c.is_archived),
      subcategories: refData.subcategories.filter((s) => !s.is_archived),
      today: refData.today,
    });
    setDraft((d) => ({
      ...d,
      tx_type: parsed.tx_type,
      amount: parsed.amount !== null ? String(parsed.amount) : d.amount,
      currency_code: parsed.currency_code,
      fx_rate_used: parsed.currency_code === "PHP" ? "" : String(rates[parsed.currency_code] ?? ""),
      tx_date: parsed.tx_date,
      status: parsed.status,
      account_id: parsed.account_id ?? d.account_id,
      to_account_id: parsed.to_account_id ?? "",
      category_id: parsed.category_id ?? "",
      subcategory_id: parsed.subcategory_id ?? "",
      description: parsed.description || d.description,
    }));
    const acct = refData.accounts.find((a) => a.id === parsed.account_id);
    setHints([...(acct ? [`Account: ${acct.name}`] : []), ...parsed.hints]);
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) return notify("Clipboard is empty", "error");
      const oneLine = text.replace(/\s+/g, " ").trim().slice(0, 300);
      setPhrase(oneLine);
      applyParsed(oneLine);
    } catch {
      notify("Clipboard access was blocked. Paste into the box instead.", "error");
    }
  }

  async function onReceiptChange(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return notify("Receipts must be 5 MB or smaller", "error");
    setUploading(true);
    try {
      const ext = (file.name.split(".").pop() ?? "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
      const path = `${refData.userId}/${crypto.randomUUID()}.${ext}`;
      const { error } = await createClient().storage.from("receipts").upload(path, file, {
        contentType: file.type || undefined,
        upsert: false,
      });
      if (error) throw error;
      if (draft.receipt_url && !isEdit) void discardReceipt(draft.receipt_url);
      set("receipt_url", path);
      setReceiptName(file.name);
    } catch (e) {
      notify(e instanceof Error ? `Upload failed: ${e.message}` : "Upload failed", "error");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function removeReceipt() {
    // Edits keep the old file until saved; new uploads are cleaned up right away.
    if (draft.receipt_url && (!isEdit || draft.receipt_url !== initial?.receipt_url)) void discardReceipt(draft.receipt_url);
    set("receipt_url", "");
    setReceiptName(null);
  }

  function onSuccess() {
    if (accountId) window.localStorage.setItem(LAST_ACCOUNT_KEY, accountId);
    if (!isEdit) {
      // Keep account, date and type for rapid entry; clear the rest.
      setDraft((d) => ({
        ...emptyDraft(refData),
        account_id: accountId,
        tx_date: d.tx_date,
        tx_type: d.tx_type,
        status: d.status,
      }));
      setPhrase("");
      setHints([]);
      setReceiptName(null);
      setFormKey((k) => k + 1);
    }
    onSaved?.();
  }

  const id = (name: string) => `${isEdit ? "edit" : "new"}-${name}`;

  return (
    <div ref={containerRef} className="scroll-mt-20">
      {showParser ? (
        <div className="mb-4 rounded-2xl bg-brand-soft p-3">
          <label htmlFor={id("phrase")} className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-brand">
            <Sparkles aria-hidden className="size-3.5" /> Talk to Kaha
            <span className="font-normal text-muted">· works offline</span>
          </label>
          <div className="flex gap-2">
            <Input
              id={id("phrase")}
              value={phrase}
              onChange={(e) => setPhrase(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  applyParsed(phrase);
                }
              }}
              placeholder='e.g. "Grab 320 GCash" or "Salary 30k BPI"'
              autoComplete="off"
              enterKeyHint="go"
            />
            <Button variant="secondary" onClick={() => applyParsed(phrase)} disabled={!phrase.trim()}>
              Fill
            </Button>
            <Button variant="ghost" onClick={pasteFromClipboard} aria-label="Paste from clipboard and fill" title="Paste SMS / text and fill">
              <ClipboardPaste aria-hidden className="size-4" />
            </Button>
          </div>
          {hints.length ? (
            <ul className="mt-2 flex flex-wrap gap-1" aria-label="Recognised">
              {hints.map((h) => (
                <li key={h} className="rounded-full bg-surface px-2 py-0.5 text-[11px] text-muted">
                  {h}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <ActionForm key={formKey} action={saveTransaction} onSuccess={onSuccess} keepOpen={!isEdit}>
        {draft.id ? <input type="hidden" name="id" value={draft.id} /> : null}
        <input type="hidden" name="receipt_url" value={draft.receipt_url} />

        <div role="radiogroup" aria-label="Transaction type" className="flex flex-wrap gap-1">
          {(["Expense", "Income", "Transfer"] as TxType[]).map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={draft.tx_type === t}
              onClick={() => changeType(t)}
              className={cx(
                "rounded-full border px-3 py-1 text-xs font-medium",
                draft.tx_type === t ? "border-tile bg-tile text-tile-fg" : "border-border hover:bg-surface-2",
              )}
            >
              {t}
            </button>
          ))}
          <Select
            aria-label="Other transaction types"
            name="tx_type"
            value={draft.tx_type}
            onChange={(e) => changeType(e.target.value as TxType)}
            className="w-auto rounded-full py-1 text-xs"
          >
            {TX_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </div>
        <p className="-mt-1 text-[11px] text-muted">{TX_TYPE_HELP[draft.tx_type]}</p>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Amount" htmlFor={id("amount")} className="col-span-2">
            <div className="flex gap-1.5">
              <Input
                id={id("amount")}
                name="amount"
                value={draft.amount}
                onChange={(e) => set("amount", e.target.value)}
                inputMode="decimal"
                placeholder="0.00 or 320+45"
                autoComplete="off"
                required
                className="tabular text-base font-semibold"
              />
              <Button
                variant="secondary"
                onClick={() => setCalcOpen((v) => !v)}
                aria-expanded={calcOpen}
                aria-label="Quick calculator"
                title="Quick calculator"
              >
                <Calculator aria-hidden className="size-4" />
              </Button>
            </div>
            {looksLikeExpression(draft.amount) ? (
              <p className="tabular text-[11px] text-muted" aria-live="polite">
                = {amountValue === null ? "invalid expression" : amountValue.toLocaleString("en-PH")}
              </p>
            ) : null}
            {calcOpen ? (
              <QuickCalculator value={draft.amount} onChange={(v) => set("amount", v)} onClose={() => setCalcOpen(false)} />
            ) : null}
          </Field>
          <Field label="Currency" htmlFor={id("currency")}>
            <Select
              id={id("currency")}
              name="currency_code"
              value={draft.currency_code}
              onChange={(e) => {
                const code = e.target.value;
                setDraft((d) => ({ ...d, currency_code: code, fx_rate_used: code === "PHP" ? "" : String(rates[code] ?? "") }));
              }}
            >
              {refData.currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date" htmlFor={id("date")}>
            <Input
              id={id("date")}
              name="tx_date"
              type="date"
              value={draft.tx_date}
              onChange={(e) => set("tx_date", e.target.value)}
              required
            />
          </Field>
        </div>

        {draft.currency_code !== "PHP" ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={`FX rate (₱ per 1 ${draft.currency_code})`} htmlFor={id("fx")}>
              <Input
                id={id("fx")}
                name="fx_rate_used"
                inputMode="decimal"
                value={draft.fx_rate_used}
                onChange={(e) => set("fx_rate_used", e.target.value)}
              />
            </Field>
            <div className="flex flex-col justify-end pb-2 text-sm">
              <span className="text-xs text-muted">In pesos</span>
              <span className="tabular font-semibold">{phpPreview === null ? "—" : formatMoney(phpPreview)}</span>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={draft.tx_type === "Income" || draft.tx_type === "Repayment" ? "Into account" : "From account"} htmlFor={id("account")}>
            <Select
              id={id("account")}
              name="account_id"
              value={accountId}
              onChange={(e) => {
                const acct = refData.accounts.find((a) => a.id === e.target.value);
                setDraft((d) => ({
                  ...d,
                  account_id: e.target.value,
                  ...(acct
                    ? {
                        currency_code: acct.currency_code,
                        fx_rate_used: acct.currency_code === "PHP" ? "" : String(rates[acct.currency_code] ?? ""),
                      }
                    : {}),
                }));
              }}
            >
              <option value="">— Select account —</option>
              {activeAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.currency_code !== "PHP" ? ` (${a.currency_code})` : ""}
                </option>
              ))}
            </Select>
          </Field>
          {usesTo ? (
            <Field label={draft.tx_type === "Debt Payment" ? "Paying into (card/loan, optional)" : "To account"} htmlFor={id("to")}>
              <Select id={id("to")} name="to_account_id" value={draft.to_account_id} onChange={(e) => set("to_account_id", e.target.value)}>
                <option value="">{draft.tx_type === "Transfer" ? "— Select account —" : "— None —"}</option>
                {activeAccounts
                  .filter((a) => a.id !== accountId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </Select>
            </Field>
          ) : (
            <Field label="Status" htmlFor={id("status")}>
              <Select id={id("status")} name="status" value={draft.status} onChange={(e) => set("status", e.target.value as TxStatus)}>
                {TX_STATUSES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        {usesTo ? <input type="hidden" name="status" value={draft.status} /> : null}

        {needsCategory ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Category" htmlFor={id("category")}>
              <Select
                id={id("category")}
                name="category_id"
                value={draft.category_id}
                onChange={(e) => setDraft((d) => ({ ...d, category_id: e.target.value, subcategory_id: "" }))}
              >
                <option value="">— Uncategorized —</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon ? `${c.icon} ` : ""}
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Subcategory" htmlFor={id("subcategory")}>
              <Select
                id={id("subcategory")}
                name="subcategory_id"
                value={draft.subcategory_id}
                onChange={(e) => set("subcategory_id", e.target.value)}
                disabled={!draft.category_id || subcategories.length === 0}
              >
                <option value="">— None —</option>
                {subcategories.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : null}

        <Field label="Description" htmlFor={id("desc")}>
          <Input
            id={id("desc")}
            name="description"
            value={draft.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Merchant or what it was for"
            maxLength={200}
          />
        </Field>

        <details className="group" open={Boolean(draft.notes || draft.receipt_url)}>
          <summary className="cursor-pointer text-xs font-medium text-muted select-none">Notes & receipt</summary>
          <div className="mt-2 space-y-3">
            <Field label="Notes" htmlFor={id("notes")}>
              <Textarea id={id("notes")} name="notes" value={draft.notes} onChange={(e) => set("notes", e.target.value)} maxLength={2000} />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
                className="sr-only"
                id={id("receipt")}
                onChange={(e) => onReceiptChange(e.target.files?.[0])}
              />
              <label htmlFor={id("receipt")} className="inline-flex cursor-pointer items-center gap-1.5 rounded-2xl border border-border px-3 py-1.5 text-xs hover:bg-surface-2">
                {uploading ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Paperclip aria-hidden className="size-3.5" />}
                {receiptName ? "Replace receipt" : "Attach receipt"}
              </label>
              {receiptName ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs">
                  {receiptName}
                  <button type="button" onClick={removeReceipt} aria-label="Remove receipt" className="rounded-full p-0.5 hover:bg-bg">
                    <X aria-hidden className="size-3" />
                  </button>
                </span>
              ) : (
                <span className="text-[11px] text-muted">JPG, PNG, WEBP, HEIC or PDF · max 5 MB</span>
              )}
            </div>
          </div>
        </details>

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="tabular text-sm text-muted">
            {phpPreview !== null ? `Total ${formatMoney(phpPreview)}` : ""}
          </span>
          <SubmitButton>{isEdit ? "Save changes" : "Save transaction"}</SubmitButton>
        </div>
      </ActionForm>
    </div>
  );
}
