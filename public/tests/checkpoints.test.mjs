import { test } from "node:test";
import assert from "node:assert/strict";
import { makeCheckpoint, fromListing, srcOf, keyOf, folderOf } from "../lib/checkpoints.js";
import { hashOf } from "../lib/units.js";

const src = { go: "package stack\n", test: "package stack\n\nimport \"testing\"\n" };

test("makeCheckpoint: both files, hash and the status they had", () => {
  const hash = hashOf(src);
  const cp = makeCheckpoint("stack", src, { run: { hash, ok: true, at: 1 } }, 1000);
  assert.deepEqual(cp, {
    name: "stack",
    at: 1000,
    hash,
    status: "pass",
    files: { "stack.go": src.go, "stack_test.go": src.test },
  });
  assert.equal(makeCheckpoint("stack", src, undefined, 1000).status, "new");
  assert.deepEqual(srcOf(cp), src);
});

test("makeCheckpoint: always after the newest, even with a clock behind", () => {
  const older = makeCheckpoint("stack", src, undefined, 5000);
  assert.equal(makeCheckpoint("stack", src, undefined, 4000, [older]).at, 5001);
  assert.equal(makeCheckpoint("stack", src, undefined, 9000, [older]).at, 9000);
});

test("keys sort by time; one folder per package", () => {
  assert.ok(keyOf(999) < keyOf(1000));
  assert.equal(folderOf("stack"), "checkpoints/stack/");
});

test("fromListing: newest first, bookkeeping dropped, junk skipped", () => {
  const a = makeCheckpoint("stack", src, undefined, 1);
  const b = makeCheckpoint("stack", src, undefined, 2);
  const list = fromListing({ [keyOf(1)]: { ...a, "@context": "x" }, [keyOf(2)]: b, junk: true, bad: { at: "x" } });
  assert.deepEqual(list, [b, a]);
  assert.deepEqual(fromListing(undefined), []);
  assert.equal(srcOf({ ...a, files: { "stack.go": "" } }), null);
});
