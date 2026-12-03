# pi-tui

> Typed interactive questions, wizards, and forms for [Pi](https://pi.dev) extensions — bottom-docked TUI panel with plain-dialog fallbacks for RPC clients.

Not to be confused with Pi's own TUI library, `@earendil-works/pi-tui`, which this package builds on as a peer dependency.

## Quick Start

```ts
import { askQuestions, defineQuestions, question } from "@pi-contrib/pi-tui";

const questions = defineQuestions({
  approach: question.select({
    prompt: "Which implementation should we pursue?",
    options: [
      { value: "extend", label: "Extend the existing package", recommended: true },
      { value: "new", label: "Create a new package" },
    ],
    allowOther: true,
  }),

  targets: question.multiselect({
    prompt: "Which interfaces should this support?",
    options: [
      { value: "tui", label: "Interactive terminal" },
      { value: "rpc", label: "RPC client" },
    ],
    minSelections: 1,
  }),

  constraints: question.text({
    prompt: "What constraints should the plan respect?",
    multiline: true,
    required: false,
  }),
});

const result = await askQuestions(ctx, questions, {
  layout: "wizard",
  steps: [
    { title: "Approach", fields: ["approach"] },
    { title: "Scope", fields: ["targets", "constraints"] },
  ],
});

if (result.status === "completed") {
  result.values.approach;    // "extend" | "new" | (string & {})
  result.values.targets;     // ("tui" | "rpc")[]
  result.values.constraints; // string | undefined
}
```

Option `value` literals are inferred automatically — no `as const` needed.

## Field Builders (`question.*`)

| Builder | Value Type | Key Options |
|---|---|---|
| `question.select` | `V` (or `V \| (string & {})` with `allowOther: true`) | `options`, `allowOther`, `otherLabel`, `otherPlaceholder`, `default` |
| `question.multiselect` | `V[]` (or `(V \| (string & {}))[]` with `allowOther: true`) | `options`, `allowOther`, `minSelections`, `maxSelections`, `default` |
| `question.text` | `string` | `multiline`, `secret`, `placeholder`, `default` |
| `question.confirm` | `boolean` | `yesLabel`, `noLabel`, `default` |

Every field also supports:
- `prompt` (required), `description`, `badge`, `warning`
- `required` (default `true`; `false` widens the inferred type to `T | undefined`)
- `allowSkip` (default `false`; overrides global `askQuestions()` `allowSkip`)
- `when: (answers) => boolean` — hides the field dynamically while preserving drafts if re-shown
- `validate: (value, answers) => string | undefined` — inline validation message on submit

`question.text({ secret: true })` renders masked bullets (`•`) in the TUI and displays a visible-input warning in plain RPC dialogs. `secret: true` cannot be combined with `multiline: true`.

## Layouts & Keyboard Navigation

Pass `layout` to `askQuestions(ctx, questions, options)`:

- **`"sequential"`** (default): one question per screen with fast single-keystroke `Enter` confirmation, `1`–`9` highlight jumps, `Space` tick toggle on multiselect, `y`/`n` on confirm, `←` / `Shift+Tab` back navigation, and `Esc` cancel.
- **`"wizard"`**: multi-step flow with progress breadcrumbs (`✓ 1. Approach › 2. Scope`). Every schema field must appear in `steps` once (omitting `steps` defaults to one step per field). Steps support `when: (answers) => boolean` with full inferred types for `answers`.
- **`"form"`**: all visible fields on a single scrollable screen.

On multi-field steps and `"form"` screens:
- `Tab` / `Shift+Tab` cycle focus between fields and step buttons (`← Back`, `Next →` / `Submit`).
- **Smart Enter**: confirms the focused field and advances focus to the next field (or validates & submits the step on the last field).
- `Ctrl+Enter` (or `Ctrl+S`) validates and submits the step from anywhere.
- In multiline text / `allowOther` editors, `Shift+Enter` inserts a new line and `Esc` exits the inline `Other` editor back to the option list while keeping the draft.

## Result Shape

`askQuestions()` always returns a discriminated union:

```ts
type AskResult<Values, Meta> =
  | { status: "completed"; values: Values; meta: Meta }
  | { status: "finished"; values: Partial<Values>; meta: Meta }
  | { status: "cancelled"; reason: "user" | "aborted" | "no-ui" };
```

`result.meta[key]` records exact provenance without complicating `result.values`:
- `kind`: `"answered" | "other" | "skipped" | "unreached" | "hidden"`
- `selected` / `labels`: picked option values and labels (in option order) for `select` / `multiselect`
- `otherText`: verbatim custom text when `allowOther` was used

## `askQuestions()` Options

| Option | Meaning |
|---|---|
| `layout` | `"sequential"` (default), `"wizard"`, or `"form"` |
| `steps` | Wizard step definitions (`{ title, description?, fields, when? }[]`) |
| `title` / `description` | Optional panel/dialog header and subtitle |
| `allowSkip` | Allow skipping all questions by default (`false`) |
| `skipLabel` | Skip action label (default `"Skip"`) |
| `finishLabel` | Enable an early-finish action resolving `{ status: "finished", values, meta }` |
| `confirmCancel` | `true` or `{ title?, message? }` to confirm before `Esc` discards answers |
| `blockedMessage` | Status text reported for Pi's blocked indicator (OSC 7501) |
| `initialValues` | Pre-populated field values overriding field defaults |
| `signal` | `AbortSignal` that closes the UI and resolves `{ status: "cancelled", reason: "aborted" }` |

## Dynamic Runtime Schemas (Delegation Extensions)

Extensions receiving runtime question arrays from external agents build schemas with the same API:

```ts
import {
  type AnyField,
  askQuestions,
  defineQuestions,
  question,
  splitRecommended,
} from "@pi-contrib/pi-tui";

const schema = defineQuestions(
  Object.fromEntries(
    request.questions.map((item): [string, AnyField] => [
      item.id,
      item.multiSelect
        ? question.multiselect({
            prompt: item.question,
            badge: item.header,
            options: item.options.map((o) => {
              const { label, recommended } = splitRecommended(o.label);
              return { value: label, label, description: o.description, recommended };
            }),
            allowOther: true,
          })
        : question.select({
            prompt: item.question,
            badge: item.header,
            options: item.options.map((o) => {
              const { label, recommended } = splitRecommended(o.label);
              return { value: label, label, description: o.description, recommended };
            }),
            allowOther: true,
          }),
    ]),
  ),
);

const result = await askQuestions(ctx, schema, {
  title: "Claude asks",
  allowSkip: true,
  skipLabel: "Skip (let Claude decide)",
  finishLabel: "Finish questions",
  signal,
});
```

## Non-TUI / RPC Fallback

When `ctx.mode !== "tui"` or `ctx.ui.custom` is unavailable, `askQuestions()` walks visible steps and fields sequentially through Pi's native `select`, `input`, and `editor` dialogs with step title prefixes, dynamic `when`, validation / `minSelections` re-prompt loops, `allowOther`, `allowSkip`, `finishLabel`, and `confirmCancel`.

## Installation

```json
"dependencies": {
  "@pi-contrib/pi-tui": "github:pi-contrib/pi-tui#v0.2.0"
}
```

The compiled `dist/` is committed so git installs need no build step; CI fails if it is stale. `@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui` are peer dependencies provided by Pi at runtime.

## Development

```bash
npm install
npm run check   # tsc (src + type tests)
npm run lint    # Biome
npm test        # builds dist/, then runs unit/TUI/RPC tests
npm run check:dist
```

Commit the rebuilt `dist/` together with any `src/` change.
