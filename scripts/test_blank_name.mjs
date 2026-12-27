import test from "node:test";
import assert from "node:assert/strict";
import { isBlankName } from "../src/lib/manualEnquiry.mjs";

test("names with no visible character are blank", () => {
  for (const value of ["", " ", "   ", "\t", "\u00a0", "\u3000", "\u200b", " \u200d\ufeff\u2060 ", undefined, null]) assert.equal(isBlankName(value), true, JSON.stringify(value));
});

test("names with any visible character are not blank", () => {
  for (const value of ["Synthetic Reviewer", "A", "Zoë Tremblay", "Jean-Luc O'Brien", "  Padded Reviewer  ", "王小明", "Test Person 2", "\u200bA"]) assert.equal(isBlankName(value), false, JSON.stringify(value));
});
