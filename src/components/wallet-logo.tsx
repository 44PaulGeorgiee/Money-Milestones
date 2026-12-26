import { Banknote, CreditCard, Landmark, LineChart, Smartphone, Wallet, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { cx } from "@/components/ui";
import { walletLogoSlug, walletLogoSrc } from "@/lib/wallet-logos";

const TYPE_ICON: Record<string, LucideIcon> = {
  Cash: Banknote,
  Bank: Landmark,
  "E-Wallet": Smartphone,
  "Credit Card": CreditCard,
  Investment: LineChart,
};

const SIZE = { sm: "size-5 rounded-md", md: "size-10 rounded-xl" } as const;

/**
 * A wallet's brand logo (GCash, BPI, DragonFi…), matched from its institution or name.
 * Falls back to an icon for the account type. Decorative: the wallet name is always shown next to it.
 */
export function WalletLogo({
  institution,
  name,
  type,
  size = "md",
  className,
}: {
  institution?: string | null;
  name?: string | null;
  type?: string | null;
  size?: keyof typeof SIZE;
  className?: string;
}) {
  const slug = walletLogoSlug(institution, name);
  if (slug) {
    const px = size === "sm" ? 20 : 40;
    return (
      <Image
        src={walletLogoSrc(slug)}
        alt=""
        width={px}
        height={px}
        className={cx(SIZE[size], "shrink-0 bg-white object-contain ring-1 ring-black/10", className)}
      />
    );
  }
  const Icon = TYPE_ICON[type ?? ""] ?? Wallet;
  return (
    <span aria-hidden className={cx(SIZE[size], "inline-flex shrink-0 items-center justify-center bg-brand-soft text-brand", className)}>
      <Icon className={size === "sm" ? "size-3" : "size-5"} />
    </span>
  );
}
