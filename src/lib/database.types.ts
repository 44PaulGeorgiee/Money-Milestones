/**
 * Database types for the Supabase client, in the shape `supabase gen types`
 * produces. Keep in sync with supabase/migrations/. To regenerate from a live
 * project instead:
 *   npx supabase gen types typescript --project-id <ref> > src/lib/database.types.ts
 *
 * Postgres `numeric` columns arrive as JSON numbers from PostgREST.
 */

export type AccountType = "Cash" | "Bank" | "E-Wallet" | "Credit Card" | "Investment" | "Other";
export type CategoryKind = "expense" | "income";
export type TxType =
  | "Expense"
  | "Income"
  | "Transfer"
  | "Debt Payment"
  | "Lending"
  | "Repayment"
  | "Investment Buy"
  | "Investment Sell";
export type TxStatus = "Paid" | "Planned" | "Pending";
export type RecurringType = "Bill" | "Subscription" | "Installment" | "Income";
export type Frequency = "Weekly" | "Biweekly" | "Monthly" | "Quarterly" | "Yearly" | "Once" | "Days of month";
export type RecurringStatus = "Upcoming" | "Paid" | "Postponed";
export type GoalStatus = "Active" | "Archived" | "Completed";
export type DebtDirection = "Debt Owed" | "Receivable";
export type DebtStatus = "Open" | "Settled";
export type AssetType = "US Stock" | "Crypto" | "PH Stock";
export type BudgetHealth = "On Track" | "Near Limit" | "Over Budget";

type Timestamps = { created_at: string; updated_at: string };

export type Profile = {
  id: string;
  display_name: string | null;
  base_currency: string;
  timezone: string;
} & Timestamps;

export type Currency = {
  user_id: string;
  code: string;
  name: string;
  symbol: string;
  fx_rate_to_php: number;
  is_base: boolean;
  /** When this rate was set (the provider's time for API rates). */
  rate_as_of: string;
  rate_source: "manual" | "api";
} & Timestamps;

export type Account = {
  id: string;
  user_id: string;
  name: string;
  account_type: AccountType;
  institution: string | null;
  currency_code: string;
  opening_balance: number;
  credit_limit: number | null;
  statement_day: number | null;
  due_day: number | null;
  billed_amount: number | null;
  color: string | null;
  sort_order: number;
  is_archived: boolean;
} & Timestamps;

export type Category = {
  id: string;
  user_id: string;
  name: string;
  kind: CategoryKind;
  icon: string | null;
  color: string | null;
  sort_order: number;
  is_archived: boolean;
  /** Needs / Wants / Savings for expense categories; null for income. */
  budget_group: "Needs" | "Wants" | "Savings" | null;
} & Timestamps;

export type Subcategory = {
  id: string;
  user_id: string;
  category_id: string;
  name: string;
  sort_order: number;
  is_archived: boolean;
} & Timestamps;

export type Transaction = {
  id: string;
  user_id: string;
  tx_date: string;
  tx_type: TxType;
  description: string | null;
  account_id: string | null;
  to_account_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  amount: number;
  currency_code: string;
  fx_rate_used: number;
  amount_php: number;
  status: TxStatus;
  notes: string | null;
  receipt_url: string | null;
  recurring_item_id: string | null;
  debt_id: string | null;
  investment_id: string | null;
} & Timestamps;

export type Budget = {
  id: string;
  user_id: string;
  month: string;
  /** Needs / Wants / Savings. With no category the budget covers the whole group. */
  budget_group: "Needs" | "Wants" | "Savings";
  category_id: string | null;
  subcategory_id: string | null;
  limit_amount: number;
  notes: string | null;
} & Timestamps;

export type RecurringItem = {
  id: string;
  user_id: string;
  name: string;
  item_type: RecurringType;
  amount: number;
  currency_code: string;
  account_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  frequency: Frequency;
  next_due_date: string;
  installments_total: number | null;
  installments_remaining: number | null;
  status: RecurringStatus;
  notes: string | null;
  /** 'Days of month' schedules: days 1–31 (past the month's end = its last day). */
  days_of_month: number[] | null;
  /** Due on the working day before when a date lands on a weekend or PH holiday. */
  pay_early: boolean;
  /** Stops after this date (null = no end). */
  end_date: string | null;
  /** Unadjusted schedule date behind next_due_date (null on rows saved before the migration). */
  nominal_due_date: string | null;
} & Timestamps;

/** Archive: frozen year-end figures (see lib/year-review.ts `SnapshotData`). */
export type YearSnapshot = {
  id: string;
  user_id: string;
  year: number;
  data: Record<string, unknown>;
  saved_at: string;
};

export type SavingsGoal = {
  id: string;
  user_id: string;
  name: string;
  target_amount: number;
  current_saved: number;
  target_date: string | null;
  account_id: string | null;
  status: GoalStatus;
  color: string | null;
  notes: string | null;
} & Timestamps;

export type DebtReceivable = {
  id: string;
  user_id: string;
  direction: DebtDirection;
  counterparty: string;
  original_amount: number;
  repaid_amount: number;
  remaining_balance: number;
  currency_code: string;
  start_date: string;
  due_date: string | null;
  status: DebtStatus;
  notes: string | null;
} & Timestamps;

export type Investment = {
  id: string;
  user_id: string;
  ticker: string;
  name: string | null;
  asset_type: AssetType;
  account_id: string | null;
  quantity: number;
  avg_buy_price_usd: number;
  current_price_usd: number;
  fx_rate_usd_to_php: number;
  cost_basis_usd: number;
  market_value_usd: number;
  cost_basis_php: number;
  market_value_php: number;
  gain_loss_php: number;
  price_updated_at: string;
  notes: string | null;
} & Timestamps;

// ---- views -----------------------------------------------------------------

export type AccountBalance = {
  id: string;
  user_id: string;
  name: string;
  account_type: AccountType;
  institution: string | null;
  currency_code: string;
  opening_balance: number;
  credit_limit: number | null;
  statement_day: number | null;
  due_day: number | null;
  billed_amount: number | null;
  color: string | null;
  sort_order: number;
  is_archived: boolean;
  fx_rate_to_php: number;
  balance: number;
  balance_php: number;
  utilization_pct: number | null;
  available_credit: number | null;
};

export type BudgetStatusRow = {
  id: string;
  user_id: string;
  month: string;
  /** null for a whole-group budget (category_name is then the group's name). */
  category_id: string | null;
  category_name: string;
  category_icon: string | null;
  subcategory_id: string | null;
  subcategory_name: string | null;
  limit_amount: number;
  notes: string | null;
  actual_spent: number;
  remaining: number;
  pct_used: number;
  status: BudgetHealth;
  budget_group: "Needs" | "Wants" | "Savings";
};

export type SavingsGoalProgress = {
  id: string;
  user_id: string;
  name: string;
  target_amount: number;
  current_saved: number;
  target_date: string | null;
  account_id: string | null;
  status: GoalStatus;
  color: string | null;
  notes: string | null;
  created_at: string;
  remaining_amount: number;
  progress_pct: number;
  months_left: number | null;
  required_monthly: number | null;
};

export type InvestmentHolding = {
  id: string;
  user_id: string;
  ticker: string;
  name: string | null;
  asset_type: AssetType;
  account_id: string | null;
  quantity: number;
  avg_buy_price_usd: number;
  current_price_usd: number;
  /** The USD→PHP rate when bought (cost rate). 1 for PH stocks. */
  fx_rate_usd_to_php: number;
  /** null for PH stocks */
  cost_basis_usd: number | null;
  /** null for PH stocks */
  market_value_usd: number | null;
  cost_basis_php: number;
  market_value_php: number;
  gain_loss_php: number;
  gain_loss_pct: number | null;
  allocation_pct: number;
  price_updated_at: string;
  notes: string | null;
  /** 'PHP' for PH stocks (prices in the *_usd columns are pesos), else 'USD'. */
  quote_currency: "PHP" | "USD";
  /** Rate the value uses: today's USD rate from Settings (1 for PH stocks). */
  fx_rate_current: number;
  /** When that rate was set; null for PH stocks. */
  fx_rate_as_of: string | null;
  /** Gain from the asset's price moving, at today's rate. */
  price_gain_php: number;
  /** Gain from the peso moving against the dollar since you bought. */
  fx_gain_php: number;
};

/** Shared PSE price list (no user_id). Signed-in users can read it, nobody writes via the API. */
export type MarketQuotePsei = {
  symbol: string;
  quote_date: string;
  close_value: number | null;
  currency: string | null;
  source_note: string | null;
  fetched_at: string | null;
};

// ---- Supabase client schema ------------------------------------------------

/** Columns the database fills in (defaults, generated columns, timestamps). */
type Generated = "created_at" | "updated_at";

type Insertable<Row, Optional extends keyof Row, Omitted extends keyof Row = never> = Omit<
  Row,
  Optional | Omitted | Generated
> &
  Partial<Pick<Row, Exclude<Optional, Omitted>>>;

type TableDef<Row, Insert> = {
  Row: Row;
  Insert: Insert;
  Update: Partial<Insert>;
  Relationships: [];
};

type ViewDef<Row> = { Row: Row; Relationships: [] };

export type Database = {
  public: {
    Tables: {
      profiles: TableDef<Profile, Insertable<Profile, "display_name" | "base_currency" | "timezone">>;
      config_currencies: TableDef<Currency, Insertable<Currency, "user_id" | "symbol" | "is_base" | "rate_as_of" | "rate_source">>;
      accounts: TableDef<
        Account,
        Insertable<
          Account,
          | "id"
          | "user_id"
          | "institution"
          | "currency_code"
          | "opening_balance"
          | "credit_limit"
          | "statement_day"
          | "due_day"
          | "billed_amount"
          | "color"
          | "sort_order"
          | "is_archived"
        >
      >;
      categories: TableDef<
        Category,
        Insertable<Category, "id" | "user_id" | "icon" | "color" | "sort_order" | "is_archived" | "budget_group">
      >;
      subcategories: TableDef<
        Subcategory,
        Insertable<Subcategory, "id" | "user_id" | "sort_order" | "is_archived">
      >;
      transactions: TableDef<
        Transaction,
        Insertable<
          Transaction,
          | "id"
          | "user_id"
          | "tx_date"
          | "description"
          | "account_id"
          | "to_account_id"
          | "category_id"
          | "subcategory_id"
          | "currency_code"
          | "fx_rate_used"
          | "status"
          | "notes"
          | "receipt_url"
          | "recurring_item_id"
          | "debt_id"
          | "investment_id",
          "amount_php"
        >
      >;
      budgets: TableDef<
        Budget,
        Insertable<Budget, "id" | "user_id" | "category_id" | "subcategory_id" | "notes">
      >;
      recurring_items: TableDef<
        RecurringItem,
        Insertable<
          RecurringItem,
          | "id"
          | "user_id"
          | "currency_code"
          | "account_id"
          | "category_id"
          | "subcategory_id"
          | "frequency"
          | "installments_total"
          | "installments_remaining"
          | "status"
          | "notes"
          | "days_of_month"
          | "pay_early"
          | "end_date"
          | "nominal_due_date"
        >
      >;
      year_snapshots: TableDef<YearSnapshot, Insertable<YearSnapshot, "id" | "user_id" | "saved_at">>;
      savings_goals: TableDef<
        SavingsGoal,
        Insertable<
          SavingsGoal,
          "id" | "user_id" | "current_saved" | "target_date" | "account_id" | "status" | "color" | "notes"
        >
      >;
      debts_receivables: TableDef<
        DebtReceivable,
        Insertable<
          DebtReceivable,
          "id" | "user_id" | "repaid_amount" | "currency_code" | "start_date" | "due_date" | "notes",
          "remaining_balance" | "status"
        >
      >;
      investments: TableDef<
        Investment,
        Insertable<
          Investment,
          "id" | "user_id" | "name" | "account_id" | "price_updated_at" | "notes",
          | "cost_basis_usd"
          | "market_value_usd"
          | "cost_basis_php"
          | "market_value_php"
          | "gain_loss_php"
        >
      >;
      market_quotes_PSEI: TableDef<MarketQuotePsei, MarketQuotePsei>;
    };
    Views: {
      account_balances: ViewDef<AccountBalance>;
      budget_status: ViewDef<BudgetStatusRow>;
      savings_goal_progress: ViewDef<SavingsGoalProgress>;
      investment_holdings: ViewDef<InvestmentHolding>;
    };
    Functions: {
      mark_recurring_paid: {
        Args: {
          p_item_id: string;
          p_paid_date?: string | null;
          p_account_id?: string | null;
          p_log_transaction?: boolean;
          p_expected_due_date?: string | null;
        };
        Returns: string | null;
      };
      postpone_recurring: { Args: { p_item_id: string; p_new_date: string }; Returns: undefined };
      log_debt_repayment: {
        Args: {
          p_debt_id: string;
          p_amount: number;
          p_account_id?: string | null;
          p_tx_date?: string | null;
          p_notes?: string | null;
        };
        Returns: string | null;
      };
      contribute_to_goal: { Args: { p_goal_id: string; p_amount: number }; Returns: undefined };
      ensure_my_profile: { Args: Record<string, never>; Returns: undefined };
      /** 0 = allowed; otherwise seconds until the caller's window for `p_bucket` resets. */
      take_rate_limit: { Args: { p_bucket: string; p_max: number; p_window_seconds: number }; Returns: number };
      local_today: { Args: Record<string, never>; Returns: string };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
