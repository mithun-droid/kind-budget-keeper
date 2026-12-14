import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidBudget, remainingBudget, ringStatus } from "./family";

test("zero is a valid budget", () => {
  assert.equal(isValidBudget(0), true);
});

test("the maximum budget of ₹1,000,000 is valid", () => {
  assert.equal(isValidBudget(1_000_000), true);
});

test("budgets above ₹1,000,000 are invalid", () => {
  assert.equal(isValidBudget(1_000_001), false);
});

test("negative budgets are invalid", () => {
  assert.equal(isValidBudget(-1), false);
});

test("remaining budget goes negative when spending exceeds the budget", () => {
  assert.equal(remainingBudget(1000, 1200), -200);
});

test("spending with a zero budget shows a negative remaining balance", () => {
  assert.equal(remainingBudget(0, 250), -250);
});

test("spending with a zero budget shows an alert", () => {
  assert.deepEqual(ringStatus(1, 0), { label: "Alert", tone: "danger" });
});