import assert from "node:assert/strict";
import { test } from "node:test";
import { formatAmountInput, groupDigits } from "./amount-input.ts";
import { evaluateExpression } from "./calc.ts";

test("groups thousands, millions and keeps decimals as typed", () => {
  assert.equal(groupDigits("10043"), "10,043");
  assert.equal(groupDigits("1234567"), "1,234,567");
  assert.equal(groupDigits("999"), "999");
  assert.equal(groupDigits("1234.5"), "1,234.5");
  assert.equal(groupDigits("1234."), "1,234.");
  assert.equal(groupDigits("0.12345"), "0.12345");
  assert.equal(groupDigits("64.2674"), "64.2674");
  assert.equal(groupDigits("1,0043"), "10,043", "regroups after a deletion");
  assert.equal(groupDigits(""), "");
});

test("works inside calculator expressions, leaves phrases alone", () => {
  assert.equal(groupDigits("20000+1500"), "20,000+1,500");
  assert.equal(groupDigits("598*3300"), "598*3,300");
  assert.equal(groupDigits("20k"), "20k");
  assert.equal(groupDigits("₱ 25000"), "₱ 25,000");
  assert.equal(groupDigits("grab 1500 gcash"), "grab 1500 gcash");
  assert.equal(groupDigits("rent 2026"), "rent 2026");
});

test("formatted text still evaluates to the same number", () => {
  for (const t of ["10043", "1234567.89", "20000+1500", "598*3300"]) {
    assert.equal(evaluateExpression(groupDigits(t)), evaluateExpression(t));
  }
});

test("caret stays after the character just typed", () => {
  // typed "3" at the end of "1004" → "10,043", caret at end
  assert.deepEqual(formatAmountInput("10043", 5), { value: "10,043", caret: 6 });
  // typed "5" after "1," in "1,000" → "1,5|000" becomes "15|,000"
  assert.deepEqual(formatAmountInput("1,5000", 3), { value: "15,000", caret: 2 });
  // deleting the comma's neighbour: "1,00" caret 1 → "100", caret 1
  assert.deepEqual(formatAmountInput("1,00", 1), { value: "100", caret: 1 });
});
