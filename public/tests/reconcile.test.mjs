import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcile, canon } from "../lib/reconcile.js";

const card = (/** @type {string} */ id, /** @type {Record<string, any>} */ more = {}) => ({ id, url: `https://x.test/${id}`, title: id, updatedAt: 1, ...more });
const stamp = (/** @type {any} */ c) => c.updatedAt ?? 0;
const byLink = (/** @type {any} */ a, /** @type {any} */ b) => a.url === b.url;

test("canon: key order doesn't count", () => {
  assert.equal(canon({ b: 1, a: [{ d: 1, c: 2 }] }), canon({ a: [{ c: 2, d: 1 }], b: 1 }));
});

test("nothing to do when both sides match the base", () => {
  const a = card("a");
  const p = reconcile({ a }, { a: { ...a } }, { a: { ...a } }, { stamp });
  assert.deepEqual([p.push, p.pull, p.removeLocal, p.removeRemote], [{}, {}, [], []]);
  assert.deepEqual(p.base, { a });
});

test("new on one side goes to the other", () => {
  const p = reconcile({}, { a: card("a") }, { b: card("b") }, { stamp });
  assert.deepEqual(Object.keys(p.push), ["a"]);
  assert.deepEqual(Object.keys(p.pull), ["b"]);
  assert.deepEqual(Object.keys(p.base).sort(), ["a", "b"]);
});

test("deleted on one side is deleted on the other", () => {
  const a = card("a");
  const b = card("b");
  const p = reconcile({ a, b }, { a }, { b }, { stamp });
  assert.deepEqual(p.removeRemote, ["b"]);
  assert.deepEqual(p.removeLocal, ["a"]);
  assert.deepEqual(p.base, {});
});

test("changed on one side only: that side wins", () => {
  const a = card("a");
  const p = reconcile({ a }, { a: { ...a, title: "mine" } }, { a }, { stamp });
  assert.equal(p.push.a.title, "mine");
  const q = reconcile({ a }, { a }, { a: { ...a, title: "theirs" } }, { stamp });
  assert.equal(q.pull.a.title, "theirs");
});

test("changed on both: the later write wins, whole card", () => {
  const a = card("a");
  const mine = { ...a, title: "mine", updatedAt: 5 };
  const theirs = { ...a, comment: "theirs", updatedAt: 9 };
  const p = reconcile({ a }, { a: mine }, { a: theirs }, { stamp });
  assert.deepEqual(p.pull, { a: theirs });
  assert.deepEqual(p.push, {});
  const q = reconcile({ a }, { a: { ...mine, updatedAt: 10 } }, { a: theirs }, { stamp });
  assert.equal(q.push.a.title, "mine");
});

test("an edit beats a delete", () => {
  const a = card("a");
  const p = reconcile({ a }, {}, { a: { ...a, title: "edited" } }, { stamp });
  assert.equal(p.pull.a.title, "edited");
  const q = reconcile({ a }, { a: { ...a, title: "edited" } }, {}, { stamp });
  assert.equal(q.push.a.title, "edited");
});

test("with edited, a change that isn't an edit doesn't beat a delete", () => {
  const a = card("a");
  const edited = (/** @type {any} */ i, /** @type {any} */ b) => stamp(i) > stamp(b);
  const touched = { ...a, seenDay: "2026-12-04" }; // changed, same stamp
  const p = reconcile({ a }, {}, { a: touched }, { stamp, edited });
  assert.deepEqual([p.pull, p.removeRemote], [{}, ["a"]]);
  const q = reconcile({ a }, { a: touched }, {}, { stamp, edited });
  assert.deepEqual([q.push, q.removeLocal], [{}, ["a"]]);
  const r = reconcile({ a }, {}, { a: { ...touched, updatedAt: 2 } }, { stamp, edited });
  assert.equal(r.pull.a.seenDay, "2026-12-04");
});

test("first connect: the same link under two ids keeps the newer, once", () => {
  const mine = card("m", { url: "https://same.test/", updatedAt: 3 });
  const theirs = card("t", { url: "https://same.test/", updatedAt: 7 });
  const p = reconcile({}, { m: mine, x: card("x") }, { t: theirs, y: card("y") }, { stamp, sameAs: byLink });
  assert.deepEqual(Object.keys(p.push), ["x"]);
  assert.deepEqual(Object.keys(p.pull).sort(), ["t", "y"]);
  assert.deepEqual(p.removeLocal, ["m"]);
  assert.deepEqual(Object.keys(p.base).sort(), ["t", "x", "y"]);
  const q = reconcile({}, { m: { ...mine, updatedAt: 9 } }, { t: theirs }, { stamp, sameAs: byLink });
  assert.deepEqual([Object.keys(q.push), Object.keys(q.pull), q.removeRemote], [["m"], [], ["t"]]);
});

test("merge combines both sides' changes (lists as a union)", () => {
  const union = (/** @type {any} */ l, /** @type {any} */ r) => ({ ...r, value: [...new Set([...l.value, ...r.value])] });
  const b = { id: "lanes", value: ["a"] };
  const p = reconcile({ lanes: b }, { lanes: { id: "lanes", value: ["a", "mine"] } }, { lanes: { id: "lanes", value: ["a", "theirs"] } }, { merge: union });
  assert.deepEqual(p.base.lanes.value, ["a", "mine", "theirs"]);
  assert.deepEqual(p.push.lanes.value, ["a", "mine", "theirs"]);
  assert.deepEqual(p.pull.lanes.value, ["a", "mine", "theirs"]);
});

test("applying a plan, then reconciling again, does nothing", () => {
  const base = { a: card("a"), b: card("b") };
  const local = { a: { ...base.a, title: "x", updatedAt: 4 }, c: card("c") };
  const remote = { b: base.b, d: card("d") };
  const p = reconcile(base, local, remote, { stamp });
  /** @type {Record<string, any>} */
  const l2 = { ...local, ...p.pull };
  for (const id of p.removeLocal) delete l2[id];
  /** @type {Record<string, any>} */
  const r2 = { ...remote, ...p.push };
  for (const id of p.removeRemote) delete r2[id];
  assert.equal(canon(l2), canon(r2));
  const again = reconcile(p.base, l2, r2, { stamp });
  assert.deepEqual([again.push, again.pull, again.removeLocal, again.removeRemote], [{}, {}, [], []]);
});
