import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { IncomeSplitter } from "@/components/tools/income-splitter";
import { PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Income Splitter" };

export default function IncomeSplitterPage() {
  return (
    <>
      <Link href="/tools" className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-text">
        <ArrowLeft aria-hidden className="size-4" /> Tools
      </Link>
      <PageHeader
        title="Income Splitter"
        description="Enter an income, choose what percent goes to needs, wants and savings, and see the peso amount for each."
      />
      <IncomeSplitter />
    </>
  );
}
