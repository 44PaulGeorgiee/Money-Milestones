import { ChevronRight, Split } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Card, PageHeader } from "@/components/ui";
import { TOOLS } from "@/lib/tools";

export const metadata: Metadata = { title: "Tools" };

const ICONS = { split: Split } as const;

export default function ToolsPage() {
  return (
    <>
      <PageHeader title="Tools" description="Quick calculators to help you plan your money." />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TOOLS.map((t) => {
          const Icon = ICONS[t.icon];
          return (
            <li key={t.href}>
              <Link href={t.href} className="group block h-full rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-2">
                <Card className="flex h-full items-start gap-3 transition group-hover:border-brand">
                  <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand">
                    <Icon className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{t.name}</span>
                    <span className="block text-sm text-muted">{t.description}</span>
                  </span>
                  <ChevronRight aria-hidden className="size-4 self-center text-muted" />
                </Card>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
