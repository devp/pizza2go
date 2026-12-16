import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenize, tokenLines } from "../lib/highlight.js";

/** Tokens other than plain, as [type, text] pairs. */
const marked = (/** @type {string} */ src) => tokenize(src).filter((t) => t.type !== "plain").map((t) => [t.type, t.text]);

test("tokens join back to the source", () => {
  const src = 'package x\n\nfunc f(s string) int { /* a\nb */ return len(s) + 0x1F // é\n}\nvar r = `raw\n"x"`\n';
  assert.equal(tokenize(src).map((t) => t.text).join(""), src);
});

test("keywords, predeclared types and functions", () => {
  assert.deepEqual(marked("func f(xs []int) error { return nil }"), [
    ["keyword", "func"],
    ["type", "int"],
    ["type", "error"],
    ["keyword", "return"],
    ["builtin", "nil"],
  ]);
  assert.deepEqual(marked("for range funcs { iota2 := true }"), [
    ["keyword", "for"],
    ["keyword", "range"],
    ["builtin", "true"],
  ]);
});

test("a selector isn't a builtin", () => {
  assert.deepEqual(marked("s.len + len(s) + t.\n\tint"), [["builtin", "len"]]);
});

test("strings, runes and raw strings", () => {
  assert.deepEqual(marked(`a := "x\\"y" + 'a' + '\\n'`), [
    ["string", `"x\\"y"`],
    ["string", "'a'"],
    ["string", "'\\n'"],
  ]);
  assert.deepEqual(marked("s := `one\ntwo // not a comment`"), [["string", "`one\ntwo // not a comment`"]]);
});

test("unterminated strings stop at the line end; raw ones run to the end", () => {
  assert.deepEqual(marked('s := "open\nfunc'), [
    ["string", '"open'],
    ["keyword", "func"],
  ]);
  assert.deepEqual(marked("s := `open\nfunc"), [["string", "`open\nfunc"]]);
});

test("comments", () => {
  assert.deepEqual(marked('x // "not a string"\ny'), [["comment", '// "not a string"']]);
  assert.deepEqual(marked("a /* b\n c */ d"), [["comment", "/* b\n c */"]]);
  assert.deepEqual(marked("a /* open"), [["comment", "/* open"]]);
  assert.deepEqual(marked("a / b"), []);
});

test("numbers", () => {
  const nums = (/** @type {string} */ src) => marked(src).filter(([t]) => t === "number").map(([, s]) => s);
  assert.deepEqual(nums("1 + 1_000 + 0x1F + 0b101 + 0o17 + 3.14 + .5 + 1e9 + 2.5e-3 + 3i + 0x1p-2"), [
    "1", "1_000", "0x1F", "0b101", "0o17", "3.14", ".5", "1e9", "2.5e-3", "3i", "0x1p-2",
  ]);
  assert.deepEqual(nums("x1 + a.b"), []);
});

test("tokenLines splits multi-line tokens", () => {
  const lines = tokenLines("a := `x\n\ny`\n");
  assert.equal(lines.length, 4);
  assert.deepEqual(lines[0].at(-1), { type: "string", text: "`x" });
  assert.deepEqual(lines[1], []);
  assert.deepEqual(lines[2], [{ type: "string", text: "y`" }]);
  assert.deepEqual(lines[3], []);
});
