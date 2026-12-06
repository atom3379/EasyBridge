import assert from "node:assert/strict";
import { test } from "node:test";
import { fromMinor, minorUnitsFor, toMinor } from "../src/money.ts";

test("THB uses two minor units", () => {
  assert.equal(minorUnitsFor("THB"), 2);
  assert.equal(minorUnitsFor("thb"), 2);
  assert.equal(toMinor(1000, "THB"), 100000);
  assert.equal(toMinor(20.55, "THB"), 2055);
  assert.equal(fromMinor(2050, "THB"), 20.5);
});

test("zero-decimal currencies keep whole units", () => {
  assert.equal(minorUnitsFor("JPY"), 0);
  assert.equal(toMinor(100, "JPY"), 100);
  assert.equal(fromMinor(100, "JPY"), 100);
});

test("unknown currencies fall back to two minor units", () => {
  assert.equal(minorUnitsFor("XYZ"), 2);
  assert.equal(toMinor(1.5, "XYZ"), 150);
});
