import assert from "node:assert/strict";
import { test } from "node:test";
import {
  askQuestions,
  defineQuestions,
  question,
} from "../../../dist/index.js";

test("RPC fallback walks wizard steps sequentially with step prefixes, validation, and dynamic when", async () => {
  const questions = defineQuestions({
    approach: question.select({
      prompt: "Which implementation?",
      options: [
        {
          value: "extend",
          label: "Extend existing",
          recommended: true,
          description: "Reuse existing package.",
        },
        { value: "new", label: "Create new" },
      ],
      allowOther: true,
    }),
    packageName: question.text({
      prompt: "Package name?",
      when: (a) => a.approach === "new",
    }),
    targets: question.multiselect({
      prompt: "Targets?",
      options: [
        { value: "tui", label: "Interactive terminal" },
        { value: "rpc", label: "RPC client" },
      ],
      minSelections: 1,
    }),
    constraints: question.text({
      prompt: "Constraints?",
      multiline: true,
      required: false,
    }),
  });

  const selectReplies = [
    (opts) => opts.find((o) => o.startsWith("Extend existing (recommended)")),
    // Try finishing multiselect with 0 selected -> triggers minSelections error!
    (opts) => opts.find((o) => o === "Done selecting"),
    // Now tick tui and done
    (opts) => opts.find((o) => o.includes("Interactive terminal")),
    (opts) => opts.find((o) => o === "Done selecting"),
  ];
  const seen = [];

  const result = await askQuestions(
    {
      hasUI: true,
      mode: "rpc",
      ui: {
        async select(title, options, opts) {
          seen.push({ kind: "select", title, options, opts });
          const next = selectReplies.shift();
          return next ? next(options) : undefined;
        },
        async input() {
          throw new Error("multiline text should prefer editor()");
        },
        async editor(title) {
          seen.push({ kind: "editor", title });
          return "line 1\nline 2";
        },
      },
    },
    questions,
    {
      layout: "wizard",
      title: "Plan",
      steps: [
        { title: "Approach", fields: ["approach", "packageName"] },
        { title: "Scope", fields: ["targets", "constraints"] },
      ],
    },
  );

  // packageName was skipped because approach === "extend"
  assert.match(
    seen[0].title,
    /^Plan \[Approach\] \(1\/3\): Which implementation\?/,
  );
  assert.equal(seen[0].opts.blockedKind, "question");
  assert.match(seen[2].title, /⚠ Select at least 1 option\./);
  assert.match(seen[4].title, /\[Scope\] \(3\/3\): Constraints\? \(optional\)/);

  assert.deepEqual(result, {
    status: "completed",
    values: {
      approach: "extend",
      packageName: undefined,
      targets: ["tui"],
      constraints: "line 1\nline 2",
    },
    meta: {
      approach: {
        kind: "answered",
        selected: ["extend"],
        labels: ["Extend existing"],
      },
      packageName: { kind: "hidden" },
      targets: {
        kind: "answered",
        selected: ["tui"],
        labels: ["Interactive terminal"],
      },
      constraints: { kind: "answered" },
    },
  });
});

test("RPC fallback warns on secret text, validates custom rules, and distinguishes confirm No vs cancel", async () => {
  const schema = defineQuestions({
    secret: question.text({
      prompt: "API token?",
      secret: true,
      validate: (val) =>
        val.startsWith("sk-") ? undefined : "Token must start with sk-",
    }),
    confirm: question.confirm({
      prompt: "Continue?",
      yesLabel: "Proceed",
      noLabel: "Stop",
    }),
  });

  const inputReplies = ["bad-token", "sk-valid"];
  const selectReplies = [undefined, "Stop"]; // Esc first (confirmCancel says keep going), then "Stop"
  const seen = [];

  const result = await askQuestions(
    {
      hasUI: true,
      mode: "rpc",
      ui: {
        async input(title) {
          seen.push({ kind: "input", title });
          return inputReplies.shift();
        },
        async select(title, options) {
          seen.push({ kind: "select", title, options });
          return selectReplies.shift();
        },
        async confirm(title, message) {
          seen.push({ kind: "confirmCancel", title, message });
          return false; // keep answering
        },
      },
    },
    schema,
    { confirmCancel: true },
  );

  assert.match(seen[0].title, /Input may be visible in plain text dialogs\./);
  assert.match(seen[1].title, /⚠ Token must start with sk-/);
  assert.equal(seen[3].kind, "confirmCancel");
  assert.deepEqual(result, {
    status: "completed",
    values: { secret: "sk-valid", confirm: false },
    meta: {
      secret: { kind: "answered" },
      confirm: { kind: "answered" },
    },
  });
});

test("RPC fallback supports allowOther, allowSkip, and finishLabel", async () => {
  const schema = defineQuestions({
    first: question.select({
      prompt: "First?",
      options: [{ value: "a", label: "A" }],
      allowOther: true,
    }),
    second: question.text({ prompt: "Second?" }),
    third: question.text({ prompt: "Third?" }),
  });

  const selectReplies = [
    "Type something.",
    "Skip (let agent decide)",
    "Finish questions",
  ];
  const result = await askQuestions(
    {
      hasUI: true,
      mode: "rpc",
      ui: {
        async select(_title, options) {
          const want = selectReplies.shift();
          return options.find((o) => o === want);
        },
        async input() {
          return "custom-choice";
        },
      },
    },
    schema,
    {
      allowSkip: true,
      skipLabel: "Skip (let agent decide)",
      finishLabel: "Finish questions",
    },
  );

  assert.deepEqual(result, {
    status: "finished",
    values: {
      first: "custom-choice",
      second: undefined,
      third: undefined,
    },
    meta: {
      first: {
        kind: "other",
        selected: [],
        labels: [],
        otherText: "custom-choice",
      },
      second: { kind: "skipped" },
      third: { kind: "unreached" },
    },
  });
});
