import { test } from "node:test";
import assert from "node:assert/strict";
import { remoteSync } from "../lib/remote-sync.js";

/** @typedef {Record<string, any>} Item */
/** @typedef {{ n: number }} Writes */

/**
 * A stand-in for remoteStorage.js over one shared Map ("the server"), counting writes.
 * @param {Map<string, Item>} server @param {Writes} writes
 */
function fakeLib(server, writes) {
  class RemoteStorage {
    /** @param {Record<string, any>} [config] */
    constructor(config = {}) {
      this.config = config;
      this.connected = true;
      /** @type {Record<string, (() => void)[]>} */
      this.handlers = {};
      this.access = { claim() {} };
      this.caching = { enable() {} };
      /** @type {number | undefined} sync interval in effect */
      this.interval = undefined;
      /** @type {(number | undefined)[] | undefined} the interval at each startSync */
      this.startedWith = undefined;
    }
    /** @param {string} e @param {() => void} f */
    on(e, f) {
      (this.handlers[e] ??= []).push(f);
    }
    /** @param {string} e @param {any} [arg] */
    emit(e, arg) {
      for (const f of this.handlers[e] ?? []) /** @type {(a?: any) => void} */ (f)(arg);
    }
    startSync() {
      this.starts = (this.starts ?? 0) + 1;
      (this.startedWith ??= []).push(this.interval);
      return Promise.resolve();
    }
    /** @param {number} ms */
    setSyncInterval(ms) {
      this.interval = ms;
    }
    /** @param {string} prefix */
    scope(prefix) {
      return {
        declareType() {},
        /** @param {string} folder */
        async getAll(folder) {
          const at = prefix + folder;
          /** @type {Record<string, Item>} */
          const out = {};
          for (const [k, v] of server) if (k.startsWith(at) && !k.slice(at.length).includes("/")) out[k.slice(at.length)] = { ...v, "@context": "ctx" };
          return out;
        },
        /** @param {string} _type @param {string} path @param {Item} obj */
        async storeObject(_type, path, obj) {
          writes.n++;
          server.set(prefix + path, structuredClone(obj));
        },
        /** @param {string} path */
        async remove(path) {
          writes.n++;
          server.delete(prefix + path);
        },
      };
    }
  }
  return async () => ({ RemoteStorage, Widget: null });
}

/**
 * A value store shaped like persistedJson's.
 * @param {any} v
 */
function valueStore(v) {
  /** @type {Set<(v: any) => void>} */
  const fs = new Set();
  return {
    get: () => v,
    /** @param {any} n */
    set(n) {
      v = n;
      fs.forEach((f) => f(v));
    },
    /** @param {(v: any) => void} f */
    subscribe(f) {
      fs.add(f);
      f(v);
    },
  };
}

/**
 * One device: its cards, a lanes list, a modes map, and its own localStorage.
 * @param {Map<string, Item>} server @param {Writes} writes @param {Item[]} cards @param {string[]} [lanes] @param {Item} [modes]
 */
async function device(server, writes, cards, lanes = [], modes = {}) {
  /** @type {Set<() => void>} */
  const subs = new Set();
  const notify = () => subs.forEach((f) => f());
  const col = {
    items: cards.map((c) => ({ ...c })),
    list() {
      return this.items.map((c) => ({ ...c }));
    },
    /** @param {Item} item */
    put(item) {
      const i = this.items.findIndex((c) => c.id === item.id);
      if (i >= 0) this.items[i] = { ...item };
      else this.items.push({ ...item });
      notify();
    },
    /** @param {string} id */
    remove(id) {
      this.items = this.items.filter((c) => c.id !== id);
      notify();
    },
    /** @param {() => void} f */
    subscribe(f) {
      subs.add(f);
    },
    /** @param {Item} a @param {Item} b */
    sameAs: (a, b) => a.url === b.url,
  };
  /** @type {Map<string, string>} */
  const mem = new Map();
  const storage = {
    getItem: (/** @type {string} */ k) => mem.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => void mem.set(k, v),
    removeItem: (/** @type {string} */ k) => void mem.delete(k),
  };
  const lanesStore = valueStore(lanes);
  const modesStore = valueStore(modes);
  let t = 100;
  const { rs, sync } = await remoteSync({
    module: "carousel",
    ns: "x",
    collections: { cards: col },
    values: { lanes: { store: lanesStore, merge: "union" }, modes: { store: modesStore } },
    load: fakeLib(server, writes),
    storage,
    now: () => ++t,
  });
  rs.emit("sync-done");
  await sync();
  const local = () => col.list().sort((a, b) => a.id.localeCompare(b.id));
  /** @param {string} id */
  const get = (id) => /** @type {Item} */ (col.list().find((c) => c.id === id));
  return { col, lanesStore, modesStore, rs, sync, local, get };
}

/** @param {string} id @param {Item} [more] */
const card = (id, more = {}) => ({ id, url: `https://x.test/${id}`, description: id, addedAt: 1, updatedAt: 1, ...more });
/** @param {Item[]} cs */
const ids = (cs) => cs.map((c) => c.id);

test("two devices converge: merge, edit, delete, no echo", async () => {
  /** @type {Map<string, Item>} */
  const server = new Map();
  const writes = { n: 0 };
  const A = await device(server, writes, [card("a1"), card("dupA", { url: "https://same.test/", updatedAt: 2 })], ["music"], { youtube: "embed" });
  const B = await device(server, writes, [card("b1"), card("dupB", { url: "https://same.test/", updatedAt: 9 })], ["news"]);
  await A.sync();
  assert.deepEqual(ids(A.local()), ["a1", "b1", "dupB"], "first connect merges, keeping the newer of a shared link");
  assert.deepEqual(B.local(), A.local());
  assert.deepEqual([...A.lanesStore.get()].sort(), ["music", "news"]);
  assert.deepEqual([...B.lanesStore.get()].sort(), ["music", "news"], "lane lists union");
  assert.deepEqual(B.modesStore.get(), { youtube: "embed" });
  assert.ok(![...server.values()].some((v) => "@context" in v) && !A.local().some((c) => "@context" in c));

  const quiet = writes.n;
  await A.sync();
  await B.sync();
  assert.equal(writes.n, quiet, "nothing changed, nothing written");

  A.col.put({ ...A.get("a1"), description: "renamed", updatedAt: 50 });
  await A.sync();
  await B.sync();
  assert.equal(B.get("a1").description, "renamed");

  B.col.remove("b1");
  await B.sync();
  await A.sync();
  assert.ok(!ids(A.local()).includes("b1"), "a delete travels");

  // Both edit a1 before syncing: the later write wins, whole card.
  A.col.put({ ...A.get("a1"), comment: "from A", updatedAt: 60 });
  B.col.put({ ...B.get("a1"), description: "from B", updatedAt: 70 });
  await A.sync();
  await B.sync();
  await A.sync();
  assert.equal(A.get("a1").description, "from B");
  assert.equal(A.get("a1").comment, undefined, "last write wins per card");
  assert.deepEqual(A.local(), B.local());
});

test("disconnect forgets the base, so a reconnect merges instead of deleting", async () => {
  /** @type {Map<string, Item>} */
  const server = new Map();
  const A = await device(server, { n: 0 }, [card("a1")]);
  A.rs.emit("disconnected");
  server.clear();
  A.rs.emit("sync-done");
  await A.sync();
  assert.deepEqual(ids(A.local()), ["a1"], "an empty storage after reconnect doesn't delete local cards");
  assert.ok(server.has("/carousel/cards/a1"));
});

test("checks every 10 minutes by default; syncEvery changes it", async () => {
  const lib = fakeLib(new Map(), { n: 0 });
  const opts = { module: "m", ns: "n", load: lib, storage: { getItem: () => null, setItem() {}, removeItem() {} } };
  const { rs } = await remoteSync(opts);
  assert.deepEqual([rs.config.syncInterval, rs.config.backgroundSyncInterval], [600_000, 600_000]);
  const { rs: quick } = await remoteSync({ ...opts, syncEvery: 30_000 });
  assert.deepEqual([quick.config.syncInterval, quick.config.backgroundSyncInterval], [30_000, 30_000]);
});

test("coming back in front or online pulls now, unless hidden or disconnected", async () => {
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const win = new EventTarget();
  const saved = { document: globalThis.document, addEventListener: globalThis.addEventListener };
  Object.assign(globalThis, { document: doc, addEventListener: win.addEventListener.bind(win) });
  try {
    const { rs } = await remoteSync({ module: "m", ns: "n", load: fakeLib(new Map(), { n: 0 }), storage: { getItem: () => null, setItem() {}, removeItem() {} } });
    doc.dispatchEvent(new Event("visibilitychange"));
    win.dispatchEvent(new Event("online"));
    assert.equal(rs.starts, 2);
    doc.visibilityState = "hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
    doc.visibilityState = "visible";
    rs.connected = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    assert.equal(rs.starts, 2);
  } finally {
    Object.assign(globalThis, saved);
  }
});

test("a sync that ends on a failed request tries again soon, backing off; a complete one resets", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { rs } = await remoteSync({ module: "m", ns: "n", load: fakeLib(new Map(), { n: 0 }), storage: { getItem: () => null, setItem() {}, removeItem() {} } });
  const starts = () => rs.starts ?? 0;
  rs.emit("sync-done", { completed: false });
  t.mock.timers.tick(4_999);
  assert.equal(starts(), 0);
  t.mock.timers.tick(1);
  assert.equal(starts(), 1, "retried after 5s");
  rs.emit("sync-done", { completed: false });
  t.mock.timers.tick(9_999);
  assert.equal(starts(), 1);
  t.mock.timers.tick(1);
  assert.equal(starts(), 2, "then after 10s");
  rs.emit("sync-done", { completed: true });
  rs.emit("sync-done", { completed: false });
  t.mock.timers.tick(5_000);
  assert.equal(starts(), 3, "a complete sync resets the wait");
  rs.emit("sync-done", { completed: true });
  t.mock.timers.tick(600_000);
  assert.equal(starts(), 3, "no retry after a complete sync");
});

test("pull() fetches now: anything cached over 2s counts as stale for that sync only", async () => {
  // remoteStorage.js refetches only what's older than syncInterval (needsRefresh),
  // so with a 10-minute interval a plain startSync() just pushes.
  const { rs, pull } = await remoteSync({ module: "m", ns: "n", load: fakeLib(new Map(), { n: 0 }), storage: { getItem: () => null, setItem() {}, removeItem() {} } });
  await pull();
  assert.deepEqual(rs.startedWith, [2000]);
  assert.equal(rs.interval, 600_000, "back to the usual interval after");
  rs.connected = false;
  await pull();
  assert.equal(rs.starts, 1, "not connected: nothing");
});

test("an idle device never overwrites the one that's editing, whatever the clocks say", async () => {
  /** @type {Map<string, Item>} */
  const server = new Map();
  const writes = { n: 0 };
  // A's edits carry earlier stamps than the copy both agreed on (A's clock went back, say).
  const A = await device(server, writes, [card("u1", { updatedAt: 1000 })]);
  const B = await device(server, writes, []);
  await A.sync();
  await B.sync();
  assert.equal(B.get("u1").updatedAt, 1000);
  for (let i = 0; i < 5; i++) {
    A.col.put({ ...A.get("u1"), description: `edit ${i}`, updatedAt: 50 + i });
    await A.sync();
    const before = writes.n;
    await B.sync();
    await B.sync();
    assert.equal(writes.n, before, "the idle device writes nothing");
    assert.equal(B.get("u1").description, `edit ${i}`, "and takes the edit");
    assert.equal(server.get("/carousel/cards/u1")?.description, `edit ${i}`);
  }
  // Both idle: no ping-pong.
  const quiet = writes.n;
  for (let i = 0; i < 3; i++) {
    await A.sync();
    await B.sync();
  }
  assert.equal(writes.n, quiet);
});
