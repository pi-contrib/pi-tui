import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ask,
  defineQuestions,
  q,
  splitRecommended,
} from "../../../dist/index.js";

const noUiCtx = { hasUI: false, mode: "print", ui: {} };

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

test("defineQuestions preserves field order and freezes schema", () => {
  const schema = defineQuestions({
    first: q.text({ prompt: "First?" }),
    second: q.confirm({ prompt: "Second?" }),
  });
  assert.deepEqual(schema.fieldOrder, ["first", "second"]);
  assert.ok(Object.isFrozen(schema));
  assert.ok(Object.isFrozen(schema.fields));
});

test("ask validates wizard step coverage strictly before UI checks", async () => {
  const schema = defineQuestions({
    a: q.text({ prompt: "A?" }),
    b: q.text({ prompt: "B?" }),
  });

  // Missing field
  await assert.rejects(
    () =>
      ask(noUiCtx, schema, {
        layout: "wizard",
        steps: [{ title: "Only A", fields: ["a"] }],
      }),
    /Missing: b/,
  );

  // Unknown field
  await assert.rejects(
    () =>
      ask(noUiCtx, schema, {
        layout: "wizard",
        steps: [{ title: "Step 1", fields: ["a", "b", "ghost"] }],
      }),
    /unknown field "ghost"/,
  );

  // Duplicate field
  await assert.rejects(
    () =>
      ask(noUiCtx, schema, {
        layout: "wizard",
        steps: [
          { title: "Step 1", fields: ["a"] },
          { title: "Step 2", fields: ["a", "b"] },
        ],
      }),
    /more than one wizard step/,
  );

  // Empty step
  await assert.rejects(
    () =>
      ask(noUiCtx, schema, {
        layout: "wizard",
        steps: [
          { title: "Empty", fields: [] },
          { title: "All", fields: ["a", "b"] },
        ],
      }),
    /at least one field/,
  );

  // Steps passed with non-wizard layout
  await assert.rejects(
    () =>
      ask(noUiCtx, schema, {
        layout: "form",
        steps: [{ title: "All", fields: ["a", "b"] }],
      }),
    /only be used with layout: "wizard"/,
  );
});

test("ask rejects invalid field configurations eagerly", async () => {
  const secretMultiline = defineQuestions({
    token: q.text({ prompt: "Token?", secret: true, multiline: true }),
  });
  await assert.rejects(
    () => ask(noUiCtx, secretMultiline),
    /secret text fields cannot be multiline/,
  );

  const badMinMax = defineQuestions({
    tags: q.multiselect({
      prompt: "Tags?",
      options: [{ value: "a", label: "A" }],
      minSelections: 3,
      maxSelections: 2,
    }),
  });
  await assert.rejects(
    () => ask(noUiCtx, badMinMax),
    /minSelections \(3\) cannot exceed maxSelections \(2\)/,
  );

  const unanswerableSelect = defineQuestions({
    empty: q.select({ prompt: "Pick?", options: [] }),
  });
  await assert.rejects(
    () => ask(noUiCtx, unanswerableSelect),
    /requires at least one option/,
  );

  // Same empty select IS allowed when allowOther: true or allowSkip: true
  const okWithOther = defineQuestions({
    empty: q.select({ prompt: "Pick?", options: [], allowOther: true }),
  });
  assert.deepEqual(await ask(noUiCtx, okWithOther), {
    status: "cancelled",
    reason: "no-ui",
  });
});

test("ask handles empty schema, no-ui, and pre-aborted signals cleanly", async () => {
  const empty = defineQuestions({});
  assert.deepEqual(await ask({ hasUI: true, mode: "tui", ui: {} }, empty), {
    status: "completed",
    values: {},
    meta: {},
  });

  const single = defineQuestions({
    name: q.text({ prompt: "Name?" }),
  });
  assert.deepEqual(await ask(noUiCtx, single), {
    status: "cancelled",
    reason: "no-ui",
  });

  const controller = new AbortController();
  controller.abort();
  assert.deepEqual(
    await ask({ hasUI: true, mode: "tui", ui: {} }, single, {
      signal: controller.signal,
    }),
    { status: "cancelled", reason: "aborted" },
  );
});
