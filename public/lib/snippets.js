// What the ⋯ key offers, by category. Plain data plus two pure helpers, so it's
// testable without a DOM.
//
// Symbols are always there (tokens the phone keyboard buries). The other
// built-in sets are opt in, from Options. Your own list is its own category.
//
// A snippet's text is what gets pasted, with "\t" for each indent level and at
// most one CARET marking where the caret lands (else it lands at the end).
// No tab-stops: the rest is plain text you edit yourself.

/** Where the caret lands after inserting a snippet. U+2038 CARET. */
export const CARET = "\u2038";

/**
 * @typedef {{label: string, text: string}} Snippet
 * @typedef {{name: string, snippets: Snippet[]}} Category
 */

/** @param {string[]} texts @returns {Snippet[]} */
const plain = (texts) => texts.map((text) => ({ label: text, text }));

/** Tokens the phone keyboard buries. Shown whether or not the sets below are on. */
export const SYMBOLS = /** @type {Category} */ ({
  name: "Symbols",
  snippets: plain(["err != nil", "!=", "==", "&&", "||", "<-", '""', "`"]),
});

/** The opt-in sets: idiomatic Go forms to build on. */
export const BUILTIN = /** @type {Category[]} */ ([
  {
    name: "Tests",
    snippets: [
      { label: "func TestX(t *testing.T)", text: `func Test${CARET}(t *testing.T) {\n\t\n}` },
      {
        label: "table-driven test",
        text: [
          `func Test${CARET}(t *testing.T) {`,
          "\ttests := []struct {",
          "\t\tname string",
          "\t\tin   string",
          "\t\twant string",
          "\t}{",
          '\t\t{"empty", "", ""},',
          "\t}",
          "\tfor _, tt := range tests {",
          "\t\tt.Run(tt.name, func(t *testing.T) {",
          "\t\t\tgot := f(tt.in)",
          "\t\t\tif got != tt.want {",
          '\t\t\t\tt.Errorf("f(%q) = %q, want %q", tt.in, got, tt.want)',
          "\t\t\t}",
          "\t\t})",
          "\t}",
          "}",
        ].join("\n"),
      },
      { label: 't.Run("…", func(t))', text: `t.Run("${CARET}", func(t *testing.T) {\n\t\n})` },
      { label: "if got != want", text: `if got != want {\n\tt.Errorf("got %v, want %v", got, want)\n}` },
      {
        label: "if !reflect.DeepEqual",
        text: `if !reflect.DeepEqual(got, want) {\n\tt.Errorf("got %v, want %v", got, want)\n}`,
      },
      { label: "if err != nil { t.Fatal }", text: `if err != nil {\n\tt.Fatalf("${CARET}: %v", err)\n}` },
      { label: "t.Helper()", text: "t.Helper()" },
      { label: "func ExampleX()", text: `func Example${CARET}() {\n\t\n\t// Output:\n}` },
    ],
  },
  {
    name: "Errors",
    snippets: [
      { label: "if err != nil { return }", text: `if err != nil {\n\treturn ${CARET}err\n}` },
      { label: 'fmt.Errorf("…: %w")', text: `fmt.Errorf("${CARET}: %w", err)` },
      { label: "var ErrX = errors.New", text: `var Err${CARET} = errors.New("")` },
      { label: "if errors.Is", text: `if errors.Is(err, ${CARET}) {\n\t\n}` },
      { label: "if errors.As", text: `var target *${CARET}\nif errors.As(err, &target) {\n\t\n}` },
      {
        label: "error type",
        text: "type notFoundError struct {\n\tname string\n}\n\nfunc (e *notFoundError) Error() string { return e.name + \": not found\" }",
      },
    ],
  },
  {
    name: "Funcs & types",
    snippets: [
      { label: "func", text: `func ${CARET}() {\n\t\n}` },
      { label: "method", text: `func (r *T) ${CARET}() {\n\t\n}` },
      { label: "func NewT() *T", text: `func New${CARET}() *T {\n\treturn &T{}\n}` },
      { label: "struct", text: `type ${CARET} struct {\n\t\n}` },
      { label: "interface", text: `type ${CARET} interface {\n\t\n}` },
      { label: "generic func", text: `func ${CARET}[T any](xs []T) []T {\n\t\n}` },
      { label: "String() string", text: `func (x T) String() string {\n\treturn ${CARET}\n}` },
    ],
  },
  {
    name: "Control",
    snippets: [
      { label: "for i, v := range", text: `for i, v := range ${CARET} {\n\t\n}` },
      { label: "for i := range n", text: `for i := range ${CARET} {\n\t\n}` },
      { label: "if v, ok := …; ok", text: `if v, ok := ${CARET}; ok {\n\t\n}` },
      { label: "switch", text: `switch ${CARET} {\ncase :\ndefault:\n}` },
      { label: "type switch", text: `switch v := ${CARET}.(type) {\ncase :\ndefault:\n}` },
      { label: "select", text: `select {\ncase v := <-${CARET}:\ncase <-ctx.Done():\n\treturn ctx.Err()\n}` },
      { label: "defer x.Close()", text: `defer ${CARET}.Close()` },
    ],
  },
  {
    name: "Concurrency",
    snippets: [
      { label: "go func() { … }()", text: `go func() {\n\t${CARET}\n}()` },
      {
        label: "sync.WaitGroup",
        text: `var wg sync.WaitGroup\nwg.Add(1)\ngo func() {\n\tdefer wg.Done()\n\t${CARET}\n}()\nwg.Wait()`,
      },
      { label: "mu.Lock(); defer Unlock", text: "mu.Lock()\ndefer mu.Unlock()" },
      { label: "ch := make(chan T)", text: `ch := make(chan ${CARET})` },
    ],
  },
]);

/**
 * Your list, one per line. The old pref was comma-separated on one line; that
 * reads as one per comma. Blank lines and surrounding spaces are dropped.
 * @param {string} pref
 * @returns {string[]}
 */
export function customLines(pref) {
  return pref
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * The old comma-separated shortcuts pref as the new one-per-line one.
 * @param {string} old
 */
export function migrateShortcuts(old) {
  return old
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .join("\n");
}

/**
 * The categories the ⋯ sheet shows, in order.
 * @param {boolean} builtins whether the opt-in sets are on
 * @param {string} customPref one per line
 * @returns {Category[]}
 */
export function categories(builtins, customPref) {
  const custom = customLines(customPref);
  return [
    SYMBOLS,
    ...(builtins ? BUILTIN : []),
    ...(custom.length ? [{ name: "Custom", snippets: plain(custom) }] : []),
  ];
}

/**
 * What inserting a snippet pastes: its lines after the first get the current
 * line's indentation (blank lines stay blank), and the caret goes to the CARET marker (or the end).
 * @param {string} text snippet text
 * @param {string} indent leading whitespace of the line being inserted into
 * @returns {{insert: string, caret: number}}
 */
export function expand(text, indent) {
  const at = text.indexOf(CARET);
  const body = at === -1 ? text : text.slice(0, at) + text.slice(at + CARET.length);
  /** @param {string} s */
  const reindent = (s) => s.replace(/\n(?=[^\n])/g, "\n" + indent); // blank lines stay blank
  const insert = reindent(body);
  return { insert, caret: at === -1 ? insert.length : reindent(body.slice(0, at)).length };
}
