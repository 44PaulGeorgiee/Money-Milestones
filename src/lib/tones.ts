import type { Tone } from "@/components/ui";
import type { BudgetHealth } from "./database.types";

export const HEALTH_TONE: Record<BudgetHealth, Tone> = {
  "On Track": "good",
  "Near Limit": "warning",
  "Over Budget": "critical",
};
