# pi-tui

> Shared [Pi](https://pi.dev) TUI components for pi-contrib delegation extensions ([pi-claude](https://github.com/pi-contrib/pi-claude), [pi-antigravity](https://github.com/pi-contrib/pi-antigravity), [pi-codex](https://github.com/pi-contrib/pi-codex)).

Not to be confused with Pi's own TUI library, `@earendil-works/pi-tui`, which this package builds on (as a peer dependency).

## Components

### Question panel

`askQuestions` asks an agent's structured questions through Pi's UI and resolves with one answer per question. It is agent-agnostic: it never words instructions to an agent, and its default skip and finish answers only describe what happened. Each extension maps its agent's question format in, and words its own reply from the typed answers that come back.

- **TUI:** a `QuestionPanel` overlay docked at the bottom, one question at a time.
  - `↑↓` or `1`–`9` move the highlight (or click); only `Enter` answers.
  - `Space` ticks options on multi-select questions. `Enter` confirms the ticked options, or picks the highlighted one when none are ticked.
  - *Type something.* opens an inline editor (`Shift+Enter` for a new line). The text is returned exactly as typed and kept alongside ticked options; blank text is refused. A question without options opens straight into the editor, and `Esc` keeps the draft.
  - *Skip* lets the agent decide. The optional finish action ends all remaining questions at once.
  - `←` (or `Shift+Tab`) goes back with the earlier selection and draft restored.
  - Recommended options are highlighted and preselected; the highlighted option's description and the question's `context` are shown in full.
  - `Esc` cancels, after a confirmation when `confirmCancel` is set.
- **Other UIs (e.g. RPC):** plain dialogs with the same *Other*, *Skip* and finish choices, the multi-line editor for typed answers, and the same cancel confirmation, without back navigation.
- **No UI, cancel, or abort:** resolves `undefined`. Aborting the signal closes the panel, including when the abort lands before the overlay opens.

Each extension maps its agent's question format into the neutral `Question` shape:

```ts
import { askQuestions, splitRecommended } from "@pi-contrib/pi-tui";

const answers = await askQuestions(
  ctx,
  request.questions.map((q) => ({
    id: q.question,
    question: q.question,
    header: q.header,
    multiSelect: q.multiSelect,
    options: q.options.map((o) => ({
      ...splitRecommended(o.label),
      description: o.description,
    })),
  })),
  { agentName: "Claude", finishLabel: "Finish questions", signal },
);
// [{ id, answer, kind, selected, text? }, ...] or undefined
```

| `Question` field | Meaning |
|---|---|
| `id` | Echoed back on the answer; use whatever key the agent expects. |
| `header` | Short label next to the title. |
| `context` | Background under the question, e.g. repository evidence or an example. |
| `options[].recommended` | Highlighted and preselected. `splitRecommended` parses a `(Recommended)` prefix or suffix. |
| `options[].description` | Shown in full while the option is highlighted. |
| `multiSelect` | Ticked options are joined with `joiner` (default `"; "`, since option labels often contain commas). |
| `allowCustom` | Offer *Type something.* (default `true`; always on when there are no options). |
| `allowSkip` | Offer *Skip* (default `true`). |
| `warning` | Shown under the question, e.g. that secret input is visible. |

| `QuestionAnswer` field | Meaning |
|---|---|
| `answer` | Ready-to-send text: picked labels and typed text joined with `joiner`, or `skipAnswer` / `finishAnswer`. |
| `kind` | `"option"`, `"custom"` (the user wrote text), `"skip"`, or `"finish"` (ended by the finish action). Use it to word the reply to your agent. |
| `selected` | Labels of the picked or ticked options, in option order. |
| `text` | The user's own answer exactly as typed, when they wrote one. |

`askQuestions` options: `agentName` (required), `skipAnswer` (default `"Skipped: the user has no preference."`), `finishLabel` (offer the finish action, e.g. `"Finish questions"`), `finishAnswer` (default `"Not answered: the user finished the questions early."`), `confirmCancel` (default `false`), `joiner`, and `signal`.

## Installation

Extensions depend on a release tag from GitHub, which needs no registry login:

```json
"dependencies": {
  "@pi-contrib/pi-tui": "github:pi-contrib/pi-tui#v0.1.0"
}
```

The compiled `dist/` is committed so git installs need no build step; CI fails if it is stale. `@earendil-works/pi-coding-agent` and `@earendil-works/pi-tui` are peer dependencies provided by Pi at runtime. Releases are also published to GitHub Packages.

## Development

```bash
npm install
npm run check   # tsc
npm run lint    # Biome
npm test        # builds dist/, then runs the tests against it
npm run check:dist
```

Commit the rebuilt `dist/` together with any `src/` change.
