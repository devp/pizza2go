// Checkpoints: snapshots of a unit you save by hand to your remoteStorage,
// never changed or synced back after. Stored per package name, under
// checkpoints/<name>/<at>, so the same package on two devices shares a list.
// Pure helpers; app.js does the storing.

import { filesOf, hashOf, statusOf } from "./units.js";

/**
 * @typedef {Object} Checkpoint
 * @property {string} name package name
 * @property {number} at when saved; later than every earlier checkpoint of this name
 * @property {string} hash hashOf both files
 * @property {ReturnType<typeof statusOf>} status test status when saved
 * @property {Record<string, string>} files file name → source
 */

/** @param {string} name */
export const folderOf = (name) => `checkpoints/${name}/`;

/** Zero-padded, so keys sort by time. @param {number} at */
export const keyOf = (at) => String(at).padStart(15, "0");

/**
 * A new checkpoint. `at` is now, or just after the newest existing one if a
 * clock is behind, so a name's checkpoints only ever go forward.
 * @param {string} name
 * @param {{go: string, test: string}} src
 * @param {import("./units.js").Results|undefined} results
 * @param {number} now
 * @param {Checkpoint[]} existing
 * @returns {Checkpoint}
 */
export function makeCheckpoint(name, src, results, now, existing = []) {
  const at = Math.max(now, ...existing.map((c) => c.at + 1));
  const hash = hashOf(src);
  return { name, at, hash, status: statusOf(results, hash), files: filesOf(name, src) };
}

/**
 * A folder listing (key → object, as remoteStorage.js's getAll gives) as
 * checkpoints, newest first, skipping anything malformed.
 * @param {Record<string, any> | undefined} all
 * @returns {Checkpoint[]}
 */
export function fromListing(all) {
  return Object.values(all ?? {})
    .filter((c) => c && typeof c === "object" && typeof c.at === "number" && c.files && typeof c.files === "object")
    .map(({ "@context": _, ...c }) => /** @type {Checkpoint} */ (c))
    .sort((a, b) => b.at - a.at);
}

/**
 * The two sources in a checkpoint, or null if it doesn't hold both.
 * @param {Checkpoint} cp
 * @returns {{go: string, test: string} | null}
 */
export function srcOf(cp) {
  const go = cp.files[`${cp.name}.go`];
  const test = cp.files[`${cp.name}_test.go`];
  return typeof go === "string" && typeof test === "string" ? { go, test } : null;
}
