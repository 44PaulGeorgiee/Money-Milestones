import assert from "node:assert/strict";
import { test } from "node:test";
import { lastSignInAt, signedInRecently } from "./reauth-rules.ts";

const now = 1_800_000_000;

test("reads the latest sign-in from the amr claim", () => {
  assert.equal(lastSignInAt([{ method: "password", timestamp: now - 900 }, { method: "otp", timestamp: now - 60 }]), now - 60);
  assert.equal(lastSignInAt([]), null);
  assert.equal(lastSignInAt(undefined), null);
  assert.equal(lastSignInAt("password"), null);
  assert.equal(lastSignInAt([{ method: "otp" }]), null);
});

test("recent sign-in: within 10 minutes only", () => {
  assert.equal(signedInRecently([{ method: "magiclink", timestamp: now - 120 }], now), true);
  assert.equal(signedInRecently([{ method: "magiclink", timestamp: now - 601 }], now), false);
  assert.equal(signedInRecently([{ method: "password", timestamp: now + 3600 }], now), false, "future timestamps don't count");
  assert.equal(signedInRecently(null, now), false);
});
