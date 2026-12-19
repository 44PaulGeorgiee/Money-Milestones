"use client";

import { Copy, ClipboardCopy, Pencil, Receipt, Trash2, CheckCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { ActionButton } from "@/components/action-form";
import { ControlledDialog } from "@/components/dialog";
import { useToast } from "@/components/toast";
import { Button, Card } from "@/components/ui";
import { deleteTransaction, markTransactionPaid } from "@/lib/actions/transactions";
import type { Transaction } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/client";
import { requestPrefill, TransactionForm, type TxDraft, type TxRef } from "./transaction-form";

const EDIT_EVENT = "tarsi:edit-transaction";

export type RowTx = Pick<
  Transaction,
  | "id"
  | "tx_type"
  | "amount"
  | "currency_code"
  | "fx_rate_used"
  | "tx_date"
  | "status"
  | "account_id"
  | "to_account_id"
  | "category_id"
  | "subcategory_id"
  | "description"
  | "notes"
  | "receipt_url"
>;

function toDraft(tx: RowTx): TxDraft {
  return {
    id: tx.id,
    tx_type: tx.tx_type,
    amount: String(tx.amount),
    currency_code: tx.currency_code,
    fx_rate_used: tx.currency_code === "PHP" ? "" : String(tx.fx_rate_used),
    tx_date: tx.tx_date,
    status: tx.status,
    account_id: tx.account_id ?? "",
    to_account_id: tx.to_account_id ?? "",
    category_id: tx.category_id ?? "",
    subcategory_id: tx.subcategory_id ?? "",
    description: tx.description ?? "",
    notes: tx.notes ?? "",
    receipt_url: tx.receipt_url ?? "",
  };
}

/** Quick-add card + a single shared edit dialog (rows open it via an event). */
export function TransactionsWorkspace({ data }: { data: TxRef }) {
  const [editing, setEditing] = useState<TxDraft | null>(null);

  useEffect(() => {
    const handler = (e: Event) => setEditing(toDraft((e as CustomEvent<RowTx>).detail));
    window.addEventListener(EDIT_EVENT, handler);
    return () => window.removeEventListener(EDIT_EVENT, handler);
  }, []);

  return (
    <>
      <Card id="add" className="scroll-mt-20">
        <h2 className="mb-3 text-sm font-semibold">Log a transaction</h2>
        <TransactionForm data={data} />
      </Card>
      <ControlledDialog open={editing !== null} onClose={() => setEditing(null)} title="Edit transaction">
        {editing ? <TransactionForm key={editing.id} data={data} initial={editing} showParser={false} /> : null}
      </ControlledDialog>
    </>
  );
}

/** Short phrase that the Talk-to-Tarsi parser can read back ("Grab 320 GCash"). */
function toPhrase(tx: RowTx, accountName: string | undefined) {
  const amount = tx.currency_code === "PHP" ? String(tx.amount) : `${tx.currency_code} ${tx.amount}`;
  return [tx.tx_type === "Expense" ? "" : tx.tx_type.toLowerCase(), tx.description ?? "", amount, accountName ?? ""]
    .filter(Boolean)
    .join(" ");
}

export function RowActions({ tx, accountName }: { tx: RowTx; accountName?: string }) {
  const { notify } = useToast();
  return (
    <div className="flex items-center gap-0.5">
      {tx.status !== "Paid" ? (
        <ActionButton action={markTransactionPaid.bind(null, tx.id, undefined)} label="Mark paid">
          <CheckCheck aria-hidden className="size-3.5" />
        </ActionButton>
      ) : null}
      <Button
        variant="ghost"
        size="sm"
        aria-label="Edit"
        title="Edit"
        onClick={() => window.dispatchEvent(new CustomEvent(EDIT_EVENT, { detail: tx }))}
      >
        <Pencil aria-hidden className="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label="Duplicate into form"
        title="Duplicate into form"
        onClick={() => requestPrefill(toDraft(tx))}
      >
        <Copy aria-hidden className="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        aria-label="Copy as text"
        title="Copy as text (paste into Talk to Tarsi)"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(toPhrase(tx, accountName));
            notify("Copied");
          } catch {
            notify("Clipboard access was blocked", "error");
          }
        }}
      >
        <ClipboardCopy aria-hidden className="size-3.5" />
      </Button>
      <ActionButton
        action={deleteTransaction.bind(null, tx.id)}
        confirm="Delete this transaction? This cannot be undone."
        label="Delete"
      >
        <Trash2 aria-hidden className="size-3.5" />
      </ActionButton>
    </div>
  );
}

/** Opens a short-lived signed URL for a private receipt. */
export function ReceiptLink({ path }: { path: string }) {
  const { notify } = useToast();
  return (
    <button
      type="button"
      title="View receipt"
      aria-label="View receipt"
      className="rounded p-0.5 text-muted hover:text-text"
      onClick={async () => {
        // Open synchronously (inside the click) so popup blockers allow it.
        const win = window.open("about:blank", "_blank");
        if (win) win.opener = null;
        const { data, error } = await createClient().storage.from("receipts").createSignedUrl(path, 60);
        if (error || !data) {
          win?.close();
          return notify("Could not open receipt", "error");
        }
        if (win) win.location.href = data.signedUrl;
        else window.location.href = data.signedUrl;
      }}
    >
      <Receipt aria-hidden className="size-3.5" />
    </button>
  );
}
