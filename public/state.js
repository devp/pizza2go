// This app's state, in one place.
//
// Components that belong to *this* app import from here directly. Components
// meant to travel between apps (see components/append-log.js) take plain
// properties instead and know nothing about any of this.

import { persistedValue, recordStore } from "./lib/store.js";
import { migrateShortcuts } from "./lib/snippets.js";

// localStorage key prefix, from <meta name="app-ns"> in index.html.
const NS = document.querySelector('meta[name="app-ns"]')?.getAttribute("content") ?? "app";

export const theme = persistedValue(NS + ":theme", "dusk");
export const font = persistedValue(NS + ":font", "mono");
export const tab = persistedValue(NS + ":tab", "units");
/**
 * Your own ⋯ snippets, one per line (lib/snippets.js). Starts from the old
 * comma-separated ":shortcuts" pref, if there was one.
 */
export const customSnippets = persistedValue(NS + ":snippets", migrateShortcuts(persistedValue(NS + ":shortcuts", "").get()));
/** "on" shows the built-in snippet sets under ⋯ (Tests, Errors, ...); off by default. */
export const snippetSets = persistedValue(NS + ":snippet-sets", "");
/** Syntax colours in the editor: "on" or "off". */
export const highlightPref = persistedValue(NS + ":highlight", "off");
/** "ask" until you pick Wait for Wi-Fi on the download card. */
export const downloadPref = persistedValue(NS + ":download", "ask");
/** Which file of the open unit is in the editor: "go" or "test". */
export const fileTab = persistedValue(NS + ":file", "test");
/** The problems/output pane under the editor: "problems", "output" or "closed". */
export const paneTab = persistedValue(NS + ":pane", "problems");
/** Shown once: the first-run memory warning for iOS Safari. */
export const iosWarned = persistedValue(NS + ":ios-warned", "");

/**
 * Units: one record per package, named by its package name. Its two items are
 * the files: {kind: "go"|"test", src}. The active record is the open unit.
 */
export const units = recordStore(NS + ":units");

/** Check and run results per unit id (see lib/units.js Results), as JSON. */
export const results = persistedValue(NS + ":results", "{}");
