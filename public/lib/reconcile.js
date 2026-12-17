// Two-way sync as a pure function: the snapshot both sides last agreed on
// (base), this device's items (local) and storage's (remote) go in; what to
// send each way comes out. No DOM, no library, so it's tested under node.

/** @typedef {Record<string, any>} Item */
/** @typedef {Record<string, Item>} Items keyed by id */

/**
 * @typedef {Object} Plan
 * @property {Items} push to write to storage
 * @property {Items} pull to write on this device
 * @property {string[]} removeRemote
 * @property {string[]} removeLocal
 * @property {Items} base what both sides hold once the plan is applied
 */

/**
 * @typedef {Object} Options
 * @property {(item: Item) => number} [stamp] when an item last changed; the newer wins when both sides changed it
 * @property {(a: Item, b: Item) => boolean} [sameAs] two ids for one thing (e.g. the same link added on two devices)
 * @property {(local: Item, remote: Item) => Item} [merge] combine both sides' changes instead of picking one
 * @property {(item: Item, base: Item) => boolean} [edited] a change that should survive a delete on the other
 *   side; default any change. Lets bookkeeping that every device redoes (a day stamp, say) not undelete.
 */

/** JSON with keys in order, so key order never counts as a change. @param {any} v @returns {string} */
export function canon(v) {
  if (Array.isArray(v)) return `[${v.map(canon).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}`;
  return JSON.stringify(v ?? null);
}

/** @param {Item|undefined} a @param {Item|undefined} b */
const same = (a, b) => canon(a) === canon(b);

/**
 * @param {Items} base
 * @param {Items} local
 * @param {Items} remote
 * @param {Options} [opts]
 * @returns {Plan}
 */
export function reconcile(base, local, remote, { stamp = () => 0, sameAs, merge, edited = (i, b) => !same(i, b) } = {}) {
  /** @type {Plan} */
  const plan = { push: {}, pull: {}, removeRemote: [], removeLocal: [], base: {} };
  /** Both sides changed it: merge, else the newer (ties go to storage). @param {string} id @param {Item} l @param {Item} r */
  const settle = (id, l, r) => {
    const v = merge ? merge(l, r) : stamp(l) > stamp(r) ? l : r;
    if (!same(v, l)) plan.pull[id] = v;
    if (!same(v, r)) plan.push[id] = v;
  };
  const ids = [...new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])].sort();
  for (const id of ids) {
    const [b, l, r] = [base[id], local[id], remote[id]];
    if (!b) {
      if (l && !r) plan.push[id] = l;
      else if (r && !l) plan.pull[id] = r;
      else if (l && r && !same(l, r)) settle(id, l, r);
      continue;
    }
    const lc = l && !same(l, b);
    const rc = r && !same(r, b);
    // A delete on one side and an edit on the other: the edit survives.
    if (!l && r) edited(r, b) ? (plan.pull[id] = r) : plan.removeRemote.push(id);
    else if (l && !r) edited(l, b) ? (plan.push[id] = l) : plan.removeLocal.push(id);
    else if (l && r) {
      if (lc && !rc) plan.push[id] = l;
      else if (rc && !lc) plan.pull[id] = r;
      else if (lc && rc && !same(l, r)) settle(id, l, r);
    }
  }
  if (sameAs) dedupe(plan, stamp, sameAs);
  /** @type {Items} */
  const after = { ...local, ...plan.pull };
  for (const id of plan.removeLocal) delete after[id];
  plan.base = after;
  return plan;
}

/**
 * New on both sides under different ids but the same thing (a first connect,
 * say): keep the newer, drop the other id everywhere.
 * @param {Plan} plan @param {(i: Item) => number} stamp @param {(a: Item, b: Item) => boolean} sameAs
 */
function dedupe(plan, stamp, sameAs) {
  for (const [lid, l] of Object.entries(plan.push)) {
    const match = Object.entries(plan.pull).find(([rid, r]) => rid !== lid && sameAs(l, r));
    if (!match) continue;
    const [rid, r] = match;
    if (stamp(l) > stamp(r)) {
      delete plan.pull[rid];
      plan.removeRemote.push(rid);
    } else {
      delete plan.push[lid];
      plan.removeLocal.push(lid);
    }
  }
}
