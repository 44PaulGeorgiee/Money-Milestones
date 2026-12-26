/**
 * Brand logos for wallets. Files live in `public/wallet-logos/<slug>.png` (96×96).
 * Sources: each brand's own site icon, or Wikimedia Commons (PNB, Maya, Chinabank, UnionBank emblems).
 * Logos are the brands' trademarks, shown only to label the user's own accounts.
 */

/** Order matters: more specific names first ("BPI Trade" before "BPI", "GoTrade" before "GoTyme"). */
const RULES: [slug: string, pattern: RegExp][] = [
  ["bpitrade", /\bbpi\s*trade\b/],
  ["gotrade", /\bgo\s*trade\b/],
  ["gotyme", /\bgo\s*tyme\b/],
  ["gcash", /\bg\s*cash\b|\bgsave\b|\bgcredit\b/],
  ["maya", /\bmaya\b|\bpaymaya\b/],
  ["shopeepay", /\bshopee\s*pay\b|\bshopee\b|\bspay\b/],
  ["grabpay", /\bgrab\s*pay\b|\bgrab\b/],
  ["coinsph", /\bcoins(\.ph)?\b/],
  ["wise", /\bwise\b|\btransferwise\b/],
  ["dragonfi", /\bdragon\s*fi\b/],
  ["securitybank", /\bsecurity\s*bank\b|\bsecbank\b/],
  ["metrobank", /\bmetro\s*bank\b/],
  ["landbank", /\bland\s*bank\b|\blbp\b/],
  ["unionbank", /\bunion\s*bank\b|\bubp\b/],
  ["chinabank", /\bchina\s*bank\b|\bchina\s*banking\b/],
  ["seabank", /\bsea\s*bank\b/],
  ["tonik", /\btonik\b/],
  ["cimb", /\bcimb\b/],
  ["rcbc", /\brcbc\b|\bdiskartech\b/],
  ["pnb", /\bpnb\b|\bphilippine national bank\b/],
  ["bdo", /\bbdo\b|\bbanco de oro\b/],
  ["bpi", /\bbpi\b|\bbank of the philippine islands\b/],
];

/** Logo slug for a wallet, from its institution first, then its name. Null when no logo matches. */
export function walletLogoSlug(institution: string | null | undefined, name?: string | null): string | null {
  for (const text of [institution, name]) {
    const t = (text ?? "").toLowerCase();
    if (!t.trim()) continue;
    for (const [slug, re] of RULES) if (re.test(t)) return slug;
  }
  return null;
}

export const walletLogoSrc = (slug: string) => `/wallet-logos/${slug}.png`;
