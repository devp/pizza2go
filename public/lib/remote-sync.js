// Sync an app's stores through the user's remoteStorage (e.g. 5apps), via
// remoteStorage.js and its connect widget. Each sync is reconcile(): this
// device's items, storage's (read from remoteStorage.js's own cache) and the
// snapshot both last agreed on go in; what to send each way comes out.
//
// Storage layout, under /<module>/:
//   <collection>/<id>  one object per item (a card, say)
//   config/<name>      { value, updatedAt } for each plain value

import { reconcile } from "./reconcile.js";

/**
 * A list of items with their own ids, e.g. a recordStore's items.
 * @typedef {Object} Collection
 * @property {() => Record<string, any>[]} list
 * @property {(item: Record<string, any>) => void} put insert or replace, keeping item.id
 * @property {(id: string) => void} remove
 * @property {(fn: () => void) => (() => void) | void} subscribe called after any local change
 * @property {(item: Record<string, any>) => number} [stamp] when it last changed; default updatedAt, else addedAt
 * @property {(a: Record<string, any>, b: Record<string, any>) => boolean} [sameAs] one thing under two ids
 * @property {(item: Record<string, any>, base: Record<string, any>) => boolean} [edited] see reconcile's
 */

/**
 * One persisted value (persistedJson from lib/store.js fits).
 * @typedef {Object} Value
 * @property {{ get(): any, set(v: any): void, subscribe(fn: (v: any) => void): (() => void) | void }} store
 * @property {"newest"|"union"} [merge] both sides changed it: take the newer, or (lists) both
 */

/**
 * @typedef {Object} Options
 * @property {string} module remoteStorage category; also the folder in storage. Use the app's app-ns.
 * @property {string} ns localStorage prefix for this device's sync bookkeeping
 * @property {string} [widgetIn] id of the element the connect widget goes in
 * @property {Record<string, Collection>} [collections]
 * @property {Record<string, Value>} [values]
 * @property {() => Promise<{ RemoteStorage: any, Widget: any }>} [load] the libraries; tests pass fakes
 * @property {Pick<Storage, "getItem"|"setItem"|"removeItem">} [storage]
 * @property {() => number} [now]
 * @property {number} [syncEvery] ms between checks for other devices' changes, in front or in the background
 *   (2s–1h). A change here, a launch, coming back in front and coming back online sync straight away regardless.
 */

const DEBOUNCE = 1000;
const SYNC_EVERY = 10 * 60_000; // remoteStorage.js's own default is 10s in front, 60s behind
const RETRY = 5000; // first retry after a sync ends on a failed request; doubles up to syncEvery

/** localStorage, guarded: private mode and blocked site data throw. */
function guardedStorage() {
  const s = () => globalThis.localStorage;
  return {
    getItem: (/** @type {string} */ k) => { try { return s().getItem(k); } catch { return null; } },
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { try { s().setItem(k, v); } catch { /* best effort */ } },
    removeItem: (/** @type {string} */ k) => { try { s().removeItem(k); } catch { /* best effort */ } },
  };
}

/** @param {string} id the widget's container */
function inlineWidget(id) {
  const el = globalThis.document?.getElementById(id);
  if (!el || document.getElementById("rs-inline-style")) return;
  el.classList.add("rs-inline");
  const style = document.createElement("style");
  style.id = "rs-inline-style";
  style.textContent = `.rs-inline .rs-widget { position: static !important; max-width: 100% !important; }
.rs-inline .remotestorage-widget-modal-backdrop { display: none !important; }`;
  document.head.append(style);
}

/**
 * Has this device connected before? Then load the libraries at launch;
 * otherwise wait until the user opens the place the widget lives.
 * @param {string} ns
 * @param {Pick<Storage, "getItem">} [storage]
 */
export function wasConnected(ns, storage = guardedStorage()) {
  return storage.getItem(ns + ":rs-on") === "1" || /[#&]access_token=/.test(globalThis.location?.hash ?? "");
}

/** @param {Options} o */
export async function remoteSync({
  module,
  ns,
  widgetIn,
  collections = {},
  values = {},
  load = async () => ({ ...(await import("../vendor/remotestorage.js")), ...(await import("../vendor/rs-widget.js")) }),
  storage = guardedStorage(),
  now = Date.now,
  syncEvery = SYNC_EVERY,
}) {
  const { RemoteStorage, Widget } = await load();
  const rs = new RemoteStorage({
    cache: true,
    changeEvents: { local: false, window: false, remote: false, conflict: false },
    syncInterval: syncEvery,
    backgroundSyncInterval: syncEvery,
  });
  rs.access.claim(module, "rw");
  rs.caching.enable(`/${module}/`);
  const client = rs.scope(`/${module}/`);
  client.declareType("item", { type: "object" });
  if (widgetIn && Widget) {
    // Inline in its spot (e.g. Options), never full-screen: on narrow screens the
    // widget otherwise goes fixed over the page with a backdrop that, until you
    // connect, nothing dismisses.
    new Widget(rs, { modalBackdrop: false }).attach(widgetIn);
    inlineWidget(widgetIn);
  }

  /** @param {string} k @param {any} fallback */
  const readJson = (k, fallback) => {
    try {
      return JSON.parse(storage.getItem(`${ns}:${k}`) ?? "null") ?? fallback;
    } catch {
      return fallback;
    }
  };
  /** @param {string} k @param {any} v */
  const writeJson = (k, v) => storage.setItem(`${ns}:${k}`, JSON.stringify(v));

  // Values carry a stamp so "newest" can pick; it moves when the user changes one here.
  /** @type {Record<string, number>} */
  const stamps = readJson("rs-stamps", {});
  let applying = false;
  /** A sync's finished since load, so storage's side (the cache) is real, not just empty. */
  let synced = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {Promise<void>} */
  let running = Promise.resolve();

  const changedHere = () => {
    if (!applying) schedule(DEBOUNCE);
  };
  for (const c of Object.values(collections)) c.subscribe(changedHere);
  for (const [name, v] of Object.entries(values)) {
    let first = true;
    v.store.subscribe(() => {
      // persistedValue calls back at once with the current value; that's no change.
      if (first) return void (first = false);
      if (applying) return;
      stamps[name] = now();
      writeJson("rs-stamps", stamps);
      schedule(DEBOUNCE);
    });
  }

  /** @param {number} ms */
  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => void sync(), ms);
  }

  /** Read a folder from remoteStorage.js's cache, as id → item, minus its bookkeeping. @param {string} folder */
  async function remoteItems(folder) {
    const all = (await client.getAll(folder, false)) ?? {};
    /** @type {Record<string, any>} */
    const out = {};
    for (const [id, v] of Object.entries(all)) {
      if (!v || typeof v !== "object") continue;
      const { "@context": _, ...item } = /** @type {Record<string, any>} */ (v);
      out[decodeURIComponent(id)] = item;
    }
    return out;
  }

  /**
   * One folder: reconcile, apply here, send there, keep the new base.
   * @param {string} folder
   * @param {Record<string, any>} local
   * @param {Parameters<typeof reconcile>[3]} opts
   * @param {(id: string, item: Record<string, any>) => void} put
   * @param {(id: string) => void} remove
   */
  async function syncFolder(folder, local, opts, put, remove) {
    const remote = await remoteItems(folder);
    const plan = reconcile(readJson(`rs-base:${folder}`, {}), local, remote, opts);
    applying = true;
    try {
      for (const [id, item] of Object.entries(plan.pull)) put(id, item);
      for (const id of plan.removeLocal) remove(id);
    } finally {
      applying = false;
    }
    for (const [id, item] of Object.entries(plan.push)) await client.storeObject("item", folder + encodeURIComponent(id), { ...item });
    for (const id of plan.removeRemote) await client.remove(folder + encodeURIComponent(id));
    writeJson(`rs-base:${folder}`, plan.base);
    return plan;
  }

  async function once() {
    if (!rs.connected || !synced) return;
    let sent = 0;
    for (const [name, c] of Object.entries(collections)) {
      const stamp = c.stamp ?? ((/** @type {any} */ i) => i.updatedAt ?? i.addedAt ?? 0);
      const local = Object.fromEntries(c.list().map((i) => [i.id, i]));
      const plan = await syncFolder(`${name}/`, local, { stamp, sameAs: c.sameAs, edited: c.edited }, (_, item) => c.put(item), (id) => c.remove(id));
      sent += Object.keys(plan.push).length + plan.removeRemote.length;
    }
    if (Object.keys(values).length) {
      const local = Object.fromEntries(Object.entries(values).map(([name, v]) => [name, { id: name, value: v.store.get(), updatedAt: stamps[name] ?? 0 }]));
      /** @type {(l: any, r: any) => any} */
      const merge = (l, r) =>
        values[l.id]?.merge === "union" && Array.isArray(l.value) && Array.isArray(r.value)
          ? { ...r, value: [...new Set([...l.value, ...r.value])], updatedAt: Math.max(l.updatedAt, r.updatedAt) }
          : l.updatedAt > r.updatedAt ? l : r;
      const plan = await syncFolder(
        "config/",
        local,
        { merge },
        (name, item) => {
          values[name]?.store.set(item.value);
          stamps[name] = item.updatedAt ?? 0;
        },
        // A value can't be removed, only changed; a missing one stays as it is here.
        () => {}
      );
      writeJson("rs-stamps", stamps);
      sent += Object.keys(plan.push).length;
    }
    if (sent) rs.startSync?.();
  }

  /** Run a sync after any already running. */
  function sync() {
    running = running.then(once, once).catch((e) => console.warn("remoteStorage sync:", e));
    return running;
  }

  rs.on("connected", () => storage.setItem(ns + ":rs-on", "1"));
  rs.on("disconnected", () => {
    synced = false;
    storage.removeItem(ns + ":rs-on");
    // Reconnecting merges afresh rather than reading storage's absence as deletes.
    for (const folder of [...Object.keys(collections).map((n) => `${n}/`), "config/"]) storage.removeItem(`${ns}:rs-base:${folder}`);
  });
  // A sync that ends on a failed request (a timeout, say, after waking from the
  // background) emits sync-done with completed: false. The widget keeps saying
  // "Synchronizing" until one completes (rs-widget.js's sync-done handler), and
  // other devices' changes wait for the next check. So try again soon.
  let retryIn = RETRY;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let retryTimer;
  rs.on("sync-done", (/** @type {{ completed?: boolean } | undefined} */ e) => {
    synced = true;
    void sync();
    clearTimeout(retryTimer);
    if (e?.completed !== false) return void (retryIn = RETRY);
    retryTimer = setTimeout(() => void pull(), retryIn);
    retryIn = Math.min(retryIn * 2, syncEvery);
  });

  /**
   * Fetch other devices' changes now. remoteStorage.js refetches only what it
   * cached more than syncInterval ago (needsRefresh), so a plain startSync()
   * inside syncEvery just pushes. Drop the interval to its 2s floor while this
   * sync collects its tasks (done when startSync resolves), then put it back.
   */
  async function pull() {
    if (!rs.connected) return;
    rs.setSyncInterval?.(2000);
    try {
      await rs.startSync?.();
    } finally {
      rs.setSyncInterval?.(syncEvery);
    }
  }

  // remoteStorage.js only switches intervals on foreground; pull now instead of at the next tick.
  const wake = () => {
    if (globalThis.document?.visibilityState !== "hidden") void pull();
  };
  globalThis.document?.addEventListener("visibilitychange", wake);
  globalThis.addEventListener?.("online", wake);

  return { rs, sync, pull };
}
