# pi-tui

> Shared [Pi](https://pi.dev) TUI components for pi-contrib delegation extensions ([pi-claude](https://github.com/pi-contrib/pi-claude), [pi-antigravity](https://github.com/pi-contrib/pi-antigravity), [pi-codex](https://github.com/pi-contrib/pi-codex)).

Not to be confused with Pi's own TUI library, `@earendil-works/pi-tui`, which this package builds on (as a peer dependency).

## Components

### Question panel

`askQuestions` asks an agent's structured questions through Pi's UI and resolves with one answer per question:

- **TUI:** a `QuestionPanel` overlay docked at the bottom, one question at a time. `↑↓` + `Enter` to pick (or click), `Space` to tick options on multi-select questions (`Enter` confirms the ticked options, or picks the highlighted one when none are ticked), `←` (or `Shift+Tab`) to go back with the earlier selection restored, *Type something.* for a custom answer (kept alongside ticked options), and *Skip* to let the agent decide. Recommended options are highlighted and preselected, and the highlighted option's description is shown in full below the list. `Esc` cancels.
- **Other UIs (e.g. RPC):** plain select/input dialogs with the same *Other* and *Skip* choices, without back navigation.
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
  { agentName: "Claude", signal },
);
// [{ id, answer }, ...] or undefined
```

| `Question` field | Meaning |
|---|---|
| `id` | Echoed back on the answer; use whatever key the agent expects. |
| `header` | Short label next to the title. |
| `options[].recommended` | Highlighted and preselected. `splitRecommended` parses a `(Recommended)` prefix or suffix. |
| `options[].description` | Shown in full while the option is highlighted. |
| `multiSelect` | Ticked options are joined with `joiner` (default `"; "`, since option labels often contain commas). |
| `allowCustom` | Offer *Type something.* (default `true`; always on when there are no options). |
| `warning` | Shown under the question, e.g. that secret input is visible. |

`askQuestions` options: `agentName` (required), `skipAnswer` (default `"No preference, use your recommendation."`), `joiner`, and `signal`.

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
