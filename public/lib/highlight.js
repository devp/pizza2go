// Go syntax highlighting for the editor's underlay. A small hand-written
// tokenizer: no parser, no state between calls. Units are small, so the
// editor re-tokenizes the whole file on every change.
//
// Every character of the source lands in exactly one token, in order, so
// joining the tokens' text gives back the source.

/** @typedef {"plain"|"keyword"|"type"|"builtin"|"string"|"number"|"comment"} TokenType */
/** @typedef {{type: TokenType, text: string}} Token */

const KEYWORDS = new Set(
  "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var".split(" ")
);
const TYPES = new Set(
  "any bool byte comparable complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr".split(" ")
);
/** Predeclared functions and constants. */
const BUILTINS = new Set(
  "append cap clear close complex copy delete imag len make max min new panic print println real recover true false iota nil".split(" ")
);

const IDENT = /[\p{L}_][\p{L}\p{Nd}_]*/uy;
const NUMBER =
  /(?:0[xX][\da-fA-F_]*(?:\.[\da-fA-F_]*)?(?:[pP][+-]?[\d_]+)?|0[bBoO][\d_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?[\d_]+)?)i?/y;
const LINE_COMMENT = /\/\/[^\n]*/y;
const BLOCK_COMMENT = /\/\*[\s\S]*?(?:\*\/|$)/y;
// Interpreted strings and runes end at their quote or, unterminated, before the newline.
const STRING = /"(?:[^"\\\n]|\\.)*"?/y;
const RUNE = /'(?:[^'\\\n]|\\.)*'?/y;
const RAW_STRING = /`[^`]*`?/y;

/**
 * @param {RegExp} re a sticky regexp
 * @param {string} src
 * @param {number} at
 */
const matchAt = (re, src, at) => {
  re.lastIndex = at;
  return re.exec(src)?.[0] ?? "";
};

/**
 * Split Go source into tokens.
 * @param {string} src
 * @returns {Token[]}
 */
export function tokenize(src) {
  /** @type {Token[]} */
  const out = [];
  /** @param {TokenType} type @param {string} text */
  const push = (type, text) => {
    const last = out.at(-1);
    if (type === "plain" && last?.type === "plain") last.text += text;
    else out.push({ type, text });
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    /** @type {[TokenType, string]|null} */
    let hit = null;
    if (c === "/" && src[i + 1] === "/") hit = ["comment", matchAt(LINE_COMMENT, src, i)];
    else if (c === "/" && src[i + 1] === "*") hit = ["comment", matchAt(BLOCK_COMMENT, src, i)];
    else if (c === '"') hit = ["string", matchAt(STRING, src, i)];
    else if (c === "'") hit = ["string", matchAt(RUNE, src, i)];
    else if (c === "`") hit = ["string", matchAt(RAW_STRING, src, i)];
    else if (/\d/.test(c) || (c === "." && /\d/.test(src[i + 1] ?? ""))) hit = ["number", matchAt(NUMBER, src, i)];
    else {
      const word = matchAt(IDENT, src, i);
      if (word) {
        // x.len is a field or method, not the builtin.
        const afterDot = /\.\s*$/.test(src.slice(Math.max(0, i - 8), i));
        const type = KEYWORDS.has(word)
          ? "keyword"
          : afterDot
            ? "plain"
            : TYPES.has(word)
              ? "type"
              : BUILTINS.has(word)
                ? "builtin"
                : "plain";
        hit = [type, word];
      }
    }
    if (hit && hit[1]) {
      push(hit[0], hit[1]);
      i += hit[1].length;
    } else {
      push("plain", c);
      i++;
    }
  }
  return out;
}

/**
 * Tokens grouped by line, with tokens that span lines (raw strings, block
 * comments) split at each newline. Newlines themselves are dropped, so there
 * is always one more line than there are newlines.
 * @param {string} src
 * @returns {Token[][]}
 */
export function tokenLines(src) {
  /** @type {Token[][]} */
  const lines = [[]];
  for (const t of tokenize(src)) {
    t.text.split("\n").forEach((part, k) => {
      if (k > 0) lines.push([]);
      if (part) /** @type {Token[]} */ (lines.at(-1)).push({ type: t.type, text: part });
    });
  }
  return lines;
}
