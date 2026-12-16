import { test } from "node:test";
import assert from "node:assert/strict";
import { CARET, SYMBOLS, BUILTIN, categories, customLines, migrateShortcuts, expand } from "../lib/snippets.js";

test("categories: Symbols only by default; built-ins opt in; Custom last", () => {
  assert.deepEqual(categories(false, "").map((c) => c.name), ["Symbols"]);
  assert.deepEqual(categories(false, "a\nb").map((c) => c.name), ["Symbols", "Custom"]);
  const on = categories(true, "x").map((c) => c.name);
  assert.deepEqual(on, ["Symbols", ...BUILTIN.map((c) => c.name), "Custom"]);
  assert.ok(on.includes("Tests") && on.includes("Errors"));
});

test("Symbols keep today's defaults", () => {
  assert.deepEqual(SYMBOLS.snippets.map((s) => s.text), ["err != nil", "!=", "==", "&&", "||", "<-", '""', "`"]);
});

test("every built-in has a label and at most one caret", () => {
  for (const c of BUILTIN) {
    for (const s of c.snippets) {
      assert.ok(s.label, c.name);
      assert.ok(s.text.split(CARET).length <= 2, s.label);
    }
  }
});

test("customLines: one per line, trimmed, blanks dropped", () => {
  assert.deepEqual(customLines("  a, b \n\n\tc\n"), ["a, b", "c"]);
  assert.deepEqual(customLines(""), []);
});

test("migrateShortcuts: comma-separated to one per line", () => {
  assert.equal(migrateShortcuts("err != nil, x := 1 ,,"), "err != nil\nx := 1");
  assert.equal(migrateShortcuts(""), "");
});

test("expand: plain text, caret at end", () => {
  assert.deepEqual(expand("!=", "\t"), { insert: "!=", caret: 2 });
});

test("expand: indents lines after the first, caret at the marker", () => {
  const r = expand(`if err != nil {\n\treturn ${CARET}err\n}`, "\t");
  assert.equal(r.insert, "if err != nil {\n\t\treturn err\n\t}");
  assert.equal(r.insert.slice(r.caret), "err\n\t}");
});

test("expand: blank lines stay blank", () => {
  const r = expand("type a struct{}\n\nfunc f() {}", "\t");
  assert.equal(r.insert, "type a struct{}\n\n\tfunc f() {}");
});
