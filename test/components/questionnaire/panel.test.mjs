import assert from "node:assert/strict";
import { test } from "node:test";
import { CURSOR_MARKER } from "@earendil-works/pi-tui";
import {
  AskPanel,
  askQuestions,
  defineQuestions,
  question,
} from "../../../dist/index.js";

const UP = "\x1b[A";
const DOWN = "\x1b[B";
const RIGHT = "\x1b[C";
const LEFT = "\x1b[D";
const ENTER = "\r";
const TAB = "\t";
const SHIFT_TAB = "\x1b[Z";
const ESC = "\x1b";
const CTRL_ENTER = "\x1b[13;5u";
const CTRL_S = "\x13";

const theme = {
  fg: (_color, text) => text,
  bg: (_color, text) => text,
  bold: (text) => text,
  italic: (text) => text,
  underline: (text) => text,
  strikethrough: (text) => text,
};

function makeFakeTui(rows = 40, columns = 80) {
  return {
    terminal: { rows, columns },
    requestRender() {},
  };
}

function openPanel(
  questionSet,
  options = {},
  { rows = 40, columns = 80 } = {},
) {
  let panel;
  let overlay;
  const fakeTui = makeFakeTui(rows, columns);
  const reply = askQuestions(
    {
      hasUI: true,
      mode: "tui",
      ui: {
        custom(factory, overlayOpts) {
          return new Promise((resolve) => {
            panel = factory(fakeTui, theme, {}, resolve);
            overlay = overlayOpts;
          });
        },
        select() {
          throw new Error("unexpected dialog select in TUI mode");
        },
        input() {
          throw new Error("unexpected dialog input in TUI mode");
        },
      },
    },
    questionSet,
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
    text: (width = columns) => panel.render(width).join("\n"),
  };
}

test("wizard layout with single-field and multi-field steps (design spec flow)", async () => {
  const questions = defineQuestions({
    approach: question.select({
      prompt: "Which implementation should we pursue?",
      options: [
        {
          value: "extend",
          label: "Extend the existing package",
          recommended: true,
          description: "Keeps the existing repo and release pipeline.",
        },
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

  const ui = openPanel(questions, {
    layout: "wizard",
    title: "Plan",
    steps: [
      { title: "Approach", fields: ["approach"] },
      { title: "Scope", fields: ["targets", "constraints"] },
    ],
  });

  assert.equal(ui.overlay().overlay, true);
  assert.equal(ui.overlay().overlayOptions.anchor, "bottom-center");
  assert.deepEqual(ui.overlay().blocked, {
    kind: "question",
    message: "Plan",
  });

  // Step 1 (single-field): recommended option is preselected + description shown
  const step1 = ui.text();
  assert.match(step1, /1\. Approach\s+›\s+2\. Scope/);
  assert.match(step1, /1\. Extend the existing package · recommended/);
  assert.match(step1, /Keeps the existing repo and release pipeline\./);
  ui.press(ENTER); // auto-advances on 1-field step

  // Step 2 (multi-field): both targets and constraints are rendered together
  const step2 = ui.text();
  assert.match(step2, /✓ 1\. Approach\s+›\s+2\. Scope/);
  assert.match(step2, /▸ Which interfaces should this support\?/);
  assert.match(
    step2,
    /What constraints should the plan respect\? \(optional\)/,
  );

  // Tick both targets, then Smart Enter moves focus to constraints
  ui.press(" ", DOWN, " ", ENTER);
  ui.panel().focused = true;
  assert.ok(ui.text().includes(CURSOR_MARKER));

  // Type optional constraints and press Enter to submit step 2
  ui.typeText("No breaking RPC changes");
  ui.press(ENTER);

  assert.deepEqual(await ui.reply, {
    status: "completed",
    values: {
      approach: "extend",
      targets: ["tui", "rpc"],
      constraints: "No breaking RPC changes",
    },
    meta: {
      approach: {
        kind: "answered",
        selected: ["extend"],
        labels: ["Extend the existing package"],
      },
      targets: {
        kind: "answered",
        selected: ["tui", "rpc"],
        labels: ["Interactive terminal", "RPC client"],
      },
      constraints: { kind: "answered" },
    },
  });
});

test("multi-field step validates all fields on submit and focuses first invalid field", async () => {
  const questions = defineQuestions({
    targets: question.multiselect({
      prompt: "Targets?",
      options: [
        { value: "tui", label: "TUI" },
        { value: "rpc", label: "RPC" },
      ],
      minSelections: 2,
    }),
    notes: question.text({
      prompt: "Notes?",
      required: false,
    }),
  });

  const ui = openPanel(questions, { layout: "form" });
  // Tick only 1 target (violates minSelections: 2), Tab to notes, Ctrl+Enter to submit
  ui.press(" ", TAB, CTRL_ENTER);
  const rendered = ui.text();
  assert.match(rendered, /Select at least 2 options\./);
  // Focus moved back to targets (`▸ Targets?`)
  assert.match(rendered, /▸ Targets\?/);

  // Tick second target and submit via Ctrl+S
  ui.press(DOWN, " ", CTRL_S);
  const res = await ui.reply;
  assert.equal(res.status, "completed");
  assert.deepEqual(res.values, { targets: ["tui", "rpc"], notes: undefined });
});

test("conditional `when` on fields and wizard steps hides/shows dynamically and keeps drafts", async () => {
  const questions = defineQuestions({
    approach: question.select({
      prompt: "Approach?",
      options: [
        { value: "extend", label: "Extend" },
        { value: "new", label: "New" },
      ],
    }),
    packageName: question.text({
      prompt: "Package name?",
      when: (a) => a.approach === "new",
    }),
    confirm: question.confirm({
      prompt: "Ship it?",
      default: true,
    }),
  });

  const ui = openPanel(questions, {
    layout: "wizard",
    steps: [
      { title: "Approach", fields: ["approach"] },
      {
        title: "Naming",
        fields: ["packageName"],
        when: (a) => a.approach === "new",
      },
      { title: "Confirm", fields: ["confirm"] },
    ],
  });

  // Choose "new" -> Naming step appears
  ui.press(DOWN, ENTER);
  assert.match(ui.text(), /2\. Naming/);
  ui.typeText("pi-forms");
  ui.press(ENTER);
  assert.match(ui.text(), /3\. Confirm/);

  // Go back twice to Approach and switch to "extend" -> Naming step disappears!
  ui.press(LEFT, SHIFT_TAB);
  assert.match(ui.text(), /Approach\?/);
  ui.press(UP, ENTER);
  // Directly lands on Confirm (now step 2 of 2)
  assert.match(ui.text(), /2\. Confirm/);
  assert.doesNotMatch(ui.text(), /Naming/);

  // Switch back to "new" -> draft "pi-forms" is still preserved!
  ui.press(LEFT, DOWN, ENTER);
  assert.match(ui.text(), /pi-forms/);

  // Switch once more to "extend" and complete -> packageName is hidden & undefined
  ui.press(SHIFT_TAB, UP, ENTER);
  ui.press(ENTER); // confirm Yes

  assert.deepEqual(await ui.reply, {
    status: "completed",
    values: {
      approach: "extend",
      packageName: undefined,
      confirm: true,
    },
    meta: {
      approach: { kind: "answered", selected: ["extend"], labels: ["Extend"] },
      packageName: { kind: "hidden" },
      confirm: { kind: "answered" },
    },
  });
});

test("question.text({ secret: true }) masks input in TUI render output", async () => {
  const questions = defineQuestions({
    apiKey: question.text({
      prompt: "API key?",
      secret: true,
      placeholder: "sk-...",
    }),
  });

  const ui = openPanel(questions);
  ui.panel().focused = true;
  assert.match(ui.text(), /sk-\.\.\./);
  ui.typeText("super-secret-123");
  const rendered = ui.text();
  assert.doesNotMatch(rendered, /super-secret/);
  assert.match(rendered, /•{16}/);
  assert.ok(rendered.includes(CURSOR_MARKER));

  ui.press(ENTER);
  assert.deepEqual(await ui.reply, {
    status: "completed",
    values: { apiKey: "super-secret-123" },
    meta: { apiKey: { kind: "answered" } },
  });
});

test("sequential select & multiselect support allowOther verbatim text, drafts, allowSkip, and finishLabel", async () => {
  const questions = defineQuestions({
    extras: question.multiselect({
      prompt: "Extras?",
      options: [
        { value: "cache", label: "Cache" },
        { value: "queue", label: "Queue" },
      ],
      allowOther: true,
    }),
    db: question.select({
      prompt: "Database?",
      options: [{ value: "pg", label: "Postgres" }],
    }),
    region: question.text({
      prompt: "Region?",
    }),
  });

  const ui = openPanel(questions, {
    allowSkip: true,
    skipLabel: "Skip (let Claude decide)",
    finishLabel: "Finish questions",
  });

  // Tick Cache, open Other, test blank rejection, keep draft across Esc, submit verbatim
  ui.press(" ", DOWN, DOWN, ENTER); // tick Cache, move to Type something., open editor
  ui.typeText("  metrics");
  ui.press(ESC); // back to list, draft preserved
  assert.match(ui.text(), /Type something\. \(metrics\)/);
  ui.press(ENTER); // re-open editor
  ui.typeText("  ");
  ui.press(ENTER); // submits Cache + "  metrics  "

  // On db: pick Skip
  ui.press(DOWN, ENTER);

  // On region (text): Tab to Finish action and trigger it
  ui.press(TAB, TAB, ENTER);

  assert.deepEqual(await ui.reply, {
    status: "finished",
    values: {
      extras: ["cache", "  metrics  "],
      db: undefined,
      region: undefined,
    },
    meta: {
      extras: {
        kind: "other",
        selected: ["cache"],
        labels: ["Cache"],
        otherText: "  metrics  ",
      },
      db: { kind: "skipped" },
      region: { kind: "unreached" },
    },
  });
});

test("question.confirm supports y/n hotkeys, custom labels, and inline confirm in form layout", async () => {
  const single = defineQuestions({
    deploy: question.confirm({
      prompt: "Deploy now?",
      yesLabel: "Deploy",
      noLabel: "Hold off",
    }),
  });
  const s = openPanel(single);
  s.press("n", ENTER);
  assert.deepEqual(await s.reply, {
    status: "completed",
    values: { deploy: false },
    meta: { deploy: { kind: "answered" } },
  });

  const form = defineQuestions({
    a: question.confirm({ prompt: "Enable telemetry?", default: false }),
    b: question.confirm({ prompt: "Auto-update?", default: true }),
  });
  const f = openPanel(form, { layout: "form" });
  f.press("y", ENTER, RIGHT, ENTER); // a=true, move to b, toggle to false, submit
  assert.deepEqual(await f.reply, {
    status: "completed",
    values: { a: true, b: false },
    meta: { a: { kind: "answered" }, b: { kind: "answered" } },
  });
});

test("confirmCancel guards Esc, AbortSignal closes panel, and narrow widths stay within bounds", async () => {
  const schema = defineQuestions({
    pick: question.select({
      prompt: "Choose?",
      options: [
        { value: "a", label: "Alpha" },
        { value: "b", label: "Beta" },
      ],
    }),
  });

  const ui = openPanel(schema, {
    confirmCancel: { title: "Quit?", message: "Unsaved changes will be lost." },
  });
  const narrow = ui.panel().render(30);
  assert.ok(
    narrow.every((line) => line.length <= 30),
    narrow.join("\n"),
  );

  ui.press(ESC);
  assert.match(ui.text(), /Quit\? Unsaved changes will be lost\./);
  ui.press(ESC); // keep answering
  assert.match(ui.text(), /Choose\?/);
  ui.press(ESC, ENTER); // confirm cancel
  assert.deepEqual(await ui.reply, { status: "cancelled", reason: "user" });

  // Abort while open
  const openAbort = new AbortController();
  const openUi = openPanel(schema, { signal: openAbort.signal });
  openAbort.abort();
  assert.deepEqual(await openUi.reply, {
    status: "cancelled",
    reason: "aborted",
  });

  // Abort between check and factory execution
  const lateAbort = new AbortController();
  const lateReply = askQuestions(
    {
      hasUI: true,
      mode: "tui",
      ui: {
        custom(factory) {
          lateAbort.abort();
          return new Promise((resolve) => {
            factory(makeFakeTui(), theme, {}, resolve);
          });
        },
        select() {},
        input() {},
      },
    },
    schema,
    { signal: lateAbort.signal },
  );
  assert.deepEqual(await lateReply, { status: "cancelled", reason: "aborted" });

  // AskPanel throws directly when constructed with zero questions
  assert.throws(
    () => new AskPanel(makeFakeTui(), theme, defineQuestions({}), {}, () => {}),
  );
});

test("form layout scrolls viewport on short terminals and supports mouse selection", async () => {
  const schema = defineQuestions({
    f1: question.select({
      prompt: "Field 1?",
      options: [
        { value: "1a", label: "One A" },
        { value: "1b", label: "One B" },
      ],
    }),
    f2: question.select({
      prompt: "Field 2?",
      options: [
        { value: "2a", label: "Two A" },
        { value: "2b", label: "Two B" },
      ],
    }),
    f3: question.select({
      prompt: "Field 3?",
      options: [
        { value: "3a", label: "Three A" },
        { value: "3b", label: "Three B" },
      ],
    }),
  });

  // Short terminal (18 rows) forces vertical scrolling
  const ui = openPanel(
    schema,
    { layout: "form", title: "Big Form" },
    { rows: 18 },
  );
  const initialLines = ui.panel().render(80);
  assert.match(initialLines.join("\n"), /↓ \d+ more below/);

  // Click option 2 on Field 1 ("One B")
  const oneBRow = initialLines.findIndex((l) => l.includes("One B"));
  assert.ok(oneBRow >= 0);
  ui.panel().handleMouse({ type: "click", button: "left", x: 5, y: oneBRow });

  // Tab down to Field 3 -> viewport scrolls down so Field 3 is visible
  ui.press(TAB, TAB);
  const scrolledText = ui.text();
  assert.match(scrolledText, /↑ \d+ more above/);
  assert.match(scrolledText, /▸ Field 3\?/);

  // Pick defaults on Field 2 and Field 3 via Enter/Ctrl+Enter
  ui.press(SHIFT_TAB, ENTER); // f2 = 2a, moves to f3
  ui.press(DOWN, ENTER); // f3 = 3b, submits!
  assert.deepEqual(await ui.reply, {
    status: "completed",
    values: { f1: "1b", f2: "2a", f3: "3b" },
    meta: {
      f1: { kind: "answered", selected: ["1b"], labels: ["One B"] },
      f2: { kind: "answered", selected: ["2a"], labels: ["Two A"] },
      f3: { kind: "answered", selected: ["3b"], labels: ["Three B"] },
    },
  });
});
