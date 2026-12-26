import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { ACCOUNT_TEMPLATES } from "./constants.ts";
import { walletLogoSlug } from "./wallet-logos.ts";

test("matches institutions and free-typed wallet names", () => {
  assert.equal(walletLogoSlug("GCash"), "gcash");
  assert.equal(walletLogoSlug(null, "My GCash"), "gcash");
  assert.equal(walletLogoSlug(null, "Maya Savings"), "maya");
  assert.equal(walletLogoSlug("BPI Trade"), "bpitrade");
  assert.equal(walletLogoSlug("BPI", "BPI Trade account"), "bpi", "institution wins over name");
  assert.equal(walletLogoSlug(null, "bpi trade"), "bpitrade");
  assert.equal(walletLogoSlug(null, "GoTrade USD"), "gotrade");
  assert.equal(walletLogoSlug(null, "GoTyme"), "gotyme");
  assert.equal(walletLogoSlug(null, "Security Bank Credit Card"), "securitybank");
  assert.equal(walletLogoSlug(null, "China Bank"), "chinabank");
  assert.equal(walletLogoSlug("Other", "PNB payroll"), "pnb");
});

test("no logo for generic or unknown wallets", () => {
  assert.equal(walletLogoSlug("Cash", "Cash on Hand"), null);
  assert.equal(walletLogoSlug(null, "Emergency Fund"), null);
  assert.equal(walletLogoSlug(null, "Wiser savings"), null);
  assert.equal(walletLogoSlug(null, null), null);
  assert.equal(walletLogoSlug("", ""), null);
});

test("every matched template has a logo file", () => {
  for (const t of ACCOUNT_TEMPLATES) {
    const slug = walletLogoSlug(t.institution, t.label);
    if (slug) assert.ok(existsSync(`public/wallet-logos/${slug}.png`), `${t.label} → ${slug}.png missing`);
  }
});
