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
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {TOOLS.map((t, i) => {
          const Icon = ICONS[t.icon];
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                className="group block h-full rounded-3xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              >
                {/* Solid green tiles; every other one in deep green, as in the design. */}
                <Card
                  tone={i % 3 === 1 ? "tile-strong" : "tile"}
                  className="flex aspect-[4/3] h-full flex-col items-center justify-center gap-2 text-center transition group-hover:brightness-110"
                >
                  <span aria-hidden className="flex size-11 items-center justify-center rounded-2xl bg-white/12">
                    <Icon className="size-5" />
                  </span>
                  <span className="font-bold">{t.name}</span>
                  <span className="line-clamp-2 text-xs text-tile-muted">{t.description}</span>
                  <ChevronRight aria-hidden className="size-4 opacity-70 transition group-hover:translate-x-0.5" />
                </Card>
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}
