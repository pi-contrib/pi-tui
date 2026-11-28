import assert from "node:assert/strict";
import { test } from "node:test";
import { CURSOR_MARKER } from "@earendil-works/pi-tui";
import {
  askQuestions,
  DEFAULT_FINISH_ANSWER,
  DEFAULT_SKIP_ANSWER,
  QuestionPanel,
  splitRecommended,
} from "../dist/index.js";

const UP = "\x1b[A";
const DOWN = "\x1b[B";
const LEFT = "\x1b[D";
const ENTER = "\r";
const ESC = "\x1b";

const theme = {
  fg: (_color, text) => text,
  bg: (_color, text) => text,
  bold: (text) => text,
  italic: (text) => text,
  underline: (text) => text,
  strikethrough: (text) => text,
};

const fakeTui = {
  terminal: { rows: 40, columns: 80 },
  requestRender() {},
};

const UI = { agentName: "Claude" };

/** Expected answer objects. */
const pick = (id, ...selected) => ({
  id,
  answer: selected.join("; "),
  kind: "option",
  selected,
});
const typed = (id, text, ...selected) => ({
  id,
  answer: [...selected, text].join("; "),
  kind: "custom",
  selected,
  text,
});
const skipped = (id, answer = DEFAULT_SKIP_ANSWER) => ({
  id,
  answer,
  kind: "skip",
  selected: [],
});
const finished = (id) => ({
  id,
  answer: DEFAULT_FINISH_ANSWER,
  kind: "finish",
  selected: [],
});

function tuiCtx(onPanel) {
  return {
    hasUI: true,
    mode: "tui",
    ui: {
      custom(factory, options) {
        return new Promise((resolve) => {
          const panel = factory(fakeTui, theme, {}, resolve);
          onPanel(panel, options);
        });
      },
    },
  };
}

/** Open the TUI panel for `questions`; returns the panel and the reply promise. */
function ask(questions, options = UI) {
  let panel;
  let overlay;
  const reply = askQuestions(
    tuiCtx((p, o) => {
      panel = p;
      overlay = o;
    }),
    questions,
    options,
  );
  const press = (...keys) => {
    for (const key of keys) panel.handleInput(key);
  };
  return {
    reply,
    panel: () => panel,
    overlay: () => overlay,
    press,
    typeText: (text) => press(...text),
    text: (width = 80) => panel.render(width).join("\n"),
  };
}

const DB = {
  id: "db",
  question: "Which database?",
  header: "DB",
  options: [
    { label: "SQLite" },
    {
      label: "Postgres",
      recommended: true,
      description:
        "Relational database with strong consistency guarantees, JSON columns, and mature tooling for migrations and backups.",
    },
  ],
};
const EXTRAS = {
  id: "extras",
  question: "Which extras?",
  multiSelect: true,
  options: [{ label: "Cache" }, { label: "Queue" }, { label: "Search" }],
};

test("splitRecommended handles prefix and suffix markers in any case", () => {
  assert.deepEqual(splitRecommended("Postgres (Recommended)"), {
    label: "Postgres",
    recommended: true,
  });
  assert.deepEqual(splitRecommended("(recommended) Postgres"), {
    label: "Postgres",
    recommended: true,
  });
  assert.deepEqual(splitRecommended("SQLite"), {
    label: "SQLite",
    recommended: false,
  });
});

test("panel docks at the bottom and walks questions with back navigation", async () => {
  const q = ask([DB, EXTRAS]);
  assert.equal(q.overlay().overlay, true);
  assert.equal(q.overlay().overlayOptions.anchor, "bottom-center");
  assert.deepEqual(q.overlay().blocked, {
    kind: "question",
    message: "Claude is asking a question",
  });
  let text = q.text();
  assert.match(text, /Claude asks · DB · Question 1 of 2/);
  assert.match(text, /→ 2\. Postgres · recommended/);
  // The highlighted option's description is shown in full, wrapped below the list.
  assert.match(text, /mature tooling for\s+migrations and backups\./);
  q.press(ENTER); // recommended option is preselected → Postgres
  assert.match(q.text(), /Question 2 of 2/);
  q.press(LEFT);
  text = q.text();
  assert.match(text, /Question 1 of 2/);
  assert.match(text, /→ 2\. Postgres/); // earlier selection restored
  q.press(UP, ENTER); // SQLite
  q.press(" ", DOWN, " ", ENTER); // tick Cache and Queue, then confirm
  assert.deepEqual(await q.reply, [
    pick("db", "SQLite"),
    // Default joiner is "; " so labels containing commas stay unambiguous.
    pick("extras", "Cache", "Queue"),
  ]);
});

test("multi-select Enter confirms ticked options and never re-adds an unticked one", async () => {
  // Nothing ticked: Enter picks the highlighted option.
  let q = ask([EXTRAS]);
  q.press(DOWN, ENTER);
  assert.deepEqual(await q.reply, [pick("extras", "Queue")]);

  // Something ticked: Enter on another option confirms only the ticked ones.
  q = ask([EXTRAS]);
  q.press(" ", DOWN, ENTER);
  assert.deepEqual(await q.reply, [pick("extras", "Cache")]);

  // Unticking the highlighted option then confirming does not re-add it.
  q = ask([EXTRAS]);
  q.press(" ", DOWN, " ", " ", ENTER); // tick Cache, tick Queue, untick Queue
  assert.doesNotMatch(q.text(), /Enter add/);
  assert.deepEqual(await q.reply, [pick("extras", "Cache")]);
});

test("panel keeps ticked options with a typed answer, honours joiner, and supports Skip", async () => {
  const q = ask([EXTRAS, DB], { agentName: "Antigravity", joiner: "; " });
  assert.match(q.text(), /Skip \(let Antigravity decide\)/);
  q.press(" ", DOWN, DOWN, " "); // tick Cache and Search
  q.press(DOWN, ENTER); // Type something.
  assert.match(q.text(), /Your answer:/);
  q.typeText("Metrics");
  q.press(ENTER);
  q.press(DOWN, DOWN, ENTER); // Skip on the database question
  assert.deepEqual(await q.reply, [
    typed("extras", "Metrics", "Cache", "Search"),
    skipped("db"),
  ]);
});

test("allowCustom: false hides Type something; warnings render; no-option questions type directly", async () => {
  const q = ask(
    [
      {
        id: "pick",
        question: "Pick one",
        allowCustom: false,
        warning: "Input will be visible on screen.",
        options: [{ label: "A" }, { label: "B" }],
      },
      { id: "token", question: "Token?", allowCustom: false, options: [] },
    ],
    { agentName: "Codex", skipAnswer: "Nobody answered." },
  );
  let text = q.text();
  assert.doesNotMatch(text, /Type something/);
  assert.match(text, /Input will be visible on screen\./);
  q.press(DOWN, DOWN); // B, then Skip
  q.press(UP, ENTER); // back up to B
  text = q.text();
  // Questions without options always offer free text and open straight into it.
  assert.match(text, /Type something\./);
  assert.match(text, /Your answer:/);
  q.typeText("abc");
  q.press(ENTER);
  assert.deepEqual(await q.reply, [pick("pick", "B"), typed("token", "abc")]);
});

test("Esc in the editor returns to the list, focus reaches the editor, Esc again cancels", async () => {
  const q = ask([{ id: "q", question: "Q?", options: [{ label: "A" }] }]);
  q.panel().focused = true;
  q.press(DOWN, ENTER);
  assert.match(q.text(), /Your answer:/);
  // Focus is forwarded to the inline editor so the hardware cursor is placed.
  assert.ok(q.text().includes(CURSOR_MARKER));
  q.press(ESC);
  assert.doesNotMatch(q.text(), /Your answer:/);
  q.press(ESC);
  assert.equal(await q.reply, undefined);
});

test("panel closes when the signal aborts, before or while it is open", async () => {
  const open = new AbortController();
  const reply = askQuestions(
    tuiCtx(() => {}),
    [{ id: "q", question: "Q?", options: [{ label: "A" }] }],
    { ...UI, signal: open.signal },
  );
  open.abort();
  assert.equal(await reply, undefined);

  // Abort after the up-front check but before the factory runs.
  const late = new AbortController();
  let factoryCalls = 0;
  const lateReply = askQuestions(
    {
      hasUI: true,
      mode: "tui",
      ui: {
        custom(factory) {
          late.abort();
          return new Promise((resolve) => {
            factoryCalls += 1;
            factory(fakeTui, theme, {}, resolve);
          });
        },
      },
    },
    [{ id: "q", question: "Q?", options: [{ label: "A" }] }],
    { ...UI, signal: late.signal },
  );
  assert.equal(await lateReply, undefined);
  assert.equal(factoryCalls, 1);

  assert.equal(
    await askQuestions({ hasUI: false, mode: "print", ui: {} }, [DB], UI),
    undefined,
  );
  assert.throws(() => new QuestionPanel(fakeTui, theme, [], UI, () => {}));
});

test("panel maps mouse clicks past the spacer row and renders at narrow widths", async () => {
  const q = ask([DB]);
  const lines = q.panel().render(30);
  assert.ok(
    lines.every((line) => line.length <= 30),
    lines.join("\n"),
  );
  const skipRow = lines.findIndex((line) => line.includes("Skip"));
  const spacerRow = skipRow - 2;
  assert.equal(lines[spacerRow], "");
  assert.equal(
    q
      .panel()
      .handleMouse({ type: "press", button: "left", x: 2, y: spacerRow }),
    undefined,
  );
  for (const type of ["press", "click"]) {
    q.panel().handleMouse({ type, button: "left", x: 2, y: skipRow });
  }
  assert.deepEqual(await q.reply, [skipped("db")]);
});

test("fallback dialogs offer Other and Skip, toggle multi-select, and mark recommendations", async () => {
  const replies = [
    (o) => o.startsWith("Postgres"),
    (o) => o.includes("Cache"),
    (o) => o === "Other (type custom answer)...",
    "Metrics",
  ];
  const seen = [];
  const answers = await askQuestions(
    {
      hasUI: true,
      mode: "rpc",
      ui: {
        async select(title, options, opts) {
          seen.push({ title, options, opts });
          const next = replies.shift();
          return typeof next === "function" ? options.find(next) : next;
        },
        async input(title, _placeholder, opts) {
          seen.push({ title, input: true, opts });
          return replies.shift();
        },
      },
    },
    [DB, EXTRAS],
    UI,
  );
  assert.match(seen[0].title, /^Claude asks \(1\/2\): \[DB\] Which database\?/);
  assert.equal(seen[0].opts.blockedKind, "question");
  assert.ok(
    seen[0].options.some((o) => o.startsWith("Postgres (recommended) — ")),
  );
  assert.ok(seen[0].options.includes("Skip (let Claude decide)"));
  assert.ok(seen[1].options.includes("[ ] Cache"));
  assert.ok(seen[2].options.includes("[x] Cache"));
  assert.deepEqual(answers, [
    pick("db", "Postgres"),
    typed("extras", "Metrics", "Cache"),
  ]);

  const skippedReply = await askQuestions(
    {
      hasUI: true,
      mode: "rpc",
      ui: {
        async select(_title, options) {
          assert.ok(!options.includes("Other (type custom answer)..."));
          return "Skip (let Codex decide)";
        },
      },
    },
    [{ ...DB, allowCustom: false }],
    { agentName: "Codex", skipAnswer: "Nobody answered." },
  );
  assert.deepEqual(skippedReply, [skipped("db", "Nobody answered.")]);
});

test("finish action ends the current and remaining questions with kind finish", async () => {
  const third = { id: "third", question: "Third?", options: [{ label: "X" }] };
  const q = ask([DB, EXTRAS, third], {
    ...UI,
    finishLabel: "Finish questions",
  });
  // Actions sit below the spacer: Type something, Skip, then finish.
  assert.match(q.text(), /Skip \(let Claude decide\)\n {2}Finish questions/);
  q.press(ENTER); // Postgres
  q.press(DOWN, DOWN, DOWN, DOWN, DOWN, ENTER); // past 3 options + Type + Skip
  assert.deepEqual(await q.reply, [
    pick("db", "Postgres"),
    finished("extras"),
    finished("third"),
  ]);
});

test("confirmCancel asks before Esc throws the answers away", async () => {
  const q = ask([DB], { ...UI, confirmCancel: true });
  q.press(ESC);
  assert.match(q.text(), /Stop answering\? Nothing will be sent to Claude\./);
  q.press(ESC); // keep answering
  assert.match(q.text(), /→ 2\. Postgres/);
  q.press(ESC, ENTER); // stop
  assert.equal(await q.reply, undefined);
});

test("context renders, digits only move the highlight, and allowSkip: false hides Skip", async () => {
  const q = ask([
    {
      ...DB,
      context: "src/db.ts opens a SQLite file today.",
      allowSkip: false,
    },
  ]);
  let text = q.text();
  assert.match(
    text,
    /Which database\?\n src\/db\.ts opens a SQLite file today\./,
  );
  assert.doesNotMatch(text, /Skip/);
  q.press("1");
  text = q.text();
  assert.match(text, /→ 1\. SQLite/);
  q.press("9"); // out of range: ignored
  assert.match(q.text(), /→ 1\. SQLite/);
  q.press(ENTER);
  assert.deepEqual(await q.reply, [pick("db", "SQLite")]);
});

test("typed answers are kept verbatim, blank ones refused, and drafts survive Esc", async () => {
  const q = ask([{ id: "q", question: "Why?", options: [{ label: "A" }] }]);
  q.press(DOWN, ENTER); // Type something.
  q.press(ENTER); // blank
  assert.match(q.text(), /Type an answer, or press Esc to go back\./);
  q.typeText("  two");
  q.press(ESC); // back to the list, draft kept
  assert.match(q.text(), /→ Type something\./);
  q.press(ENTER);
  assert.match(q.text(), /two/);
  q.typeText(" words ");
  q.press(ENTER);
  assert.deepEqual(await q.reply, [typed("q", "  two words ")]);
});

test("fallback dialogs support finish, confirmCancel, context, and the multi-line editor", async () => {
  const picks = [
    (o) => o === "Other (type custom answer)...",
    undefined, // dismiss → confirm says keep going
    (o) => o === "Finish questions",
  ];
  const confirms = [false];
  const seen = [];
  const answers = await askQuestions(
    {
      hasUI: true,
      mode: "rpc",
      ui: {
        async select(title, options) {
          seen.push({ title, options });
          const next = picks.shift();
          return next ? options.find(next) : undefined;
        },
        async input() {
          throw new Error("editor should be preferred over input");
        },
        async editor() {
          return "line one\nline two";
        },
        async confirm() {
          return confirms.shift() ?? true;
        },
      },
    },
    [{ ...DB, context: "Evidence: src/db.ts" }, EXTRAS],
    { ...UI, finishLabel: "Finish questions", confirmCancel: true },
  );
  assert.match(seen[0].title, /Which database\?\nEvidence: src\/db\.ts/);
  assert.ok(seen[0].options.includes("Finish questions"));
  assert.deepEqual(answers, [
    typed("db", "line one\nline two"),
    finished("extras"),
  ]);
});
